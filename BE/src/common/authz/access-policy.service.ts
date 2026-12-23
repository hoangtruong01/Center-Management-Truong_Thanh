import {
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model, Types } from 'mongoose';
import { User, UserDocument } from '../../users/schemas/user.schema';
import {
  ClassDocument,
  ClassEntity,
} from '../../classes/schemas/class.schema';
import { UserRole } from '../enums/role.enum';
import { Actor } from './actor';
import {
  idIn,
  idVariants,
  idVariantsOf,
  isObjectIdString,
  sameId,
  toIdSet,
  toIdString,
} from './id.util';

/** Thông tin lớp tối thiểu để quyết định quyền. */
export interface ClassLite {
  _id: unknown;
  teacherId?: unknown;
  studentIds?: unknown[];
  branchId?: unknown;
  status?: string;
}
/** Id lớp, hoặc lớp đã load sẵn (khi đó không truy vấn lại). */
export type ClassRef = string | Types.ObjectId | ClassLite;

export const NOT_FOUND_MESSAGE = 'Không tìm thấy dữ liệu';

interface ActorCache {
  childIds?: Promise<ReadonlySet<string>>;
  taughtClasses?: Promise<ClassLite[]>;
  taughtStudentIds?: Promise<ReadonlySet<string>>;
  classes: Map<string, Promise<ClassLite | null>>;
}

type MongoFilter = Record<string, unknown>;

/**
 * Bộ kiểm quyền dùng chung (SEC-04). Chỉ biết User và Class: việc tra tài nguyên
 * (buổi học, bài tập, bài nộp...) ra lớp do service của từng module làm, rồi truyền ClassRef vào.
 *
 * Quy ước:
 * - Hàm can... và is...: trả boolean.
 * - assert*: không đạt thì 404 "Không tìm thấy dữ liệu" (không lộ dữ liệu có tồn tại hay không),
 *   trừ assertSameBranch trả 403 (danh sách chi nhánh vốn công khai).
 * - Mọi truy vấn quan hệ dùng aggregate (không ép kiểu) + idVariants để khớp cả dữ liệu cũ lưu chuỗi.
 * - Kết quả tra quan hệ được nhớ theo từng Actor (1 Actor = 1 request).
 */
@Injectable()
export class AccessPolicyService {
  private readonly cache = new WeakMap<Actor, ActorCache>();

  constructor(
    @InjectModel(User.name) private readonly users: Model<UserDocument>,
    @InjectModel(ClassEntity.name)
    private readonly classes: Model<ClassDocument>,
  ) {}

  // ---------- Đồng bộ, không truy vấn DB ----------

  isAdmin(a: Actor): boolean {
    return a.role === UserRole.Admin;
  }

  isSelf(a: Actor, userId: unknown): boolean {
    return sameId(a.id, userId);
  }

  /** Admin luôn true. */
  sameBranch(a: Actor, branchId: unknown): boolean {
    return this.isAdmin(a) || sameId(a.branchId, branchId);
  }

  /**
   * Chi nhánh mà service được phép dùng để lọc.
   * - Admin: chi nhánh yêu cầu; 'ALL' hoặc rỗng => undefined (tất cả).
   * - Người khác: luôn là chi nhánh của mình; yêu cầu chi nhánh khác => 403; chưa gắn chi nhánh => 403.
   */
  effectiveBranchId(a: Actor, requested?: unknown): string | undefined {
    const wanted =
      requested === undefined || requested === null || requested === ''
        ? undefined
        : requested;
    if (this.isAdmin(a)) {
      if (wanted === undefined || wanted === 'ALL') return undefined;
      if (typeof wanted !== 'string') {
        throw new ForbiddenException('Chi nhánh không hợp lệ');
      }
      return toIdString(wanted) ?? undefined;
    }
    if (!a.branchId) {
      throw new ForbiddenException('Tài khoản chưa gắn chi nhánh');
    }
    if (wanted !== undefined && (typeof wanted !== 'string' || !sameId(wanted, a.branchId))) {
      throw new ForbiddenException('Không có quyền với chi nhánh này');
    }
    return a.branchId;
  }

  // ---------- Quan hệ (có cache theo Actor) ----------

  private bucket(a: Actor): ActorCache {
    let c = this.cache.get(a);
    if (!c) {
      c = { classes: new Map() };
      this.cache.set(a, c);
    }
    return c;
  }

  /** Bỏ cache của Actor (gọi khi chính request đó vừa đổi ghi danh hoặc liên kết PH–con). */
  invalidate(a: Actor): void {
    this.cache.delete(a);
  }

  /**
   * Con của phụ huynh: users.childrenIds (admin đặt) + học sinh có email = childEmail.
   * Không ghép theo tên/SĐT (chính sách đã chốt).
   */
  getChildIds(a: Actor): Promise<ReadonlySet<string>> {
    if (a.role !== UserRole.Parent) return Promise.resolve(new Set<string>());
    const c = this.bucket(a);
    c.childIds ??= (async () => {
      const ids = toIdSet(a.childrenIds);
      if (a.childEmail) {
        const child = await this.users
          .findOne({ email: a.childEmail, role: UserRole.Student }, { _id: 1 })
          .lean();
        const id = toIdString(child?._id);
        if (id) ids.add(id);
      }
      return ids;
    })();
    return c.childIds;
  }

  private getTaughtClasses(a: Actor): Promise<ClassLite[]> {
    if (a.role !== UserRole.Teacher) return Promise.resolve([]);
    const c = this.bucket(a);
    c.taughtClasses ??= this.classes
      .aggregate<ClassLite>([
        { $match: { teacherId: { $in: idVariants(a.id) } } },
        { $project: { teacherId: 1, studentIds: 1, branchId: 1, status: 1 } },
      ])
      .exec()
      .then((rows) => {
        for (const row of rows) {
          const id = toIdString(row._id);
          if (id && !c.classes.has(id)) c.classes.set(id, Promise.resolve(row));
        }
        return rows;
      });
    return c.taughtClasses;
  }

  async getTaughtClassIds(a: Actor): Promise<ReadonlySet<string>> {
    return toIdSet((await this.getTaughtClasses(a)).map((x) => x._id));
  }

  getTaughtStudentIds(a: Actor): Promise<ReadonlySet<string>> {
    if (a.role !== UserRole.Teacher) return Promise.resolve(new Set<string>());
    const c = this.bucket(a);
    c.taughtStudentIds ??= this.getTaughtClasses(a).then((rows) =>
      toIdSet(rows.flatMap((r) => r.studentIds ?? [])),
    );
    return c.taughtStudentIds;
  }

  /** Lớp mà một học sinh đang học. */
  async getEnrolledClassIds(studentId: unknown): Promise<ReadonlySet<string>> {
    const variants = idVariants(studentId);
    if (variants.length === 0) return new Set();
    const rows = await this.classes
      .aggregate<{ _id: unknown }>([
        { $match: { studentIds: { $in: variants } } },
        { $project: { _id: 1 } },
      ])
      .exec();
    return toIdSet(rows.map((r) => r._id));
  }

  /** Load lớp (có cache). Trả null nếu id sai hoặc không có. */
  async loadClass(cls: ClassRef, a: Actor): Promise<ClassLite | null> {
    if (cls && typeof cls === 'object' && !(cls instanceof Types.ObjectId)) {
      return cls;
    }
    const id = toIdString(cls);
    if (!id || !isObjectIdString(id)) return null;
    const c = this.bucket(a);
    // Danh sách lớp GV dạy đang tải thì chờ: lớp cần tìm thường nằm sẵn trong đó.
    if (!c.classes.has(id) && c.taughtClasses) await c.taughtClasses;
    let p = c.classes.get(id);
    if (!p) {
      p = this.classes
        .aggregate<ClassLite>([
          { $match: { _id: new Types.ObjectId(id) } },
          { $project: { teacherId: 1, studentIds: 1, branchId: 1, status: 1 } },
        ])
        .exec()
        .then((rows) => rows[0] ?? null);
      c.classes.set(id, p);
    }
    return p;
  }

  async isParentOf(a: Actor, studentId: unknown): Promise<boolean> {
    if (a.role !== UserRole.Parent) return false;
    const id = toIdString(studentId);
    return id !== null && (await this.getChildIds(a)).has(id);
  }

  async isTeacherOfClass(a: Actor, cls: ClassRef): Promise<boolean> {
    if (a.role !== UserRole.Teacher) return false;
    const loaded = await this.loadClass(cls, a);
    return !!loaded && sameId(loaded.teacherId, a.id);
  }

  async isStudentInClass(
    studentId: unknown,
    cls: ClassRef,
    a: Actor,
  ): Promise<boolean> {
    const loaded = await this.loadClass(cls, a);
    return !!loaded && idIn(loaded.studentIds, studentId);
  }

  async isTeacherOfStudent(a: Actor, studentId: unknown): Promise<boolean> {
    if (a.role !== UserRole.Teacher) return false;
    const id = toIdString(studentId);
    return id !== null && (await this.getTaughtStudentIds(a)).has(id);
  }

  /** Admin | chính học sinh | phụ huynh của học sinh | giáo viên đang dạy học sinh. */
  async canViewStudent(a: Actor, studentId: unknown): Promise<boolean> {
    if (this.isAdmin(a)) return true;
    if (toIdString(studentId) === null) return false;
    if (this.isSelf(a, studentId)) return true;
    if (a.role === UserRole.Parent) return this.isParentOf(a, studentId);
    if (a.role === UserRole.Teacher) return this.isTeacherOfStudent(a, studentId);
    return false;
  }

  /** Admin | giáo viên của lớp. */
  async canTeachClass(a: Actor, cls: ClassRef): Promise<boolean> {
    if (this.isAdmin(a)) {
      return (await this.loadClass(cls, a)) !== null;
    }
    return this.isTeacherOfClass(a, cls);
  }

  /** Như canTeachClass, cộng giáo viên được gán riêng cho buổi (dạy thay). */
  async canTeachSession(
    a: Actor,
    s: { teacherId?: unknown; classId: unknown },
  ): Promise<boolean> {
    if (this.isAdmin(a)) return true;
    if (a.role !== UserRole.Teacher) return false;
    if (sameId(s.teacherId, a.id)) return true;
    const classId = toIdString(s.classId);
    return classId !== null && this.isTeacherOfClass(a, classId);
  }

  /** Admin | giáo viên của lớp | học sinh trong lớp | phụ huynh có con trong lớp. */
  async isClassMember(a: Actor, cls: ClassRef): Promise<boolean> {
    const loaded = await this.loadClass(cls, a);
    if (!loaded) return false;
    if (this.isAdmin(a)) return true;
    switch (a.role) {
      case UserRole.Teacher:
        return sameId(loaded.teacherId, a.id);
      case UserRole.Student:
        return idIn(loaded.studentIds, a.id);
      case UserRole.Parent: {
        const children = await this.getChildIds(a);
        return (loaded.studentIds ?? []).some((s) => {
          const id = toIdString(s);
          return id !== null && children.has(id);
        });
      }
      default:
        return false;
    }
  }

  // ---------- assert*: không đạt => 404 ----------

  private notFound(): never {
    throw new NotFoundException(NOT_FOUND_MESSAGE);
  }

  async assertCanViewStudent(a: Actor, studentId: unknown): Promise<void> {
    if (!(await this.canViewStudent(a, studentId))) this.notFound();
  }

  async assertParentOf(a: Actor, studentId: unknown): Promise<void> {
    if (this.isAdmin(a)) return;
    if (!(await this.isParentOf(a, studentId))) this.notFound();
  }

  /** Trả lớp đã load để dùng tiếp (không truy vấn lại). */
  async assertCanTeachClass(a: Actor, cls: ClassRef): Promise<ClassLite> {
    const loaded = await this.loadClass(cls, a);
    if (!loaded) this.notFound();
    if (!(await this.canTeachClass(a, loaded))) this.notFound();
    return loaded;
  }

  async assertClassMember(a: Actor, cls: ClassRef): Promise<ClassLite> {
    const loaded = await this.loadClass(cls, a);
    if (!loaded) this.notFound();
    if (!(await this.isClassMember(a, loaded))) this.notFound();
    return loaded;
  }

  /** Mọi học sinh trong danh sách phải thuộc lớp. Dùng khi ghi điểm/điểm danh hàng loạt. */
  async assertStudentsInClass(
    studentIds: unknown[],
    cls: ClassRef,
    a: Actor,
  ): Promise<void> {
    const loaded = await this.loadClass(cls, a);
    if (!loaded) this.notFound();
    const members = toIdSet(loaded.studentIds);
    for (const s of studentIds) {
      const id = toIdString(s);
      if (!id || !members.has(id)) this.notFound();
    }
  }

  /** Chủ tài nguyên (admin cũng qua). */
  assertOwner(a: Actor, ownerId: unknown): void {
    if (this.isAdmin(a)) return;
    if (!sameId(a.id, ownerId)) this.notFound();
  }

  /** 403 thay vì 404 vì danh sách chi nhánh vốn công khai. */
  assertSameBranch(a: Actor, branchId: unknown): void {
    if (!this.sameBranch(a, branchId)) {
      throw new ForbiddenException('Không có quyền với chi nhánh này');
    }
  }

  // ---------- Bộ lọc cho route trả danh sách ----------
  // Dùng trong aggregate hoặc collection (không ép kiểu). Với Model.find(), field
  // kiểu ObjectId sẽ bị ép kiểu nên chỉ khớp bản ghi lưu ObjectId.

  /** Admin {}; HS: mình; PH: các con; GV: học sinh lớp mình. Tập rỗng => không khớp gì. */
  async studentScopeFilter(a: Actor, field = 'studentId'): Promise<MongoFilter> {
    if (this.isAdmin(a)) return {};
    let ids: Iterable<string>;
    switch (a.role) {
      case UserRole.Student:
        ids = [a.id];
        break;
      case UserRole.Parent:
        ids = await this.getChildIds(a);
        break;
      case UserRole.Teacher:
        ids = await this.getTaughtStudentIds(a);
        break;
      default:
        ids = [];
    }
    return { [field]: { $in: idVariantsOf(ids) } };
  }

  /** Admin {}; GV: lớp mình dạy; HS: lớp mình học; PH: lớp của các con. */
  async classScopeFilter(a: Actor): Promise<MongoFilter> {
    if (this.isAdmin(a)) return {};
    switch (a.role) {
      case UserRole.Teacher:
        return { teacherId: { $in: idVariants(a.id) } };
      case UserRole.Student:
        return { studentIds: { $in: idVariants(a.id) } };
      case UserRole.Parent:
        return {
          studentIds: { $in: idVariantsOf(await this.getChildIds(a)) },
        };
      default:
        return { _id: { $in: [] } };
    }
  }
}
