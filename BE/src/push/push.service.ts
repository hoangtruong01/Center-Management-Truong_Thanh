import { Injectable, Logger, OnModuleDestroy } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model, Types } from 'mongoose';
import { PushToken, PushTokenDocument } from './schemas/push-token.schema';
import { RegisterPushTokenDto } from './dto/push-token.dto';
import { isDuplicateKeyError } from '../utils/mongo-errors';

export const EXPO_PUSH_URL = 'https://exp.host/--/api/v2/push/send';
/** Expo nhận tối đa 100 tin mỗi request. */
export const PUSH_BATCH_SIZE = 100;
const PUSH_TIMEOUT_MS = 10_000;
const PUSH_BODY_MAX = 240;

/** Phần thông báo cần để gửi push (khớp NotificationDocument). */
export interface PushableNotification {
  _id: Types.ObjectId | string;
  title: string;
  body: string;
  type?: string;
  userId?: Types.ObjectId | string | null;
  studentId?: Types.ObjectId | string | null;
  dedupeKey?: string;
  /** Màn hình app do nơi tạo thông báo đặt sẵn, vd "/assignments/<id>". */
  link?: string;
}

export interface PushData {
  notificationId: string;
  type?: string;
  studentId?: string;
  route?: string;
}

export interface ExpoPushMessage {
  to: string;
  title: string;
  body: string;
  sound: 'default';
  data: PushData;
}

interface ExpoTicket {
  status: 'ok' | 'error';
  id?: string;
  message?: string;
  details?: { error?: string };
}

/**
 * Màn hình app mở khi bấm vào push. Chỉ suy ra khi chắc chắn; không suy ra được thì
 * bỏ trống để app mở danh sách thông báo.
 */
export function pushRouteFor(n: PushableNotification): string | undefined {
  if (n.link) return n.link;
  const key = n.dedupeKey ?? '';
  if (key.startsWith('payment:')) return '/(tabs)/payments';
  if (key.startsWith('session:')) return '/(tabs)/schedule';
  if (key.startsWith('payout:')) return '/payroll';
  return undefined;
}

/**
 * Nội dung hiện trên màn hình khoá. Thông báo có số tiền hoặc số điện thoại thì chỉ
 * hiện câu chung; chi tiết xem trong app (đã đăng nhập).
 */
export function pushTextFor(n: PushableNotification): { title: string; body: string } {
  const key = n.dedupeKey ?? '';
  if (
    key.startsWith('payment:opened:') ||
    key.startsWith('payment:reminder:')
  ) {
    return {
      title: 'Thông báo học phí',
      body: 'Có khoản học phí cần thanh toán. Mở ứng dụng để xem chi tiết.',
    };
  }
  if (key.startsWith('payment:')) {
    return {
      title: 'Thông báo học phí',
      body: 'Có cập nhật về học phí. Mở ứng dụng để xem chi tiết.',
    };
  }
  if (key.startsWith('payout:')) {
    return {
      title: 'Thông báo lương',
      body: 'Có cập nhật về lương. Mở ứng dụng để xem chi tiết.',
    };
  }
  if (key.startsWith('attendance:chronic:')) {
    return {
      title: 'Cần liên hệ phụ huynh',
      body: 'Có học sinh nghỉ học nhiều buổi. Mở ứng dụng để xem chi tiết.',
    };
  }
  if (key.startsWith('attendance:remind:')) {
    return {
      title: 'Nhắc điểm danh',
      body: 'Có buổi học chưa điểm danh xong. Mở ứng dụng để điểm danh.',
    };
  }
  // Vắng / muộn / sửa điểm danh: khoá attendance:<trạng thái>:… và attendance:correction:…
  if (key.startsWith('attendance:')) {
    return {
      title: 'Thông báo điểm danh',
      body: 'Có cập nhật điểm danh. Mở ứng dụng để xem chi tiết.',
    };
  }
  // Đơn xin nghỉ: nội dung có tên học sinh, lý do từ chối. Tiêu đề là câu cố định.
  if (key.startsWith('leave:')) {
    return {
      title: n.title,
      body: 'Có cập nhật về đơn xin nghỉ. Mở ứng dụng để xem chi tiết.',
    };
  }
  // Bài mới, đổi hạn, đã chấm: nội dung có tên bài. Tiêu đề là câu cố định nên giữ để biết loại nào.
  if (key.startsWith('assignment:') || key.startsWith('grade:')) {
    return {
      title: n.title,
      body: 'Có cập nhật về bài tập. Mở ứng dụng để xem chi tiết.',
    };
  }
  if (n.type === 'class_transfer') {
    return {
      title: 'Thông báo chuyển lớp',
      body: 'Có thay đổi về lớp học. Mở ứng dụng để xem chi tiết.',
    };
  }
  // Liên kết con: không hiện tên học sinh trên màn hình khoá.
  if (n.type === 'child_linked') {
    return {
      title: 'Đã liên kết với con',
      body: 'Tài khoản của bạn vừa được liên kết với học sinh. Mở ứng dụng để xem chi tiết.',
    };
  }
  if (key.startsWith(INCIDENT_KEY_PREFIX)) {
    return {
      title: 'Sự cố mới',
      body: 'Có báo cáo sự cố mới. Mở ứng dụng để xem chi tiết.',
    };
  }
  // Admin phản hồi sự cố: ghi chú của admin có thể chứa thông tin riêng, chỉ xem trong app.
  if (key.startsWith(INCIDENT_UPDATE_KEY_PREFIX)) {
    return {
      title: 'Cập nhật sự cố',
      body: 'Sự cố bạn báo đã được cập nhật. Mở ứng dụng để xem chi tiết.',
    };
  }
  if (key.startsWith(ADMIN_REPORT_KEY_PREFIX)) {
    return {
      title: 'Báo cáo mới',
      body: 'Có báo cáo mới gửi admin. Mở ứng dụng để xem chi tiết.',
    };
  }
  // Lớp nghỉ: giữ tên lớp + giờ, bỏ lý do (lý do do người nhập, có thể có thông tin riêng).
  if (key.startsWith('session:cancelled:')) {
    return { title: n.title, body: truncatePushBody(stripReason(n.body)) };
  }
  // Buổi không được duyệt (khoá session:<id>:cancelled, gửi GV): bỏ lý do, mời mở app.
  if (/^session:[^:]+:cancelled$/.test(key)) {
    return {
      title: n.title,
      body: truncatePushBody(`${stripReason(n.body)} Mở ứng dụng để xem lý do.`),
    };
  }
  // Kết quả yêu cầu dời buổi (khoá session:<id>:move:…, gửi GV): có lý do admin ghi thì bỏ.
  if (/^session:[^:]+:move:/.test(key) && n.body !== stripReason(n.body)) {
    return {
      title: n.title,
      body: truncatePushBody(`${stripReason(n.body)} Mở ứng dụng để xem lý do.`),
    };
  }
  return { title: n.title, body: truncatePushBody(n.body) };
}

/** Tiền tố dedupeKey của thông báo admin khi có sự cố mới: incident:<incidentId>. */
export const INCIDENT_KEY_PREFIX = 'incident:';
/** Tiền tố dedupeKey của thông báo cho người báo khi admin đổi trạng thái: incident-update:<incidentId>:<status>. */
export const INCIDENT_UPDATE_KEY_PREFIX = 'incident-update:';
/** Tiền tố dedupeKey của POST /notifications/notify-admin (app cũ). */
export const ADMIN_REPORT_KEY_PREFIX = 'admin-report:';

const stripReason = (body: string) => body.replace(/\s*Lý do:[\s\S]*$/, '').trim();
const truncatePushBody = (body: string) =>
  body.length > PUSH_BODY_MAX ? `${body.slice(0, PUSH_BODY_MAX - 1)}…` : body;

const idString = (v: Types.ObjectId | string | null | undefined) =>
  v ? v.toString() : undefined;

/**
 * Lưu Expo push token theo người dùng và gửi push khi có thông báo mới.
 * Gửi chạy nền theo hàng đợi tuần tự (không làm chậm request tạo thông báo, và
 * thông báo chung tới mọi thiết bị đi lần lượt từng lô 100). Lỗi gửi chỉ ghi log.
 */
@Injectable()
export class PushService implements OnModuleDestroy {
  private readonly logger = new Logger(PushService.name);
  private queue: Promise<void> = Promise.resolve();

  constructor(
    @InjectModel(PushToken.name)
    private readonly tokenModel: Model<PushTokenDocument>,
  ) {}

  /** Upsert theo token: token đang gắn với người khác thì chuyển sang người gọi. */
  async register(userId: string, dto: RegisterPushTokenDto): Promise<{ ok: true }> {
    const owner = new Types.ObjectId(userId);
    const update = {
      $set: {
        userId: owner,
        platform: dto.platform,
        lastSeenAt: new Date(),
        ...(dto.deviceId ? { deviceId: dto.deviceId } : {}),
      },
    };
    const upsert = () =>
      this.tokenModel.updateOne({ token: dto.token }, update, { upsert: true }).exec();
    try {
      await upsert();
    } catch (error) {
      // 2 request cùng token chạy song song: lần sau chắc chắn cập nhật bản ghi đã có
      if (!isDuplicateKeyError(error)) throw error;
      await upsert();
    }
    if (dto.deviceId) {
      // App cấp token mới trên cùng thiết bị: bỏ token cũ để không nhận push 2 lần
      await this.tokenModel
        .deleteMany({ userId: owner, deviceId: dto.deviceId, token: { $ne: dto.token } })
        .exec();
    }
    return { ok: true };
  }

  /** Chỉ xoá token của chính người gọi; token của người khác coi như không có. */
  async unregister(userId: string, token: string): Promise<{ ok: true }> {
    await this.tokenModel
      .deleteOne({ token, userId: new Types.ObjectId(userId) })
      .exec();
    return { ok: true };
  }

  /** Đưa thông báo vào hàng đợi gửi push. Không bao giờ ném lỗi. */
  enqueue(notifications: PushableNotification[]): void {
    if (notifications.length === 0) return;
    this.queue = this.queue
      .then(() => this.deliver(notifications))
      .catch((error) => {
        this.logger.warn(`Gửi push lỗi: ${(error as Error).message}`);
      });
  }

  /** Chờ hàng đợi gửi xong (dùng khi tắt app và trong test). */
  idle(): Promise<void> {
    return this.queue;
  }

  async onModuleDestroy() {
    await this.idle();
  }

  private async deliver(notifications: PushableNotification[]): Promise<void> {
    const personal = notifications.filter((n) => n.userId);
    const broadcast = notifications.filter((n) => !n.userId);

    const messages: ExpoPushMessage[] = [];
    if (personal.length > 0) {
      const userIds = [...new Set(personal.map((n) => idString(n.userId)!))];
      const rows = await this.tokenModel
        .find({ userId: { $in: userIds.map((id) => new Types.ObjectId(id)) } })
        .select('token userId')
        .lean()
        .exec();
      const byUser = new Map<string, string[]>();
      for (const row of rows) {
        const key = row.userId.toString();
        byUser.set(key, [...(byUser.get(key) ?? []), row.token]);
      }
      for (const n of personal) {
        for (const to of byUser.get(idString(n.userId)!) ?? []) {
          messages.push(this.toMessage(n, to));
        }
      }
    }
    if (broadcast.length > 0) {
      const all = await this.tokenModel.find().select('token').lean().exec();
      for (const n of broadcast) {
        for (const row of all) messages.push(this.toMessage(n, row.token));
      }
    }

    for (let i = 0; i < messages.length; i += PUSH_BATCH_SIZE) {
      await this.sendBatch(messages.slice(i, i + PUSH_BATCH_SIZE));
    }
  }

  private toMessage(n: PushableNotification, to: string): ExpoPushMessage {
    const { title, body } = pushTextFor(n);
    const studentId = idString(n.studentId);
    const route = pushRouteFor(n);
    return {
      to,
      title,
      body,
      sound: 'default',
      data: {
        notificationId: n._id.toString(),
        ...(n.type ? { type: n.type } : {}),
        ...(studentId ? { studentId } : {}),
        ...(route ? { route } : {}),
      },
    };
  }

  private async sendBatch(batch: ExpoPushMessage[]): Promise<void> {
    try {
      const headers: Record<string, string> = {
        Accept: 'application/json',
        'Content-Type': 'application/json',
      };
      const accessToken = process.env.EXPO_ACCESS_TOKEN;
      if (accessToken) headers.Authorization = `Bearer ${accessToken}`;

      const res = await fetch(EXPO_PUSH_URL, {
        method: 'POST',
        headers,
        body: JSON.stringify(batch),
        signal: AbortSignal.timeout(PUSH_TIMEOUT_MS),
      });
      if (!res.ok) {
        this.logger.warn(`Expo push trả HTTP ${res.status} cho lô ${batch.length} tin`);
        return;
      }
      const json = (await res.json()) as { data?: ExpoTicket[] };
      const tickets = Array.isArray(json.data) ? json.data : [];

      // Vé trả theo đúng thứ tự tin gửi đi
      const dead = new Set<string>();
      tickets.forEach((ticket, i) => {
        if (ticket?.status !== 'error') return;
        if (ticket.details?.error === 'DeviceNotRegistered' && batch[i]) {
          dead.add(batch[i].to);
        } else {
          this.logger.warn(
            `Expo push lỗi: ${ticket.details?.error ?? ticket.message ?? 'không rõ'}`,
          );
        }
      });
      if (dead.size > 0) {
        await this.tokenModel.deleteMany({ token: { $in: [...dead] } }).exec();
        this.logger.log(`Đã xoá ${dead.size} token không còn đăng ký`);
      }
    } catch (error) {
      this.logger.warn(`Không gửi được push: ${(error as Error).message}`);
    }
  }
}
