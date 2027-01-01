import { Injectable, Logger } from '@nestjs/common';
import { type FilterQuery, Types } from 'mongoose';
import { UserRole } from '../common/enums/role.enum';
import { ScholarshipType, UserDocument } from '../users/schemas/user.schema';
import { vnMonthKey } from '../utils/vn-time';
import type { ScholarshipItem } from './schemas/student-scholarships.schema';
import {
  LEGACY_SCHOLARSHIP_FILTER,
  ScholarshipStatus,
  hasLegacyScholarship,
  statusOf,
} from './scholarship-rules';
import { ScholarshipSettingsService } from './scholarship-settings.service';
import { ScholarshipsService } from './scholarships.service';

/** Ba trường học bổng trên hồ sơ mà web và app đang dùng. */
export interface AccountScholarship {
  hasScholarship?: boolean;
  scholarshipType?: ScholarshipType;
  scholarshipPercent?: number;
}

const FIELDS = [
  'hasScholarship',
  'scholarshipType',
  'scholarshipPercent',
] as const;

type PlainUser = Record<string, unknown> & AccountScholarship;
type UserLike = object & { toObject?: () => unknown };

const plainOf = (user: UserLike): PlainUser =>
  ({
    ...((typeof user.toObject === 'function'
      ? user.toObject()
      : user) as object),
  }) as PlainUser;

const REASON = 'Sửa trong hồ sơ tài khoản';

/**
 * FIN-13: nối ba trường học bổng cũ trên hồ sơ với học bổng kiểu mới. Đọc thì ba trường khớp học
 * bổng hiện tại. Ghi thì chỉ đổi học bổng khi giá trị gửi lên khác giá trị đang trả, vì form tài
 * khoản luôn gửi kèm ba trường này dù admin chỉ sửa số điện thoại.
 */
@Injectable()
export class AccountScholarshipService {
  private readonly logger = new Logger(AccountScholarshipService.name);

  constructor(
    private readonly scholarships: ScholarshipsService,
    private readonly settings: ScholarshipSettingsService,
  ) {}

  /** Hồ sơ trả cho admin: đủ ba trường, theo học bổng đang hoặc sắp áp dụng. */
  async forAdmin(users: UserLike[]): Promise<PlainUser[]> {
    return this.overlay(users.map(plainOf), ['active', 'upcoming']);
  }

  /**
   * Hồ sơ trả cho chính người đó: học sinh chỉ thấy có học bổng hay không và phần trăm đang áp
   * dụng, không thấy loại. Giáo viên, phụ huynh không có trường nào về học bổng.
   */
  async forSelf(user: UserLike): Promise<PlainUser> {
    const plain = plainOf(user);
    if (plain.role === UserRole.Student) {
      const [own] = await this.overlay([plain], ['active']);
      delete own.scholarshipType;
      return own;
    }
    if (plain.role !== UserRole.Admin) for (const f of FIELDS) delete plain[f];
    return plain;
  }

  /** Bộ lọc danh sách tài khoản, đúng cho cả học bổng trên hồ sơ và học bổng kiểu mới. */
  async userFilter(query: {
    hasScholarship?: 'true' | 'false';
    scholarshipType?: ScholarshipType;
    scholarshipTypeId?: string;
  }): Promise<FilterQuery<UserDocument>> {
    const { hasScholarship, scholarshipType } = query;
    const typeId = query.scholarshipTypeId?.toLowerCase();
    if (!hasScholarship && !scholarshipType && !typeId) return {};
    const [current, codes] = await Promise.all([
      this.scholarships.currentByStudent(),
      this.legacyCodes(),
    ]);
    const known = [...current.keys()];
    const idsWhere = (match: (item?: ScholarshipItem) => boolean) =>
      known.filter((id) => match(current.get(id)));
    const either = (
      match: (item?: ScholarshipItem) => boolean,
      onProfile: FilterQuery<UserDocument>,
    ): FilterQuery<UserDocument> => ({
      $or: [
        { _id: { $in: idsWhere(match) } },
        { $and: [{ _id: { $nin: known } }, onProfile] },
      ],
    });
    return {
      $and: [
        hasScholarship
          ? either((item) => !!item === (hasScholarship === 'true'), {
              hasScholarship: hasScholarship === 'true' ? true : { $ne: true },
            })
          : {},
        scholarshipType
          ? either(
              (item) => codes.get(String(item?.typeId)) === scholarshipType,
              { scholarshipType },
            )
          : {},
        typeId
          ? either(
              (item) => !!item && String(item.typeId) === typeId,
              // Loại trung tâm tự đặt không có trên hồ sơ kiểu cũ.
              codes.has(typeId)
                ? {
                    role: UserRole.Student,
                    ...LEGACY_SCHOLARSHIP_FILTER,
                    scholarshipType: codes.get(typeId),
                  }
                : { _id: { $in: [] } },
            )
          : {},
      ],
    };
  }

  /**
   * Tách ba trường học bổng khỏi dữ liệu sửa hồ sơ. `changes`: phần còn lại để ghi vào hồ sơ;
   * `apply`: đổi học bổng theo, gọi sau khi hồ sơ đã ghi xong.
   */
  async splitUpdate<T extends AccountScholarship>(
    user: UserLike,
    dto: T,
    adminId: string,
  ): Promise<{ changes: T; apply: () => Promise<void> }> {
    const nothing = async () => undefined;
    const sent = FIELDS.filter((f) => dto[f] !== undefined);
    const plain = plainOf(user);
    if (sent.length === 0 || plain.role !== UserRole.Student) {
      return { changes: dto, apply: nothing };
    }
    const [now] = await this.forAdmin([plain]);
    const next: AccountScholarship = {
      hasScholarship: dto.hasScholarship ?? now.hasScholarship,
      scholarshipType: dto.scholarshipType ?? now.scholarshipType,
      scholarshipPercent: dto.scholarshipPercent ?? now.scholarshipPercent,
    };
    const on = (s: AccountScholarship) => !!s.hasScholarship;
    const typeChanged = next.scholarshipType !== now.scholarshipType;
    const percentChanged =
      (next.scholarshipPercent ?? 0) !== (now.scholarshipPercent ?? 0);
    const same =
      on(next) === on(now) && (!on(next) || (!typeChanged && !percentChanged));

    const changes = { ...dto };
    if (same) {
      for (const f of FIELDS) delete changes[f];
      return { changes, apply: nothing };
    }
    const id = String(plain._id);
    const saved = (await this.scholarships.currentByStudent([id])).has(id);
    const percent = next.scholarshipPercent ?? 0;
    // Hồ sơ bật học bổng 0% không giảm gì nên chưa có gì để ghi vào học bổng.
    if (
      !saved &&
      !hasLegacyScholarship({ ...plain, _id: new Types.ObjectId(id) }) &&
      !(next.hasScholarship && percent > 0)
    ) {
      return { changes, apply: nothing };
    }
    for (const f of FIELDS) delete changes[f];
    return {
      changes,
      apply: () =>
        this.applyChange(id, next, { typeChanged, percentChanged }, adminId),
    };
  }

  /** Tài khoản học sinh vừa tạo (form admin, nhập Excel): đưa học bổng trên hồ sơ vào học bổng. */
  async adoptNew(
    user: UserLike & AccountScholarship & { _id?: unknown },
    adminId: string,
    reason: string,
  ): Promise<void> {
    if (!user.hasScholarship || !user.scholarshipPercent) return;
    try {
      await this.scholarships.adoptProfile(String(user._id), adminId, reason);
    } catch (error) {
      // Hồ sơ vẫn còn học bổng: em vẫn được giảm, script chuyển dữ liệu sẽ chuyển sau.
      this.logger.warn(
        `Chưa ghi được học bổng của tài khoản ${String(user._id)}: ${(error as Error).message}`,
      );
    }
  }

  private async applyChange(
    studentId: string,
    next: AccountScholarship,
    changed: { typeChanged: boolean; percentChanged: boolean },
    adminId: string,
  ): Promise<void> {
    const percent = next.scholarshipPercent ?? 0;
    const { current, items } = await this.scholarships.ofStudent(studentId);
    if (!next.hasScholarship || (changed.percentChanged && percent === 0)) {
      for (const item of items) {
        if (item.status === 'active' || item.status === 'upcoming') {
          await this.scholarships.stop(item._id, { reason: REASON }, adminId);
        }
      }
      return;
    }
    const { types } = await this.settings.get();
    const type = types.find(
      (t) => t.legacyCode && t.legacyCode === next.scholarshipType,
    );
    const typeId = type ? String(type._id) : null;
    // Học bổng đã có học bổng khác nối tiếp thì không sửa được, chỉ thay được.
    if (current && !current.stoppedAt) {
      await this.scholarships.update(
        current._id,
        {
          reason: REASON,
          ...(changed.typeChanged && { typeId }),
          ...(changed.percentChanged && {
            mode: 'percent' as const,
            value: percent,
          }),
        },
        adminId,
      );
    } else if (percent > 0) {
      await this.scholarships.grantTo(
        studentId,
        {
          typeId,
          mode: 'percent',
          value: percent,
          fromPeriod: vnMonthKey(new Date()),
          reason: REASON,
        },
        adminId,
        { replaceAny: true },
      );
    }
  }

  private async overlay(
    users: PlainUser[],
    statuses: ScholarshipStatus[],
  ): Promise<PlainUser[]> {
    const ids = users
      .filter((u) => u.role === UserRole.Student)
      .map((u) => String(u._id));
    if (ids.length === 0) return users;
    const current = await this.scholarships.currentByStudent(ids);
    if (current.size === 0) return users;
    const codes = await this.legacyCodes();
    return users.map((user) => {
      const id = String(user._id);
      if (!current.has(id)) return user;
      const found = current.get(id);
      const item =
        found && statuses.includes(statusOf(found)) ? found : undefined;
      const code = item && codes.get(String(item.typeId));
      const next: PlainUser = {
        ...user,
        hasScholarship: !!item,
        // Giảm bằng số tiền thì không có phần trăm.
        scholarshipPercent: item?.mode === 'percent' ? item.value : 0,
      };
      delete next.scholarshipType;
      if (code) next.scholarshipType = code;
      return next;
    });
  }

  /** Mã loại cũ theo id loại. Loại trung tâm tự đặt không có mã. */
  private async legacyCodes(): Promise<Map<string, ScholarshipType>> {
    const { types } = await this.settings.get();
    return new Map(
      types.flatMap((t) =>
        t.legacyCode
          ? [[String(t._id), t.legacyCode as ScholarshipType] as const]
          : [],
      ),
    );
  }
}
