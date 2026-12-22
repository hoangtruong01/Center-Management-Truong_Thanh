/**
 * BE-15: chuẩn hoá ObjectId cho mọi collection + registry đủ model.
 */
import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { getConnectionToken } from '@nestjs/mongoose';
import { MongoMemoryServer } from 'mongodb-memory-server';
import mongoose, { Connection, Types } from 'mongoose';
import { AppModule } from '../src/app.module';
import { MODEL_REGISTRY } from '../src/scripts/model-registry';
import { normalizeRefs } from '../src/scripts/normalize-refs';

describe('normalize-refs (BE-15) (e2e)', () => {
  let mongo: MongoMemoryServer;
  let connection: Connection;

  const teacher = new Types.ObjectId();
  const [s1, s2] = [new Types.ObjectId(), new Types.ObjectId()];
  const classId = new Types.ObjectId();
  const gradeId = new Types.ObjectId();

  beforeAll(async () => {
    mongo = await MongoMemoryServer.create();
    connection = await mongoose
      .createConnection(mongo.getUri('normalize'), { autoIndex: false })
      .asPromise();
    const db = connection.db!;

    // Dữ liệu lẫn 2 kiểu như production (schema cũ là Mixed).
    await db.collection('classentities').insertOne({
      _id: classId,
      name: 'Lý 10',
      teacherId: teacher.toHexString(), // chuỗi
      studentIds: [s1, s2.toHexString()], // mảng lẫn kiểu
    });
    await db.collection('grades').insertMany([
      {
        _id: gradeId,
        studentId: s1.toHexString(),
        classId: classId.toHexString(),
        score: 8,
      },
      { studentId: s2, classId, score: 9 }, // đã đúng kiểu
      { studentId: s2, classId: 'ALL', score: 5 }, // chuỗi không hợp lệ: chỉ báo, không sửa
    ]);
    const branch = new Types.ObjectId();
    await db.collection('payments').insertMany([
      { amount: 1, branchId: branch.toHexString() }, // do backfill-payments.js ghi
      { amount: 2, branchId: branch },
      { amount: 3, branchId: branch },
    ]);
    await db.collection('users').insertOne({
      name: 'PH',
      branchId: 'abc', // User.branchId cố ý giữ String: không được đổi
      childrenIds: [s1.toHexString()], // [String]: không được đổi
    });
  }, 120000);

  afterAll(async () => {
    if (connection) await connection.close();
    if (mongo) await mongo.stop();
  });

  it('chạy thử: đếm đúng theo từng field và không ghi gì', async () => {
    const before = await connection.db!.collection('grades').find().toArray();
    const report = await normalizeRefs(connection, { apply: false });

    expect(report.mode).toBe('dry-run');
    const cls = report.models.find((m) => m.model === 'ClassEntity')!;
    expect(cls.documents).toBe(1);
    expect(cls.byPath.teacherId).toEqual({
      objectId: 0,
      convertible: 1,
      invalid: 0,
    });
    expect(cls.byPath.studentIds).toEqual({
      objectId: 1,
      convertible: 1,
      invalid: 0,
    });

    const grade = report.models.find((m) => m.model === 'Grade')!;
    expect(grade.documents).toBe(1);
    expect(grade.invalidDocuments).toBe(1);
    expect(grade.byPath.studentId).toEqual({
      objectId: 2,
      convertible: 1,
      invalid: 0,
    });
    expect(grade.byPath.classId).toEqual({
      objectId: 1,
      convertible: 1,
      invalid: 1,
    });

    // Số liệu phiên điều phối cần: payments.branchId dạng chuỗi vs ObjectId.
    const pay = report.models.find((m) => m.model === 'Payment')!;
    expect(pay.byPath.branchId).toEqual({
      objectId: 2,
      convertible: 1,
      invalid: 0,
    });

    // User.branchId là String (giữ nguyên theo quyết định), không nằm trong field ObjectId.
    const user = report.models.find((m) => m.model === 'User');
    expect(user?.byPath.branchId).toBeUndefined();
    expect(report.totalDocuments).toBe(3);
    expect(report.totalInvalidDocuments).toBe(1);

    expect(await connection.db!.collection('grades').find().toArray()).toEqual(
      before,
    );
  });

  it('ghi thật: đổi kiểu, query bằng chuỗi qua model thấy đủ bản ghi, chạy lại không còn gì', async () => {
    await normalizeRefs(connection, { apply: true });

    const raw = await connection
      .db!.collection('classentities')
      .findOne({ _id: classId });
    expect(raw?.teacherId).toBeInstanceOf(Types.ObjectId);
    expect(
      raw?.studentIds.every((x: unknown) => x instanceof Types.ObjectId),
    ).toBe(true);

    const Grade = connection.model(
      'Grade',
      MODEL_REGISTRY.find((m) => m.name === 'Grade')!.schema,
    );
    // Trước BE-15: query bằng chuỗi chỉ thấy 1/2 bản ghi.
    expect(await Grade.countDocuments({ classId: classId.toHexString() })).toBe(
      2,
    );

    const user = await connection
      .db!.collection('users')
      .findOne({ name: 'PH' });
    expect(user?.branchId).toBe('abc');
    expect(user?.childrenIds).toEqual([s1.toHexString()]);

    const again = await normalizeRefs(connection, { apply: false });
    expect(again.totalDocuments).toBe(0);
    // Chuỗi không hợp lệ vẫn còn, chờ người xử lý.
    expect(again.totalInvalidDocuments).toBe(1);
    const raw2 = await connection
      .db!.collection('grades')
      .findOne({ classId: 'ALL' });
    expect(raw2).not.toBeNull();
  });

  it('registry có đủ mọi model mà app đăng ký', async () => {
    const appMongo = await MongoMemoryServer.create();
    process.env.MONGODB_URI = appMongo.getUri();
    process.env.JWT_SECRET = 'test-secret';
    process.env.REFRESH_JWT_SECRET = 'test-refresh';
    let app: INestApplication | undefined;
    try {
      const moduleRef = await Test.createTestingModule({
        imports: [AppModule],
      }).compile();
      app = moduleRef.createNestApplication();
      await app.init();
      const appConnection = app.get<Connection>(getConnectionToken());
      const registered = MODEL_REGISTRY.map((m) => m.name);
      const missing = appConnection
        .modelNames()
        .filter((n) => !registered.includes(n));
      expect(missing).toEqual([]);
    } finally {
      if (app) await app.close();
      await appMongo.stop();
    }
  }, 120000);
});
