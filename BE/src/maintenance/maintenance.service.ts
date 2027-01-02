import {
  BadRequestException,
  Injectable,
  Logger,
  OnModuleInit,
  ServiceUnavailableException,
} from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model, Types } from 'mongoose';
import { isDuplicateKeyError } from '../common/mongo/duplicate-key';
import type { MaintenanceContentDto } from './dto/maintenance.dto';
import { setMaintenancePeriods } from './maintenance-periods';
import {
  Maintenance,
  MaintenanceDocument,
  MaintenanceRun,
} from './schemas/maintenance.schema';

/** Phần mọi người được thấy. Không bảo trì thì hai trường sau là null. */
export interface MaintenanceStatus {
  enabled: boolean;
  message: string | null;
  expectedEndAt: Date | null;
}

interface Person {
  id: string;
  name: string;
}

export interface MaintenanceView extends MaintenanceStatus {
  startedAt: Date | null;
  startedBy: Person | null;
  /** Mới nhất trước. */
  history: Array<{
    id: string;
    startedAt: Date;
    endedAt: Date | null;
    startedBy: Person | null;
    endedBy: Person | null;
  }>;
}

const ID = 'current';
const REFRESH_MS = 10_000;
/** Database chậm hoặc mất kết nối: chờ tối đa chừng này rồi dùng trạng thái đã biết. */
const WAIT_MS = 2_000;
const HISTORY_SHOWN = 20;
/** Giữ nhiều hơn số hiện ra, vì hạn tự ghi vắng của buổi cũ cũng cần. */
const HISTORY_KEPT = 200;

const person = (id?: Types.ObjectId, name?: string): Person | null =>
  id ? { id: String(id), name: name ?? '' } : null;

/**
 * PLT-20: trạng thái bảo trì. Đọc từ bộ nhớ, hỏi lại database tối đa 10 giây một lần. Không đọc
 * được thì giữ trạng thái đã biết.
 */
@Injectable()
export class MaintenanceService implements OnModuleInit {
  private readonly logger = new Logger(MaintenanceService.name);
  private state: Maintenance | null = null;
  private checkedAt = 0;
  private lastRead = 0;
  private appliedRead = 0;
  private readonly listeners: Array<(status: MaintenanceStatus) => void> = [];

  constructor(
    @InjectModel(Maintenance.name)
    private readonly model: Model<MaintenanceDocument>,
  ) {}

  async onModuleInit(): Promise<void> {
    await this.current();
  }

  /** Gọi khi trạng thái hoặc nội dung đang hiện thay đổi, kể cả khi máy chủ khác đổi. */
  onChange(listener: (status: MaintenanceStatus) => void): void {
    this.listeners.push(listener);
  }

  async current(): Promise<MaintenanceStatus> {
    if (Math.abs(Date.now() - this.checkedAt) >= REFRESH_MS) {
      this.checkedAt = Date.now();
      let timer: NodeJS.Timeout | undefined;
      const waited = new Promise<void>((resolve) => {
        timer = setTimeout(resolve, WAIT_MS);
      });
      const read = this.read().catch((error: Error) =>
        this.logger.warn(
          `Không đọc được trạng thái bảo trì, giữ trạng thái đã biết: ${error.message}`,
        ),
      );
      await Promise.race([read, waited]);
      clearTimeout(timer);
    }
    return this.status();
  }

  /** 503 cho người không phải admin. Không làm mất phiên: client không đăng xuất khi gặp mã này. */
  async assertOpenFor(isAdmin: boolean): Promise<void> {
    const status = await this.current();
    if (status.enabled && !isAdmin) throw this.closedError(status);
  }

  closedError({ message, expectedEndAt }: MaintenanceStatus) {
    return new ServiceUnavailableException({
      statusCode: 503,
      code: 'MAINTENANCE',
      message,
      expectedEndAt,
    });
  }

  /** Cho admin: đọc thẳng database, kèm nội dung soạn sẵn và các lần bảo trì. */
  async view(): Promise<MaintenanceView> {
    await this.read();
    const open = this.openRun();
    return {
      enabled: !!open,
      message: this.state?.message ?? null,
      expectedEndAt: this.state?.expectedEndAt ?? null,
      startedAt: open?.startedAt ?? null,
      startedBy: open ? person(open.startedById, open.startedByName) : null,
      history: (this.state?.runs ?? [])
        .slice(-HISTORY_SHOWN)
        .reverse()
        .map((run) => ({
          id: String(run._id),
          startedAt: run.startedAt,
          endedAt: run.endedAt ?? null,
          startedBy: person(run.startedById, run.startedByName),
          endedBy: person(run.endedById, run.endedByName),
        })),
    };
  }

  /** Lưu nội dung, không bật tắt. */
  async save(dto: MaintenanceContentDto): Promise<MaintenanceView> {
    await this.read();
    await this.model
      .updateOne(
        { _id: ID },
        { $set: this.content(dto, this.state?.expectedEndAt) },
        { upsert: true },
      )
      .exec();
    return this.view();
  }

  /** Đang bảo trì rồi thì giữ nguyên lần đang chạy. */
  async start(
    dto: MaintenanceContentDto,
    admin: Person,
  ): Promise<MaintenanceView> {
    const run: Partial<MaintenanceRun> = {
      _id: new Types.ObjectId(),
      startedAt: new Date(),
      startedById: new Types.ObjectId(admin.id),
      startedByName: admin.name,
      endedAt: null,
    };
    try {
      await this.model
        .updateOne(
          { _id: ID, runs: { $not: { $elemMatch: { endedAt: null } } } },
          {
            $set: this.content(dto),
            $push: { runs: { $each: [run], $slice: -HISTORY_KEPT } },
          },
          { upsert: true },
        )
        .exec();
    } catch (error) {
      // Có lần đang chạy nên điều kiện không khớp, upsert đụng _id đã có.
      if (!isDuplicateKeyError(error)) throw error;
    }
    return this.view();
  }

  async stop(admin: Person): Promise<MaintenanceView> {
    await this.model
      .updateOne(
        { _id: ID, runs: { $elemMatch: { endedAt: null } } },
        {
          $set: {
            'runs.$.endedAt': new Date(),
            'runs.$.endedById': new Types.ObjectId(admin.id),
            'runs.$.endedByName': admin.name,
          },
        },
      )
      .exec();
    return this.view();
  }

  /** `saved`: giờ đang lưu, gửi lại đúng giờ đó thì được dù đã qua. */
  private content(dto: MaintenanceContentDto, saved?: Date | null) {
    const expectedEndAt = dto.expectedEndAt
      ? new Date(dto.expectedEndAt)
      : null;
    if (
      expectedEndAt &&
      expectedEndAt.getTime() !== saved?.getTime() &&
      !(expectedEndAt.getTime() > Date.now())
    ) {
      throw new BadRequestException({
        statusCode: 400,
        code: 'MAINTENANCE_END_INVALID',
        message: 'Giờ dự kiến xong phải sau giờ hiện tại',
      });
    }
    return { message: dto.message, expectedEndAt };
  }

  private async read(): Promise<void> {
    const turn = ++this.lastRead;
    const doc = await this.model.findById(ID).lean<Maintenance | null>().exec();
    // Lượt đọc bắt đầu sau đã có kết quả thì bỏ lượt này, để không quay về trạng thái cũ.
    if (turn < this.appliedRead) return;
    this.appliedRead = turn;
    this.checkedAt = Date.now();
    const before = JSON.stringify(this.status());
    this.state = doc;
    setMaintenancePeriods(
      (doc?.runs ?? []).map((run) => ({
        from: run.startedAt.getTime(),
        to: run.endedAt?.getTime() ?? null,
      })),
    );
    const status = this.status();
    if (JSON.stringify(status) === before) return;
    for (const listener of this.listeners) {
      try {
        listener(status);
      } catch (error) {
        this.logger.warn(
          `Không báo được thay đổi bảo trì: ${(error as Error).message}`,
        );
      }
    }
  }

  private openRun(): MaintenanceRun | undefined {
    return this.state?.runs?.find((run) => !run.endedAt);
  }

  private status(): MaintenanceStatus {
    return this.openRun()
      ? {
          enabled: true,
          message: this.state?.message ?? null,
          expectedEndAt: this.state?.expectedEndAt ?? null,
        }
      : { enabled: false, message: null, expectedEndAt: null };
  }
}
