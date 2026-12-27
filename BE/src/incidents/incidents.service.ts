import { BadRequestException, Injectable, Logger, NotFoundException } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model, Types } from 'mongoose';
import {
  Incident,
  IncidentDocument,
  IncidentStatus,
} from './schemas/incident.schema';
import { CreateIncidentDto } from './dto/create-incident.dto';
import { UpdateIncidentDto } from './dto/update-incident.dto';
import { ListIncidentsDto } from './dto/list-incidents.dto';
import { Page, paginate } from '../common/pagination/page-query';
import { searchIn } from '../common/pagination/search';
import { UserDocument } from '../users/schemas/user.schema';
import { NotificationsService } from '../notifications/notifications.service';
import { INCIDENT_KEY_PREFIX, INCIDENT_UPDATE_KEY_PREFIX } from '../push/push.service';
import { UserRole } from '../common/enums/role.enum';
import { NOT_FOUND_MESSAGE, isObjectIdString, sameId } from '../common/authz';

function notFound(): never {
  throw new NotFoundException({
    statusCode: 404,
    code: 'NOT_FOUND',
    message: NOT_FOUND_MESSAGE,
  });
}

/** Trạng thái admin đổi sang thì người báo được báo lại (pending thì không). */
const REPORTER_NOTICE: Partial<
  Record<IncidentStatus, { title: string; type: string; fallback: string }>
> = {
  [IncidentStatus.InProgress]: {
    title: '[Phản hồi sự cố] Đang xử lý',
    type: 'info',
    fallback: 'Sự cố của bạn đang được xử lý.',
  },
  [IncidentStatus.Resolved]: {
    title: '[Phản hồi sự cố] Đã giải quyết',
    type: 'success',
    fallback: 'Sự cố của bạn đã được giải quyết.',
  },
  [IncidentStatus.Rejected]: {
    title: '[Phản hồi sự cố] Từ chối',
    type: 'error',
    fallback: 'Sự cố của bạn đã bị từ chối.',
  },
};

interface FindAllFilters {
  status?: IncidentStatus;
  type?: string;
  reporterId?: string;
}

@Injectable()
export class IncidentsService {
  private readonly logger = new Logger(IncidentsService.name);

  constructor(
    @InjectModel(Incident.name)
    private readonly incidentModel: Model<IncidentDocument>,
    private readonly notificationsService: NotificationsService,
  ) { }

  async create(dto: CreateIncidentDto, user: UserDocument): Promise<Incident> {
    const incident = new this.incidentModel({
      ...dto,
      reporterId: user._id,
      reporterName: user.name,
      reporterEmail: user.email,
      reporterPhone: (user as any).phone || '',
      reporterRole: user.role,
    });
    const saved = await incident.save();
    await this.notifyAdminsOfIncident(String(saved._id));
    return saved;
  }

  /**
   * Báo mọi admin có sự cố mới, mỗi sự cố 1 lần (khoá incident:<id>). Nội dung là câu
   * chung, không chép mô tả của người báo. Lỗi chỉ ghi log, không làm hỏng việc tạo sự cố.
   */
  private async notifyAdminsOfIncident(incidentId: string): Promise<void> {
    try {
      await this.notificationsService.notifyAdmins(
        {
          title: 'Sự cố mới',
          body: 'Có báo cáo sự cố mới. Mở ứng dụng để xem chi tiết.',
          type: 'incident',
        },
        { dedupeKey: `${INCIDENT_KEY_PREFIX}${incidentId}` },
      );
    } catch (error) {
      this.logger.warn(`Không gửi được thông báo sự cố mới: ${(error as Error).message}`);
    }
  }

  private listQuery(filters?: FindAllFilters) {
    const query: any = {};

    if (filters?.status) {
      query.status = filters.status;
    }
    if (filters?.type) {
      query.type = filters.type;
    }
    if (filters?.reporterId) {
      if (!isObjectIdString(filters.reporterId)) {
        throw new BadRequestException('reporterId không hợp lệ');
      }
      query.reporterId = new Types.ObjectId(filters.reporterId);
    }

    return this.incidentModel
      .find(query)
      .populate('reporterId', 'name email role')
      .populate('resolvedBy', 'name email');
  }

  async findAll(filters?: FindAllFilters): Promise<Incident[]> {
    return this.listQuery(filters).sort({ createdAt: -1 }).exec();
  }

  async findPage(query: ListIncidentsDto): Promise<Page<Incident>> {
    return paginate(
      this.listQuery(query).and([
        searchIn(query.q, ['reporterName', 'reporterEmail', 'description']),
      ]),
      query,
    );
  }

  /** Sự cố của chính người gọi. resolvedBy chỉ kèm tên (app hiện "bởi <tên>"), không lộ email admin. */
  async findByUser(userId: string): Promise<Incident[]> {
    return this.incidentModel
      .find({ reporterId: new Types.ObjectId(userId) })
      .populate('resolvedBy', 'name')
      .sort({ createdAt: -1 })
      .exec();
  }

  /**
   * GET /incidents/:id: admin xem mọi sự cố; người khác chỉ xem sự cố do mình báo.
   * Không có hoặc không được xem đều trả cùng một 404 (SEC-04), không lộ sự cố có tồn tại hay không.
   */
  async findOne(user: Pick<UserDocument, '_id' | 'role'>, id: string): Promise<Incident> {
    if (!isObjectIdString(id)) notFound();
    const isAdmin = user.role === UserRole.Admin;
    const incident = await this.incidentModel
      .findById(id)
      .populate('reporterId', 'name email role')
      .populate('resolvedBy', isAdmin ? 'name email' : 'name')
      .exec();

    if (!incident) notFound();
    if (!isAdmin) {
      const reporter = incident.reporterId as unknown as { _id?: unknown } | null;
      if (!sameId(reporter?._id ?? incident.reporterId, user._id)) notFound();
    }
    return incident;
  }

  async update(
    id: string,
    dto: UpdateIncidentDto,
    adminId?: string,
  ): Promise<Incident> {
    if (!isObjectIdString(id)) notFound();
    // Đọc bản cũ để chỉ báo người báo khi có thay đổi thật (trạng thái hoặc ghi chú).
    const before = await this.incidentModel
      .findById(id)
      .select('status adminNote')
      .lean<{ status?: IncidentStatus; adminNote?: string }>()
      .exec();
    if (!before) {
      throw new NotFoundException('Không tìm thấy sự cố');
    }
    const updateData: any = { ...dto };

    // Nếu status thay đổi thành resolved, cập nhật resolvedBy và resolvedAt
    if (dto.status === IncidentStatus.Resolved && adminId) {
      updateData.resolvedBy = new Types.ObjectId(adminId);
      updateData.resolvedAt = new Date();
    }

    const updated = await this.incidentModel
      .findByIdAndUpdate(id, updateData, { new: true })
      .populate('reporterId', 'name email role')
      .populate('resolvedBy', 'name email')
      .exec();

    if (!updated) {
      throw new NotFoundException('Không tìm thấy sự cố');
    }

    const statusChanged = dto.status !== undefined && dto.status !== before.status;
    const noteChanged =
      dto.adminNote !== undefined &&
      (dto.adminNote ?? '').trim() !== (before.adminNote ?? '').trim();
    if (statusChanged || (noteChanged && updated.status !== IncidentStatus.Pending)) {
      await this.notifyReporterOfUpdate(updated);
    }

    return updated;
  }

  /**
   * Báo người đã báo sự cố khi admin đổi trạng thái (đang xử lý / đã giải quyết / từ chối)
   * hoặc sửa ghi chú khi sự cố không còn chờ xử lý. Mỗi lần thay đổi là 1 thông báo
   * (khoá incident-update:<id>:<status>:<oid>), nên mở lại rồi giải quyết lần nữa vẫn báo.
   * PATCH không đổi gì thì update() không gọi tới đây. Bản ghi trong app kèm ghi chú của
   * admin; push chỉ hiện câu chung (xem pushTextFor). Lỗi chỉ ghi log.
   */
  private async notifyReporterOfUpdate(incident: IncidentDocument): Promise<void> {
    const notice = REPORTER_NOTICE[incident.status];
    if (!notice) return;
    try {
      const reporter = incident.reporterId as unknown as { _id?: Types.ObjectId } | Types.ObjectId | null;
      const reporterId = reporter && typeof reporter === 'object' && '_id' in reporter && reporter._id
        ? reporter._id
        : (reporter as Types.ObjectId | null);
      if (!reporterId) return;
      const note = (incident.adminNote ?? '').trim();
      await this.notificationsService.createOnce(
        {
          userId: String(reporterId),
          title: notice.title,
          body: note ? `Phản hồi: ${note}` : notice.fallback,
          type: notice.type,
        },
        `${INCIDENT_UPDATE_KEY_PREFIX}${String(incident._id)}:${incident.status}:${new Types.ObjectId().toString()}`,
      );
    } catch (error) {
      this.logger.warn(`Không gửi được thông báo cập nhật sự cố: ${(error as Error).message}`);
    }
  }

  async remove(id: string): Promise<void> {
    if (!isObjectIdString(id)) notFound();
    const result = await this.incidentModel.findByIdAndDelete(id).exec();
    if (!result) {
      throw new NotFoundException('Không tìm thấy sự cố');
    }
  }

  // Thống kê sự cố
  async getStatistics(): Promise<{
    total: number;
    pending: number;
    inProgress: number;
    resolved: number;
    rejected: number;
    byType: Array<{ type: string; count: number }>;
    byPlatform: Array<{ platform: string; count: number }>;
  }> {
    const [statusStats, typeStats, platformStats] = await Promise.all([
      this.incidentModel.aggregate([
        {
          $group: {
            _id: '$status',
            count: { $sum: 1 },
          },
        },
      ]),
      this.incidentModel.aggregate([
        {
          $group: {
            _id: '$type',
            count: { $sum: 1 },
          },
        },
        { $sort: { count: -1 } },
      ]),
      this.incidentModel.aggregate([
        {
          $group: {
            _id: '$platform',
            count: { $sum: 1 },
          },
        },
      ]),
    ]);

    const statusMap = statusStats.reduce(
      (acc, item) => {
        acc[item._id] = item.count;
        return acc;
      },
      {} as Record<string, number>,
    );

    return {
      total:
        (statusMap.pending || 0) +
        (statusMap.in_progress || 0) +
        (statusMap.resolved || 0) +
        (statusMap.rejected || 0),
      pending: statusMap.pending || 0,
      inProgress: statusMap.in_progress || 0,
      resolved: statusMap.resolved || 0,
      rejected: statusMap.rejected || 0,
      byType: typeStats.map((item) => ({ type: item._id, count: item.count })),
      byPlatform: platformStats.map((item) => ({
        platform: item._id,
        count: item.count,
      })),
    };
  }
}
