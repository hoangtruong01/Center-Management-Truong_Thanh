import { Injectable } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model, Types } from 'mongoose';
import { assertNotArchived } from '../common/archive/archive';
import { isObjectIdString } from '../common/authz';
import { UserRole } from '../common/enums/role.enum';
import { isDuplicateKeyError } from '../common/mongo/duplicate-key';
import type { Page } from '../common/pagination/page-query';
import { searchPattern } from '../common/pagination/search';
import { ClassDocument, ClassEntity } from '../classes/schemas/class.schema';
import {
  ClassPaymentRequest,
  ClassPaymentRequestDocument,
  ClassPaymentRequestStatus,
} from '../payment-requests/schemas/class-payment-request.schema';
import {
  StudentPaymentRequest,
  StudentPaymentRequestDocument,
  StudentPaymentRequestStatus,
} from '../payment-requests/schemas/student-payment-request.schema';
import { User, UserDocument } from '../users/schemas/user.schema';
import { vnMonthKey } from '../utils/vn-time';
import {
  GrantScholarshipDto,
  ListScholarshipsDto,
  StopScholarshipDto,
  UpdateScholarshipDto,
} from './dto/scholarship.dto';
import {
  ScholarshipAction,
  ScholarshipChange,
  ScholarshipHistoryEntry,
  ScholarshipItem,
  StudentScholarships,
  StudentScholarshipsDocument,
} from './schemas/student-scholarships.schema';
import type { ScholarshipSettings } from './schemas/scholarship-settings.schema';
import {
  assertPeriodOrder,
  assertScholarshipValue,
  scholarshipConflict,
  scholarshipNotFound,
  studentNotFound,
} from './scholarship-errors';
import {
  LEGACY_SCHOLARSHIP_FILTER,
  LegacyScholarshipFields,
  appliesTo,
  ScholarshipStatus,
  isExpiringSoon,
  lastPeriodOf,
  neverApplied,
  overlaps,
  statusOf,
} from './scholarship-rules';
import { legacyItems } from './legacy-scholarship';
import { ScholarshipSettingsService } from './scholarship-settings.service';

type Person = { _id: string; name: string };

export interface ScholarshipView {
  _id: string;
  student: {
    _id: string;
    name: string;
    studentCode?: string;
    archived: boolean;
  };
  classes: string[];
  type: Person | null;
  mode: ScholarshipItem['mode'];
  value: number;
  fromPeriod: string | null;
  toPeriod: string | null;
  lastPeriod: string | null;
  status: ScholarshipStatus;
  expiringSoon: boolean;
  reason: string;
  legacy: boolean;
  createdAt: Date;
  createdBy: Person | null;
  stoppedAt: Date | null;
  stopReason: string | null;
  /** Đã dừng nhưng chưa tính lại xong khoản chưa đóng: gửi lại lệnh dừng để tính tiếp. */
  unpaidPending: boolean;
}

export type ScholarshipDetail = ScholarshipView & {
  history: Array<Omit<ScholarshipHistoryEntry, 'by'> & { by: Person | null }>;
};

export interface ScholarshipWriteResult {
  scholarship: ScholarshipView;
  /** Kỳ có mức giảm thay đổi bởi lần ghi này, để tính lại khoản chưa đóng nếu admin chọn. */
  affects: (period: string) => boolean;
}

/** Mức giảm mới; loại null chỉ có khi form tài khoản cũ không gửi loại. */
export type NewScholarship = Pick<
  GrantScholarshipDto,
  'mode' | 'value' | 'fromPeriod' | 'toPeriod' | 'reason' | 'replaceId'
> & { typeId: string | null };

type StudentRow = LegacyScholarshipFields & {
  name: string;
  studentCode?: string;
  role: UserRole;
  archivedAt?: Date | null;
};

interface Entry {
  studentId: string;
  item: ScholarshipItem;
  /** Còn nằm trên hồ sơ người dùng, chưa có bản ghi riêng. */
  legacy: boolean;
}

interface Loaded {
  studentId: Types.ObjectId;
  /** 0: chưa có bản ghi. */
  rev: number;
  items: ScholarshipItem[];
  /** Như lúc đọc, để so kỳ nào đổi mức giảm. */
  before: ScholarshipItem[];
}

/** Hai danh sách học bổng cho mức giảm khác nhau ở kỳ này. */
const differsIn = (
  before: ScholarshipItem[],
  after: ScholarshipItem[],
  period: string,
): boolean => {
  const [a, b] = [before, after].map((items) =>
    items.find((i) => appliesTo(i, period)),
  );
  return a?.mode !== b?.mode || a?.value !== b?.value;
};

const STUDENT_FIELDS =
  'name studentCode role archivedAt hasScholarship scholarshipType scholarshipPercent createdAt';

const currentOf = (items: ScholarshipItem[]) =>
  items.find((i) => statusOf(i) === 'active') ??
  items.find((i) => statusOf(i) === 'upcoming');

@Injectable()
export class ScholarshipsService {
  constructor(
    @InjectModel(StudentScholarships.name)
    private readonly model: Model<StudentScholarshipsDocument>,
    @InjectModel(User.name) private readonly users: Model<UserDocument>,
    @InjectModel(ClassEntity.name)
    private readonly classes: Model<ClassDocument>,
    @InjectModel(ClassPaymentRequest.name)
    private readonly classRequests: Model<ClassPaymentRequestDocument>,
    @InjectModel(StudentPaymentRequest.name)
    private readonly studentRequests: Model<StudentPaymentRequestDocument>,
    private readonly settings: ScholarshipSettingsService,
  ) {}

  // ==================== ĐỌC ====================

  async list(query: ListScholarshipsDto): Promise<Page<ScholarshipView>> {
    const { page, limit, sort } = query;
    const [settings, all] = await Promise.all([
      this.settings.get(),
      this.allEntries(),
    ]);
    const pattern = searchPattern(query.q);
    const rows = all.filter(({ item, student }) => {
      if (query.typeId && String(item.typeId) !== query.typeId.toLowerCase()) {
        return false;
      }
      if (
        pattern &&
        !pattern.test(student.name.normalize('NFC')) &&
        !pattern.test(student.studentCode ?? '')
      ) {
        return false;
      }
      const status = statusOf(item);
      if (query.status === 'expiring') return isExpiringSoon(item);
      if (query.status === 'ended') {
        return status === 'expired' || status === 'stopped';
      }
      return !query.status || status === query.status;
    });

    const direction = sort.startsWith('-') ? -1 : 1;
    const field = sort.replace('-', '');
    const compare = (a: (typeof rows)[number], b: (typeof rows)[number]) => {
      if (field === 'studentName') {
        return a.student.name.localeCompare(b.student.name, 'vi');
      }
      if (field === 'lastPeriod') {
        // Không thời hạn xếp sau mọi kỳ có thật.
        const last = (r: typeof a) => lastPeriodOf(r.item) ?? '9999-12';
        return last(a).localeCompare(last(b));
      }
      return +a.item.createdAt - +b.item.createdAt;
    };
    rows.sort(
      (a, b) =>
        direction *
        (compare(a, b) || String(a.item._id).localeCompare(String(b.item._id))),
    );
    return {
      items: await this.toViews(
        rows.slice((page - 1) * limit, page * limit),
        settings,
      ),
      total: rows.length,
      page,
      limit,
    };
  }

  async summary(): Promise<{
    period: string;
    activeCount: number;
    expiringCount: number;
    discountTotal: number;
  }> {
    const period = vnMonthKey(new Date());
    const [all, requestIds] = await Promise.all([
      this.allEntries(),
      this.classRequests.distinct('_id', {
        periodKey: period,
        status: ClassPaymentRequestStatus.ACTIVE,
      }),
    ]);
    const [discount] = await this.studentRequests.aggregate<{ total: number }>([
      {
        $match: {
          classPaymentRequestId: { $in: requestIds },
          status: { $ne: StudentPaymentRequestStatus.CANCELLED },
        },
      },
      { $group: { _id: null, total: { $sum: '$discountAmount' } } },
    ]);
    return {
      period,
      activeCount: all.filter((e) => statusOf(e.item) === 'active').length,
      expiringCount: all.filter((e) => isExpiringSoon(e.item)).length,
      discountTotal: discount?.total ?? 0,
    };
  }

  /** Số học sinh đang áp dụng, theo id loại. */
  async activeCountByType(): Promise<Map<string, number>> {
    const counts = new Map<string, number>();
    for (const { item } of await this.allEntries()) {
      if (statusOf(item) !== 'active') continue;
      const id = String(item.typeId);
      counts.set(id, (counts.get(id) ?? 0) + 1);
    }
    return counts;
  }

  async detail(id: string): Promise<ScholarshipDetail> {
    const { studentId, rev, items } = await this.loadByScholarship(id);
    const item = this.itemIn(items, id);
    const settings = await this.settings.get();
    const [view] = await this.toViews(
      [{ studentId: String(studentId), item, legacy: rev === 0 }],
      settings,
    );
    const people = await this.peopleById(item.history.map((h) => h.by));
    return {
      ...view,
      history: item.history.map((h) => ({
        ...h,
        by: people.get(String(h.by)) ?? null,
      })),
    };
  }

  async ofStudent(studentId: string): Promise<{
    current: ScholarshipView | null;
    items: ScholarshipView[];
  }> {
    const loaded = await this.load(await this.studentById(studentId));
    const settings = await this.settings.get();
    const newestFirst = [...loaded.items].reverse();
    const views = await this.toViews(
      newestFirst.map((item) => ({
        studentId,
        item,
        legacy: loaded.rev === 0,
      })),
      settings,
    );
    const current = currentOf(loaded.items);
    return {
      current: views.find((v) => v._id === String(current?._id)) ?? null,
      items: views,
    };
  }

  /**
   * Học bổng hiện tại (đang hoặc sắp áp dụng) của những học sinh đã có bản ghi riêng. Có khoá mà
   * giá trị undefined nghĩa là mọi học bổng của em đó đã hết. Em không có khoá thì vẫn theo hồ sơ.
   */
  async currentByStudent(
    studentIds?: string[],
  ): Promise<Map<string, ScholarshipItem | undefined>> {
    const docs = await this.model
      .find(studentIds ? { _id: { $in: studentIds } } : {})
      .select('-items.history')
      .lean<StudentScholarships[]>()
      .exec();
    return new Map(docs.map((d) => [String(d._id), currentOf(d.items)]));
  }

  // ==================== GHI ====================

  async grant(
    dto: GrantScholarshipDto,
    adminId: string,
  ): Promise<ScholarshipWriteResult> {
    const { studentId, ...rest } = dto;
    return this.grantTo(studentId, rest, adminId);
  }

  /** `replaceAny`: thay học bổng cũ mà không cần admin xác nhận từng cái. */
  async grantTo(
    studentId: string,
    input: NewScholarship,
    adminId: string,
    { replaceAny = false } = {},
  ): Promise<ScholarshipWriteResult> {
    const student = await this.studentById(studentId);
    assertNotArchived('user', student);
    assertScholarshipValue(input.mode, input.value);
    const toPeriod = input.toPeriod ?? null;
    assertPeriodOrder(input.fromPeriod, toPeriod);
    const settings = await this.settings.get();
    if (input.typeId) this.assertTypeUsable(settings, input.typeId);

    const loaded = await this.load(student);
    const now = new Date();
    const by = new Types.ObjectId(adminId);
    const item: ScholarshipItem = {
      _id: new Types.ObjectId(),
      typeId: input.typeId ? new Types.ObjectId(input.typeId) : null,
      mode: input.mode,
      value: input.value,
      fromPeriod: input.fromPeriod,
      toPeriod,
      stoppedFrom: null,
      stoppedAt: null,
      stopReason: null,
      reason: input.reason,
      createdAt: now,
      createdBy: by,
      history: [
        { action: 'grant', at: now, by, reason: input.reason, changes: [] },
      ],
    };

    const replaced = loaded.items.filter((old) => overlaps(old, item));
    const newest = replaced.at(-1);
    if (newest && !replaceAny && String(newest._id) !== input.replaceId) {
      const [current] = await this.toViews(
        [{ studentId, item: newest, legacy: loaded.rev === 0 }],
        settings,
      );
      throw scholarshipConflict('SCHOLARSHIP_EXISTS', { current });
    }
    // Admin xác nhận thay một học bổng mà nay không còn trùng: đã có người dừng hoặc thay nó.
    if (!newest && input.replaceId) {
      throw scholarshipConflict('SCHOLARSHIP_CHANGED');
    }
    for (const old of replaced) {
      old.stoppedFrom = input.fromPeriod;
      old.stoppedAt = now;
      old.stopReason = 'Thay bằng học bổng mới';
      this.log(old, 'replace', input.reason, by, now);
    }
    loaded.items.push(item);
    return this.saveAndView(loaded, item, settings);
  }

  /**
   * Tài khoản vừa tạo có học bổng trên hồ sơ: ghi thành bản ghi riêng ngay, người cấp là admin tạo
   * tài khoản. Lỗi thì hồ sơ vẫn còn học bổng nên em không mất mức giảm.
   */
  async adoptProfile(
    studentId: string,
    adminId: string,
    reason: string,
  ): Promise<void> {
    const loaded = await this.load(await this.studentById(studentId));
    const [item] = loaded.items;
    if (loaded.rev !== 0 || !item) return;
    const by = new Types.ObjectId(adminId);
    Object.assign(item, {
      reason,
      createdBy: by,
      history: [
        { action: 'grant', at: item.createdAt, by, reason, changes: [] },
      ],
    });
    await this.model.create({ _id: loaded.studentId, rev: 1, items: [item] });
  }

  async update(
    id: string,
    dto: Omit<UpdateScholarshipDto, 'typeId'> & { typeId?: string | null },
    adminId: string,
  ): Promise<ScholarshipWriteResult> {
    const loaded = await this.loadByScholarship(id);
    const item = this.itemIn(loaded.items, id);
    if (item.stoppedAt) throw scholarshipConflict('SCHOLARSHIP_STOPPED');
    const settings = await this.settings.get();

    const next = {
      typeId:
        dto.typeId === undefined
          ? item.typeId
          : dto.typeId && new Types.ObjectId(dto.typeId),
      mode: dto.mode ?? item.mode,
      value: dto.value ?? item.value,
      fromPeriod: dto.fromPeriod ?? item.fromPeriod,
      toPeriod: dto.toPeriod === undefined ? item.toPeriod : dto.toPeriod,
    } as Pick<
      ScholarshipItem,
      'typeId' | 'mode' | 'value' | 'fromPeriod' | 'toPeriod'
    >;
    if (next.mode !== item.mode || dto.value !== undefined) {
      assertScholarshipValue(next.mode, dto.value);
    }
    assertPeriodOrder(next.fromPeriod, next.toPeriod);
    const typeChanged = String(next.typeId) !== String(item.typeId);
    if (typeChanged && next.typeId) {
      this.assertTypeUsable(settings, String(next.typeId));
    }

    const typeName = (typeId: Types.ObjectId | null) =>
      this.typeOf(settings, typeId)?.name ?? null;
    const changes: ScholarshipChange[] = [
      ...(typeChanged
        ? [
            {
              field: 'type' as const,
              from: typeName(item.typeId),
              to: typeName(next.typeId),
            },
          ]
        : []),
      ...(['mode', 'value', 'fromPeriod', 'toPeriod'] as const)
        .filter((field) => next[field] !== item[field])
        .map((field) => ({ field, from: item[field], to: next[field] })),
    ];
    if (changes.length === 0) {
      const [scholarship] = await this.toViews(
        [
          {
            studentId: String(loaded.studentId),
            item,
            legacy: loaded.rev === 0,
          },
        ],
        settings,
      );
      // Gửi lại y nguyên là cách chạy lại việc tính khoản chưa đóng.
      return { scholarship, affects: (period) => appliesTo(item, period) };
    }
    assertNotArchived('user', await this.studentById(String(loaded.studentId)));

    const extended =
      changes.length === 1 &&
      changes[0].field === 'toPeriod' &&
      !!item.toPeriod &&
      (!next.toPeriod || next.toPeriod > item.toPeriod);
    Object.assign(item, next);
    if (loaded.items.some((other) => other !== item && overlaps(other, item))) {
      throw scholarshipConflict('SCHOLARSHIP_PERIOD_OVERLAP');
    }
    this.log(
      item,
      extended ? 'extend' : 'update',
      dto.reason,
      new Types.ObjectId(adminId),
      new Date(),
      changes,
    );
    return this.saveAndView(loaded, item, settings);
  }

  async stop(
    id: string,
    dto: StopScholarshipDto,
    adminId: string,
  ): Promise<ScholarshipWriteResult> {
    const loaded = await this.loadByScholarship(id);
    const item = this.itemIn(loaded.items, id);
    const status = statusOf(item);
    if (status === 'stopped' || status === 'expired') {
      if (item.unpaidPending && dto.applyToUnpaid) {
        return this.resumeStop(loaded, item);
      }
      throw scholarshipConflict('SCHOLARSHIP_STOPPED');
    }
    const now = new Date();
    item.stoppedFrom = vnMonthKey(now);
    item.stoppedAt = now;
    item.stopReason = dto.reason;
    if (dto.applyToUnpaid) item.unpaidPending = true;
    this.log(item, 'stop', dto.reason, new Types.ObjectId(adminId), now);
    return this.saveAndView(loaded, item, await this.settings.get());
  }

  /** Đã tính xong khoản chưa đóng của lệnh dừng. */
  async finishStop(id: string): Promise<void> {
    await this.model
      .updateOne(
        { 'items._id': new Types.ObjectId(id) },
        { $unset: { 'items.$.unpaidPending': 1 } },
      )
      .exec();
  }

  // ==================== NỘI BỘ ====================

  /** Lệnh dừng đã ghi nhưng chưa tính lại xong: trả đúng các kỳ nó làm đổi, không ghi gì thêm. */
  private async resumeStop(
    { studentId, items }: Loaded,
    item: ScholarshipItem,
  ): Promise<ScholarshipWriteResult> {
    const [scholarship] = await this.toViews(
      [{ studentId: String(studentId), item, legacy: false }],
      await this.settings.get(),
    );
    const beforeStop = items.map((i) =>
      i === item ? { ...i, stoppedFrom: null } : i,
    );
    return {
      scholarship,
      affects: (period) => differsIn(beforeStop, items, period),
    };
  }

  /** Mọi học bổng của học sinh chưa lưu trữ, kể cả học bổng còn nằm trên hồ sơ. */
  private async allEntries(): Promise<Array<Entry & { student: StudentRow }>> {
    const docs = await this.model
      .find()
      .select('-items.history')
      .lean<StudentScholarships[]>()
      .exec();
    const byId = new Map(docs.map((d) => [String(d._id), d]));
    const [students, settings] = await Promise.all([
      this.users
        .find({
          role: UserRole.Student,
          archivedAt: null,
          $or: [
            { _id: { $in: docs.map((d) => d._id) } },
            LEGACY_SCHOLARSHIP_FILTER,
          ],
        })
        .select(STUDENT_FIELDS)
        .lean<StudentRow[]>()
        .exec(),
      this.settings.get(),
    ]);
    return students.flatMap((student) => {
      const doc = byId.get(String(student._id));
      const items = doc?.items ?? legacyItems(student, settings);
      return items.map((item) => ({
        studentId: String(student._id),
        item,
        legacy: !doc,
        student,
      }));
    });
  }

  private async studentById(id: string): Promise<StudentRow> {
    const student = isObjectIdString(id)
      ? await this.users
          .findOne({ _id: id, role: UserRole.Student })
          .select(STUDENT_FIELDS)
          .lean<StudentRow>()
          .exec()
      : null;
    if (!student) throw studentNotFound();
    return student;
  }

  private loaded(
    studentId: Types.ObjectId,
    rev: number,
    items: ScholarshipItem[],
  ): Loaded {
    return { studentId, rev, items, before: items.map((i) => ({ ...i })) };
  }

  private async load(student: StudentRow): Promise<Loaded> {
    const doc = await this.model
      .findById(student._id)
      .lean<StudentScholarships>()
      .exec();
    return this.loaded(
      student._id,
      doc?.rev ?? 0,
      doc?.items ?? legacyItems(student, await this.settings.get()),
    );
  }

  /** Học bổng còn nằm trên hồ sơ mang chính id của học sinh, giữ nguyên khi chuyển sang bản ghi. */
  private async loadByScholarship(id: string): Promise<Loaded> {
    if (!isObjectIdString(id)) throw scholarshipNotFound();
    const doc = await this.model
      .findOne({ 'items._id': new Types.ObjectId(id) })
      .lean<StudentScholarships>()
      .exec();
    if (doc) return this.loaded(doc._id, doc.rev, doc.items);
    const loaded = await this.load(
      await this.studentById(id).catch(() => {
        throw scholarshipNotFound();
      }),
    );
    this.itemIn(loaded.items, id);
    return loaded;
  }

  private itemIn(items: ScholarshipItem[], id: string): ScholarshipItem {
    const item = items.find((i) => String(i._id) === id.toLowerCase());
    if (!item) throw scholarshipNotFound();
    return item;
  }

  private typeOf(settings: ScholarshipSettings, id: Types.ObjectId | null) {
    return id
      ? settings.types.find((t) => String(t._id) === String(id))
      : undefined;
  }

  private assertTypeUsable(settings: ScholarshipSettings, id: string): void {
    const type = settings.types.find((t) => String(t._id) === id.toLowerCase());
    if (!type) throw scholarshipNotFound();
    if (!type.active) throw scholarshipConflict('SCHOLARSHIP_TYPE_INACTIVE');
  }

  private log(
    item: ScholarshipItem,
    action: ScholarshipAction,
    reason: string,
    by: Types.ObjectId,
    at: Date,
    changes: ScholarshipChange[] = [],
  ): void {
    item.history.push({ action, at, by, reason, changes });
  }

  /** Ghi nếu chưa ai ghi từ lúc đọc, không thì 409. */
  private async saveAndView(
    { studentId, rev, items, before }: Loaded,
    item: ScholarshipItem,
    settings: ScholarshipSettings,
  ): Promise<ScholarshipWriteResult> {
    if (rev === 0) {
      try {
        await this.model.create({ _id: studentId, rev: 1, items });
      } catch (err) {
        if (!isDuplicateKeyError(err)) throw err;
        throw scholarshipConflict('SCHOLARSHIP_CHANGED');
      }
    } else {
      const { matchedCount } = await this.model
        .updateOne({ _id: studentId, rev }, { $set: { items, rev: rev + 1 } })
        .exec();
      if (matchedCount === 0) throw scholarshipConflict('SCHOLARSHIP_CHANGED');
    }
    const [scholarship] = await this.toViews(
      [{ studentId: String(studentId), item, legacy: false }],
      settings,
    );
    return {
      scholarship,
      affects: (period) =>
        differsIn(before, items, period) ||
        (!item.stoppedAt && appliesTo(item, period)),
    };
  }

  private async toViews(
    entries: Entry[],
    settings: ScholarshipSettings,
  ): Promise<ScholarshipView[]> {
    const studentIds = [...new Set(entries.map((e) => e.studentId))];
    const [students, classes, creators] = await Promise.all([
      this.users
        .find({ _id: { $in: studentIds } })
        .select('name studentCode archivedAt')
        .lean<StudentRow[]>()
        .exec(),
      this.classes
        .find({
          studentIds: { $in: studentIds },
          status: 'active',
          archivedAt: null,
        })
        .select('name studentIds')
        .sort({ name: 1 })
        .lean<Array<{ name: string; studentIds: Types.ObjectId[] }>>()
        .exec(),
      this.peopleById(entries.map((e) => e.item.createdBy)),
    ]);
    const studentsById = new Map(students.map((s) => [String(s._id), s]));
    return entries.map(({ studentId, item, legacy }) => {
      const student = studentsById.get(studentId);
      const type = this.typeOf(settings, item.typeId);
      return {
        _id: String(item._id),
        student: {
          _id: studentId,
          name: student?.name ?? '',
          studentCode: student?.studentCode,
          archived: !!student?.archivedAt,
        },
        classes: classes
          .filter((c) => c.studentIds.some((s) => String(s) === studentId))
          .map((c) => c.name),
        type: type ? { _id: String(type._id), name: type.name } : null,
        mode: item.mode,
        value: item.value,
        fromPeriod: item.fromPeriod,
        toPeriod: item.toPeriod,
        lastPeriod: neverApplied(item) ? null : lastPeriodOf(item),
        status: statusOf(item),
        expiringSoon: isExpiringSoon(item),
        reason: item.reason,
        legacy,
        createdAt: item.createdAt,
        createdBy: creators.get(String(item.createdBy)) ?? null,
        stoppedAt: item.stoppedAt ?? null,
        stopReason: item.stopReason ?? null,
        unpaidPending: !!item.unpaidPending,
      };
    });
  }

  private async peopleById(
    ids: Array<Types.ObjectId | null>,
  ): Promise<Map<string, Person>> {
    const known = ids.filter((id) => id !== null);
    if (known.length === 0) return new Map();
    const people = await this.users
      .find({ _id: { $in: known } })
      .select('name')
      .lean<Array<{ _id: Types.ObjectId; name: string }>>()
      .exec();
    return new Map(
      people.map((p) => [String(p._id), { _id: String(p._id), name: p.name }]),
    );
  }
}
