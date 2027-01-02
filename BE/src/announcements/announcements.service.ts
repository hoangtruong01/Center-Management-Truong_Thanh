import {
  BadRequestException,
  ConflictException,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { createHash } from 'node:crypto';
import { type FilterQuery, Model, Types } from 'mongoose';
import { Branch, BranchDocument } from '../branches/schemas/branch.schema';
import { ClassEntity, ClassDocument } from '../classes/schemas/class.schema';
import { NOT_ARCHIVED } from '../common/archive/archive';
import { isObjectIdString, toIdSet, toIdString } from '../common/authz';
import { UserRole } from '../common/enums/role.enum';
import { UserStatus } from '../common/enums/user-status.enum';
import {
  type CursorPage,
  NEWEST_FIRST,
  olderThan,
  toPage,
} from '../common/pagination/cursor';
import { searchIn } from '../common/pagination/search';
import { NotificationsService } from '../notifications/notifications.service';
import { findStudentParentRecipients } from '../notifications/student-parent-recipients';
import { User, UserDocument } from '../users/schemas/user.schema';
import { FINISHED_STUDYING } from '../users/learning-status';
import { isDuplicateKeyError } from '../utils/mongo-errors';
import {
  AnnouncementAudienceDto,
  CreateAnnouncementDto,
  ListAnnouncementsDto,
} from './dto/announcement.dto';
import {
  Announcement,
  AnnouncementDocument,
  type AnnouncementRole,
  type AnnouncementScope,
} from './schemas/announcement.schema';

export const ANNOUNCEMENT_TYPE = 'announcement';
export const NO_RECIPIENTS = 'NO_RECIPIENTS';
export const REQUEST_ID_REUSED = 'REQUEST_ID_REUSED';

/** Số người nhận ghi mỗi lượt. Giữa hai lượt kiểm xem thông báo đã bị thu hồi chưa. */
const DELIVERY_BATCH = 1000;

const dedupeKeyOf = (id: Types.ObjectId) => `announcement:${id.toString()}`;

/** Cùng requestId luôn ra cùng `_id`, nên khoá chính tự chặn gửi trùng. */
const idFor = (requestId: string) =>
  new Types.ObjectId(
    createHash('sha256')
      .update(`announcement:${requestId.toLowerCase()}`)
      .digest('hex')
      .slice(0, 24),
  );

type Target = Pick<
  AnnouncementAudienceDto,
  'roles' | 'scope' | 'branchId' | 'classId'
>;

interface Place {
  branchId?: Types.ObjectId;
  branchName?: string;
  classId?: Types.ObjectId;
  className?: string;
}

interface Recipient {
  _id: Types.ObjectId;
  role: UserRole;
}

interface Person extends Recipient {
  childrenIds?: string[];
  childEmail?: string;
}

/** Em chưa có trạng thái là đang học. Giáo viên, phụ huynh không có trường này nên không bị lọc. */
const STILL_HERE = { learningStatus: { $nin: FINISHED_STUDYING } };

interface Named {
  id: string;
  name: string;
}

export interface AnnouncementAudience {
  total: number;
  teachers: number;
  students: number;
  parents: number;
}

export interface AnnouncementView {
  id: string;
  title: string;
  body: string;
  roles: AnnouncementRole[];
  scope: AnnouncementScope;
  branch: Named | null;
  class: Named | null;
  sentAt: Date;
  sentBy: Named;
  recipientCount: number;
  readCount: number;
  recalledAt: Date | null;
}

type AnnouncementRow = Omit<Announcement, 'recipients' | 'readBy'> & {
  _id: Types.ObjectId;
  createdAt: Date;
  readCount: number;
};

const named = (id?: Types.ObjectId | null, name?: string): Named | null =>
  id ? { id: id.toString(), name: name ?? '' } : null;

const viewOf = (row: AnnouncementRow): AnnouncementView => ({
  id: row._id.toString(),
  title: row.title,
  body: row.body,
  roles: row.roles,
  scope: row.scope,
  branch: named(row.branchId, row.branchName),
  class: named(row.classId, row.className),
  sentAt: row.createdAt,
  sentBy: { id: row.sentById.toString(), name: row.sentByName },
  recipientCount: row.recipientCount,
  readCount: row.readCount,
  recalledAt: row.recalledAt ?? null,
});

/** NTF-20: admin gửi thông báo cho giáo viên, học sinh, phụ huynh. */
@Injectable()
export class AnnouncementsService {
  private readonly logger = new Logger(AnnouncementsService.name);

  constructor(
    @InjectModel(Announcement.name)
    private readonly model: Model<AnnouncementDocument>,
    @InjectModel(User.name) private readonly users: Model<UserDocument>,
    @InjectModel(ClassEntity.name)
    private readonly classes: Model<ClassDocument>,
    @InjectModel(Branch.name) private readonly branches: Model<BranchDocument>,
    private readonly notifications: NotificationsService,
  ) {}

  async audience(target: Target): Promise<AnnouncementAudience> {
    await this.placeOf(target);
    const people = await this.recipientsOf(target);
    const count = (role: UserRole) =>
      people.filter((p) => p.role === role).length;
    return {
      total: people.length,
      teachers: count(UserRole.Teacher),
      students: count(UserRole.Student),
      parents: count(UserRole.Parent),
    };
  }

  /**
   * Gửi thông báo. Gọi lại cùng `requestId`: lần trước dừng giữa chừng thì gửi nốt cho người còn
   * thiếu, đã gửi đủ hoặc đã thu hồi thì chỉ trả lại thông báo đó.
   */
  async send(
    dto: CreateAnnouncementDto,
    sender: { id: string; name: string },
  ): Promise<AnnouncementView> {
    const _id = idFor(dto.requestId);
    if (!(await this.model.exists({ _id }))) {
      await this.record(_id, dto, sender);
    }
    const saved = await this.model
      .findById(_id)
      .select('+recipients')
      .lean()
      .exec();
    if (!saved) this.notFound();
    const sameRoles =
      [...saved.roles].sort().join() === [...dto.roles].sort().join();
    if (
      !sameRoles ||
      saved.title !== dto.title ||
      saved.body !== dto.body ||
      saved.scope !== dto.scope ||
      (dto.scope === 'branch' &&
        toIdString(saved.branchId) !== dto.branchId?.toLowerCase()) ||
      (dto.scope === 'class' &&
        toIdString(saved.classId) !== dto.classId?.toLowerCase())
    ) {
      throw new ConflictException({
        statusCode: 409,
        code: REQUEST_ID_REUSED,
        message:
          'Thông báo này đã gửi với nội dung khác. Hãy xem lịch sử rồi soạn thông báo mới.',
      });
    }
    if (!saved.deliveredAt && !saved.recalledAt) await this.deliver(saved);
    return this.get(_id.toString());
  }

  /** Lưu thông báo cùng danh sách người nhận, chưa gửi cho ai. */
  private async record(
    _id: Types.ObjectId,
    dto: CreateAnnouncementDto,
    sender: { id: string; name: string },
  ): Promise<void> {
    const place = await this.placeOf(dto);
    const people = await this.recipientsOf(dto);
    if (people.length === 0) {
      throw new BadRequestException({
        statusCode: 400,
        code: NO_RECIPIENTS,
        message: 'Không có ai nhận thông báo này.',
      });
    }
    try {
      await this.model.create({
        _id,
        title: dto.title,
        body: dto.body,
        roles: dto.roles,
        scope: dto.scope,
        ...place,
        sentById: new Types.ObjectId(sender.id),
        sentByName: sender.name,
        recipients: people.map((p) => p._id),
        recipientCount: people.length,
        readBy: [],
      });
    } catch (error) {
      // Bấm gửi hai lần cùng lúc: lần kia đã lưu, cả hai cùng gửi và không ai nhận trùng.
      if (!isDuplicateKeyError(error)) throw error;
    }
  }

  private async deliver(row: {
    _id: Types.ObjectId;
    title: string;
    body: string;
    recipients: Types.ObjectId[];
  }): Promise<void> {
    const { _id, title, body, recipients } = row;
    const dedupeKey = dedupeKeyOf(_id);
    for (let i = 0; i < recipients.length; i += DELIVERY_BATCH) {
      await this.notifications.createManyOnce(
        recipients.slice(i, i + DELIVERY_BATCH).map((userId) => ({
          dto: {
            userId: userId.toString(),
            title,
            body,
            type: ANNOUNCEMENT_TYPE,
            announcementId: _id.toString(),
          },
          dedupeKey,
        })),
      );
      // Thu hồi ghi recalledAt trước rồi mới xoá, nên lượt vừa ghi chắc chắn được một bên dọn.
      if (await this.model.exists({ _id, recalledAt: { $ne: null } })) {
        await this.notifications.removeOnce(recipients, dedupeKey);
        return;
      }
    }
    await this.model
      .updateOne({ _id }, { $set: { deliveredAt: new Date() } })
      .exec();
    this.logger.log(
      `Đã gửi thông báo ${_id.toString()} cho ${recipients.length} người`,
    );
  }

  async list({
    q,
    cursor,
    limit,
  }: ListAnnouncementsDto): Promise<CursorPage<AnnouncementView>> {
    const rows = await this.rows(
      { $and: [searchIn(q, ['title', 'body']), olderThan(cursor)] },
      limit + 1,
    );
    const page = toPage(rows, limit);
    return { ...page, items: page.items.map(viewOf) };
  }

  async get(id: string): Promise<AnnouncementView> {
    if (!isObjectIdString(id)) this.notFound();
    const [row] = await this.rows({ _id: new Types.ObjectId(id) }, 1);
    if (!row) this.notFound();
    return viewOf(row);
  }

  /** Gỡ khỏi máy mọi người nhận. Gọi lại vẫn được, lần trước dừng giữa chừng thì gỡ nốt. */
  async recall(id: string): Promise<AnnouncementView> {
    if (!isObjectIdString(id)) this.notFound();
    const _id = new Types.ObjectId(id);
    await this.model
      .updateOne(
        { _id, recalledAt: null },
        { $set: { recalledAt: new Date() } },
      )
      .exec();
    const saved = await this.model
      .findById(_id)
      .select('recipients')
      .lean()
      .exec();
    if (!saved) this.notFound();
    await this.notifications.removeOnce(saved.recipients, dedupeKeyOf(_id));
    return this.get(id);
  }

  /** Chỉ lấy số người đã đọc, không tải danh sách người nhận. */
  private rows(
    filter: FilterQuery<AnnouncementDocument>,
    limit: number,
  ): Promise<AnnouncementRow[]> {
    return this.model
      .aggregate<AnnouncementRow>([
        { $match: filter },
        { $sort: NEWEST_FIRST },
        { $limit: limit },
        { $set: { readCount: { $size: { $ifNull: ['$readBy', []] } } } },
        { $unset: ['recipients', 'readBy'] },
      ])
      .exec();
  }

  /** Cơ sở hoặc lớp được chọn. Không có thì 404. */
  private async placeOf(target: Target): Promise<Place> {
    if (target.scope === 'branch') {
      const branch = await this.branches
        .findById(target.branchId)
        .select('name')
        .lean()
        .exec();
      if (!branch) throw new NotFoundException('Không tìm thấy cơ sở');
      return { branchId: branch._id, branchName: branch.name };
    }
    if (target.scope === 'class') {
      const cls = await this.classes
        .findOne({ _id: target.classId, ...NOT_ARCHIVED })
        .select('name')
        .lean()
        .exec();
      if (!cls) throw new NotFoundException('Không tìm thấy lớp học');
      return { classId: cls._id, className: cls.name };
    }
    return {};
  }

  /**
   * Tài khoản đang hoạt động thuộc các nhóm và phạm vi đã chọn, mỗi người một lần. Gửi tất cả hoặc
   * theo cơ sở thì bỏ em đã nghỉ học, đã hoàn thành và phụ huynh chỉ có các em như vậy.
   */
  private async recipientsOf(target: Target): Promise<Recipient[]> {
    const ids =
      target.scope === 'all' ? undefined : await this.peopleIn(target);
    const people = await this.users
      .find({
        ...(ids ? { _id: { $in: ids } } : {}),
        role: { $in: target.roles },
        // Tài khoản cũ thiếu trường này được đăng nhập như đang hoạt động.
        status: { $in: [UserStatus.Active, null] },
        ...NOT_ARCHIVED,
        ...(target.scope === 'class' ? {} : STILL_HERE),
      })
      .select('role childrenIds childEmail')
      .lean<Person[]>()
      .exec();
    return target.scope === 'all' && target.roles.includes(UserRole.Parent)
      ? this.withoutFormerParents(people)
      : people;
  }

  /** Bỏ phụ huynh có con mà em nào cũng đã nghỉ học hoặc hoàn thành. */
  private async withoutFormerParents(people: Person[]): Promise<Person[]> {
    const students = await this.users
      .find({ role: UserRole.Student })
      .select('email learningStatus')
      .lean()
      .exec();
    const isHere = new Map<string, boolean>();
    for (const { _id, email, learningStatus } of students) {
      const here =
        !learningStatus || !FINISHED_STUDYING.includes(learningStatus);
      isHere.set(_id.toString(), here);
      if (email) isHere.set(email.toLowerCase().trim(), here);
    }
    return people.filter(({ role, childrenIds, childEmail }) => {
      if (role !== UserRole.Parent) return true;
      const children = [
        ...toIdSet(childrenIds),
        childEmail?.toLowerCase().trim() ?? '',
      ].flatMap((key) => isHere.get(key) ?? []);
      return children.length === 0 || children.includes(true);
    });
  }

  /** GV, HS và phụ huynh của các HS ấy trong một lớp, hoặc trong một cơ sở. */
  private async peopleIn({
    roles,
    scope,
    branchId,
    classId,
  }: Target): Promise<string[]> {
    const [classes, members] = await Promise.all([
      this.classes
        .find(
          scope === 'class'
            ? { _id: classId }
            : {
                branchId,
                status: { $in: ['active', null] },
                ...NOT_ARCHIVED,
              },
        )
        .select('teacherId studentIds')
        .lean()
        .exec(),
      scope === 'class'
        ? []
        : this.users
            .find({
              branchId,
              role: { $in: [UserRole.Teacher, UserRole.Student] },
              ...NOT_ARCHIVED,
            })
            .select('role')
            .lean<Recipient[]>()
            .exec(),
    ]);
    const teachers = members.filter((m) => m.role === UserRole.Teacher);
    const pupils = members.filter((m) => m.role === UserRole.Student);
    const idsOf = (values: unknown[]) =>
      [...toIdSet(values)].filter(isObjectIdString);
    const teacherIds = idsOf([
      ...teachers.map((m) => m._id),
      ...classes.map((c) => c.teacherId),
    ]);
    let studentIds = idsOf([
      ...pupils.map((m) => m._id),
      ...classes.flatMap((c) => c.studentIds ?? []),
    ]);
    if (scope === 'branch') {
      const here = await this.users
        .find({ _id: { $in: studentIds }, ...STILL_HERE })
        .select('_id')
        .lean()
        .exec();
      studentIds = idsOf(here);
    }
    const families = roles.includes(UserRole.Parent)
      ? await findStudentParentRecipients(this.users, studentIds)
      : [];
    return [
      ...new Set([
        ...teacherIds,
        ...studentIds,
        ...families.map((f) => f.userId),
      ]),
    ];
  }

  private notFound(): never {
    throw new NotFoundException('Không tìm thấy thông báo');
  }
}
