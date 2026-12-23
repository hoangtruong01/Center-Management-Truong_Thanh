import { ForbiddenException, NotFoundException } from '@nestjs/common';
import { MongoMemoryServer } from 'mongodb-memory-server';
import mongoose, { Connection, Model, Types } from 'mongoose';
import { User, UserDocument, UserSchema } from '../../users/schemas/user.schema';
import {
  ClassDocument,
  ClassEntity,
  ClassSchema,
} from '../../classes/schemas/class.schema';
import { UserRole } from '../enums/role.enum';
import { AccessPolicyService } from './access-policy.service';
import { Actor, toActor } from './actor';

/**
 * Dữ liệu mẫu (2 chi nhánh):
 *  - GV t1 dạy lớp A (HS s1, s2), lưu chuẩn ObjectId.
 *  - GV t2 dạy lớp B (HS s3), lớp B lưu teacherId/studentIds dạng CHUỖI (dữ liệu cũ).
 *  - PH p1: con s1 qua childEmail. PH p2: con s3 qua childrenIds (chuỗi).
 *  - HS s4 không thuộc lớp nào, chi nhánh 2.
 */
describe('AccessPolicyService', () => {
  let mongo: MongoMemoryServer;
  let conn: Connection;
  let users: Model<UserDocument>;
  let classes: Model<ClassDocument>;
  let policy: AccessPolicyService;

  const id = () => new Types.ObjectId();
  const branch1 = id();
  const branch2 = id();
  const [admin, t1, t2, s1, s2, s3, s4, p1, p2] = Array.from({ length: 9 }, id);
  const classA = id();
  const classB = id();

  const actor = (
    _id: Types.ObjectId,
    role: UserRole,
    extra: Partial<{ branchId: unknown; childrenIds: unknown[]; childEmail: string }> = {},
  ): Actor =>
    toActor({ _id, role, branchId: branch1.toHexString(), ...extra });

  beforeAll(async () => {
    mongo = await MongoMemoryServer.create();
    conn = await mongoose.createConnection(mongo.getUri()).asPromise();
    users = conn.model(User.name, UserSchema) as unknown as Model<UserDocument>;
    classes = conn.model(
      ClassEntity.name,
      ClassSchema,
    ) as unknown as Model<ClassDocument>;
    policy = new AccessPolicyService(users, classes);

    await users.collection.insertMany([
      { _id: s1, name: 'S1', email: 's1@x.vn', role: 'student', passwordHash: 'x' },
      { _id: s2, name: 'S2', email: 's2@x.vn', role: 'student', passwordHash: 'x' },
      { _id: s3, name: 'S3', email: 's3@x.vn', role: 'student', passwordHash: 'x' },
      { _id: s4, name: 'S4', email: 's4@x.vn', role: 'student', passwordHash: 'x' },
      // Phụ huynh trùng email với học sinh không được tính là "con"
      { _id: id(), name: 'Fake', email: 'fake@x.vn', role: 'parent', passwordHash: 'x' },
    ]);
    // Lớp A: chuẩn ObjectId
    await classes.collection.insertOne({
      _id: classA,
      name: 'A',
      teacherId: t1,
      branchId: branch1,
      studentIds: [s1, s2],
    });
    // Lớp B: dữ liệu cũ lưu chuỗi
    await classes.collection.insertOne({
      _id: classB,
      name: 'B',
      teacherId: t2.toHexString(),
      branchId: branch2.toHexString(),
      studentIds: [s3.toHexString()],
    });
  });

  afterAll(async () => {
    await conn?.close();
    await mongo?.stop();
  });

  describe('canViewStudent: bảng đúng/sai theo vai trò', () => {
    const cases: Array<[string, () => Actor, Types.ObjectId, boolean]> = [
      ['admin xem mọi HS', () => actor(admin, UserRole.Admin), s4, true],
      ['HS xem chính mình', () => actor(s1, UserRole.Student), s1, true],
      ['HS không xem bạn cùng lớp', () => actor(s1, UserRole.Student), s2, false],
      ['PH xem con (childEmail)', () => actor(p1, UserRole.Parent, { childEmail: ' S1@X.VN ' }), s1, true],
      ['PH không xem bạn của con', () => actor(p1, UserRole.Parent, { childEmail: 's1@x.vn' }), s2, false],
      ['PH xem con (childrenIds chuỗi)', () => actor(p2, UserRole.Parent, { childrenIds: [s3.toHexString()] }), s3, true],
      ['childEmail trỏ tới tài khoản không phải HS thì không tính', () => actor(p1, UserRole.Parent, { childEmail: 'fake@x.vn' }), s1, false],
      ['GV xem HS lớp mình', () => actor(t1, UserRole.Teacher), s2, true],
      ['GV không xem HS lớp khác', () => actor(t1, UserRole.Teacher), s3, false],
      ['GV của lớp lưu chuỗi xem được HS (dữ liệu cũ)', () => actor(t2, UserRole.Teacher), s3, true],
      ['GV không xem HS không thuộc lớp nào', () => actor(t2, UserRole.Teacher), s4, false],
    ];
    it.each(cases)('%s', async (_name, make, target, expected) => {
      await expect(policy.canViewStudent(make(), target)).resolves.toBe(expected);
    });

    it('id rác không qua được', async () => {
      const a = actor(t1, UserRole.Teacher);
      await expect(policy.canViewStudent(a, { name: 'x' })).resolves.toBe(false);
      await expect(policy.canViewStudent(a, null)).resolves.toBe(false);
      await expect(
        policy.canViewStudent(actor(admin, UserRole.Admin), null),
      ).resolves.toBe(true);
    });
  });

  describe('lớp học', () => {
    it('canTeachClass: chỉ GV của lớp và admin; lớp không tồn tại => false', async () => {
      await expect(policy.canTeachClass(actor(t1, UserRole.Teacher), classA)).resolves.toBe(true);
      await expect(policy.canTeachClass(actor(t1, UserRole.Teacher), classB)).resolves.toBe(false);
      await expect(policy.canTeachClass(actor(t2, UserRole.Teacher), classB.toHexString())).resolves.toBe(true);
      await expect(policy.canTeachClass(actor(admin, UserRole.Admin), classB)).resolves.toBe(true);
      await expect(policy.canTeachClass(actor(admin, UserRole.Admin), id())).resolves.toBe(false);
      await expect(policy.canTeachClass(actor(s1, UserRole.Student), classA)).resolves.toBe(false);
      await expect(policy.canTeachClass(actor(t1, UserRole.Teacher), 'rác')).resolves.toBe(false);
    });

    it('isClassMember theo 4 vai trò', async () => {
      await expect(policy.isClassMember(actor(s1, UserRole.Student), classA)).resolves.toBe(true);
      await expect(policy.isClassMember(actor(s3, UserRole.Student), classA)).resolves.toBe(false);
      await expect(policy.isClassMember(actor(s3, UserRole.Student), classB)).resolves.toBe(true);
      await expect(
        policy.isClassMember(actor(p2, UserRole.Parent, { childrenIds: [s3] }), classB),
      ).resolves.toBe(true);
      await expect(
        policy.isClassMember(actor(p2, UserRole.Parent, { childrenIds: [s3] }), classA),
      ).resolves.toBe(false);
      await expect(policy.isClassMember(actor(t1, UserRole.Teacher), classB)).resolves.toBe(false);
    });

    it('canTeachSession: GV dạy thay được gán riêng cho buổi', async () => {
      const a = actor(t2, UserRole.Teacher);
      await expect(policy.canTeachSession(a, { classId: classA, teacherId: t2 })).resolves.toBe(true);
      await expect(policy.canTeachSession(a, { classId: classA, teacherId: t1 })).resolves.toBe(false);
      await expect(policy.canTeachSession(a, { classId: classB })).resolves.toBe(true);
    });

    it('assertStudentsInClass: một HS ngoài lớp là 404', async () => {
      const a = actor(t1, UserRole.Teacher);
      await expect(policy.assertStudentsInClass([s1, s2.toHexString()], classA, a)).resolves.toBeUndefined();
      await expect(policy.assertStudentsInClass([s1, s3], classA, a)).rejects.toBeInstanceOf(NotFoundException);
      await expect(policy.assertStudentsInClass([null], classA, a)).rejects.toBeInstanceOf(NotFoundException);
    });

    it('assert* trả 404, không phải 403', async () => {
      await expect(
        policy.assertCanTeachClass(actor(t1, UserRole.Teacher), classB),
      ).rejects.toBeInstanceOf(NotFoundException);
      await expect(
        policy.assertCanViewStudent(actor(s1, UserRole.Student), s2),
      ).rejects.toBeInstanceOf(NotFoundException);
      const loaded = await policy.assertCanTeachClass(actor(t1, UserRole.Teacher), classA);
      expect(String(loaded._id)).toBe(classA.toHexString());
    });
  });

  describe('chi nhánh và chủ sở hữu', () => {
    it('effectiveBranchId', () => {
      const adminA = actor(admin, UserRole.Admin);
      expect(policy.effectiveBranchId(adminA, 'ALL')).toBeUndefined();
      expect(policy.effectiveBranchId(adminA, undefined)).toBeUndefined();
      expect(policy.effectiveBranchId(adminA, branch2.toHexString())).toBe(branch2.toHexString());

      const teacher = actor(t1, UserRole.Teacher);
      expect(policy.effectiveBranchId(teacher)).toBe(branch1.toHexString());
      expect(policy.effectiveBranchId(teacher, branch1.toHexString().toUpperCase())).toBe(branch1.toHexString());
      expect(() => policy.effectiveBranchId(teacher, branch2.toHexString())).toThrow(ForbiddenException);
      expect(() => policy.effectiveBranchId(teacher, 'ALL')).toThrow(ForbiddenException);
      expect(() => policy.effectiveBranchId(teacher, [branch1.toHexString()])).toThrow(ForbiddenException);

      const noBranch = toActor({ _id: s4, role: UserRole.Student });
      expect(() => policy.effectiveBranchId(noBranch)).toThrow(ForbiddenException);
    });

    it('assertOwner', () => {
      expect(() => policy.assertOwner(actor(s1, UserRole.Student), s1.toHexString())).not.toThrow();
      expect(() => policy.assertOwner(actor(s1, UserRole.Student), s2)).toThrow(NotFoundException);
      expect(() => policy.assertOwner(actor(admin, UserRole.Admin), s2)).not.toThrow();
    });
  });

  describe('bộ lọc danh sách (khớp cả dữ liệu lưu chuỗi)', () => {
    it('classScopeFilter', async () => {
      const run = async (a: Actor) =>
        (await classes.aggregate([{ $match: await policy.classScopeFilter(a) }]))
          .map((c: { name: string }) => c.name)
          .sort();
      expect(await run(actor(admin, UserRole.Admin))).toEqual(['A', 'B']);
      expect(await run(actor(t1, UserRole.Teacher))).toEqual(['A']);
      expect(await run(actor(t2, UserRole.Teacher))).toEqual(['B']);
      expect(await run(actor(s3, UserRole.Student))).toEqual(['B']);
      expect(await run(actor(p1, UserRole.Parent, { childEmail: 's1@x.vn' }))).toEqual(['A']);
      expect(await run(actor(p1, UserRole.Parent))).toEqual([]);
    });

    it('studentScopeFilter', async () => {
      const ids = async (a: Actor) => {
        const f = await policy.studentScopeFilter(a, '_id');
        const rows = await users.aggregate([{ $match: { role: 'student', ...f } }]);
        return rows.map((r: { name: string }) => r.name).sort();
      };
      expect(await ids(actor(t1, UserRole.Teacher))).toEqual(['S1', 'S2']);
      expect(await ids(actor(t2, UserRole.Teacher))).toEqual(['S3']);
      expect(await ids(actor(s2, UserRole.Student))).toEqual(['S2']);
      expect(await ids(actor(p2, UserRole.Parent, { childrenIds: [s3.toHexString()] }))).toEqual(['S3']);
      expect(await ids(actor(admin, UserRole.Admin))).toEqual(['S1', 'S2', 'S3', 'S4']);
    });
  });

  describe('cache theo request', () => {
    it('mỗi Actor chỉ truy vấn quan hệ 1 lần, Actor mới thì truy vấn lại', async () => {
      const spy = jest.spyOn(classes, 'aggregate');
      const a = actor(t1, UserRole.Teacher);
      await Promise.all([
        policy.canViewStudent(a, s1),
        policy.canViewStudent(a, s2),
        policy.isTeacherOfStudent(a, s3),
        policy.canTeachClass(a, classA), // lớp A đã có trong cache từ lớp mình dạy
      ]);
      expect(spy).toHaveBeenCalledTimes(1);

      await policy.canViewStudent(actor(t1, UserRole.Teacher), s1);
      expect(spy).toHaveBeenCalledTimes(2);

      policy.invalidate(a);
      await policy.canViewStudent(a, s1);
      expect(spy).toHaveBeenCalledTimes(3);
      spy.mockRestore();
    });
  });
});
