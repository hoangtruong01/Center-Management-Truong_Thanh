/**
 * Script dữ liệu cũ: chuyển buổi "pending" do admin tạo sang "approved".
 * Chạy trên DB bộ nhớ, không đụng DB thật.
 */
import { MongoMemoryServer } from 'mongodb-memory-server';
import mongoose, { Connection } from 'mongoose';
import { Db, ObjectId } from 'mongodb';
import { runApproveAdminSessions } from '../src/scripts/approve-admin-sessions';

describe('approve-admin-sessions (script)', () => {
  let mongo: MongoMemoryServer;
  let connection: Connection;
  let db: Db;

  const NOW = new Date('2026-12-23T00:00:00.000Z');
  const future = new Date('2027-01-10T11:00:00.000Z');
  const past = new Date('2026-12-01T11:00:00.000Z');
  const created = new Date('2026-11-20T00:00:00.000Z');
  const edited = new Date('2026-11-25T00:00:00.000Z');

  const admin = new ObjectId();
  const teacher = new ObjectId();
  const ids = {
    adminFuture: new ObjectId(),
    adminFutureLegacyString: new ObjectId(),
    adminPast: new ObjectId(),
    adminEdited: new ObjectId(),
    adminManualConflict: new ObjectId(),
    adminReturnedToPending: new ObjectId(),
    teacherFuture: new ObjectId(),
    adminApproved: new ObjectId(),
  };

  const base = (id: ObjectId, extra: Record<string, unknown>) => ({
    _id: id,
    classId: new ObjectId(),
    startTime: future,
    endTime: new Date(future.getTime() + 3600_000),
    type: 'regular',
    status: 'pending',
    createdBy: admin,
    createdAt: created,
    updatedAt: created,
    ...extra,
  });

  const statusOf = async (id: ObjectId) =>
    (await db.collection('sessions').findOne({ _id: id }))?.status;

  beforeAll(async () => {
    mongo = await MongoMemoryServer.create();
    connection = await mongoose
      .createConnection(mongo.getUri('approve'), { autoIndex: false })
      .asPromise();
    db = connection.db as unknown as Db;

    await db.collection('users').insertMany([
      { _id: admin, role: 'admin', name: 'admin' },
      { _id: teacher, role: 'teacher', name: 'gv' },
    ]);
    await db.collection('sessions').insertMany([
      base(ids.adminFuture, {}),
      base(ids.adminFutureLegacyString, { createdBy: admin.toHexString() }),
      base(ids.adminPast, { startTime: past }),
      base(ids.adminEdited, { updatedAt: edited }),
      base(ids.adminManualConflict, {
        type: 'makeup',
        conflictResolutionRequired: true,
        conflictResolutionStatus: 'pending',
      }),
      base(ids.adminReturnedToPending, { approvedBy: null, updatedAt: edited }),
      base(ids.teacherFuture, { createdBy: teacher }),
      base(ids.adminApproved, { status: 'approved', approvedBy: admin }),
    ]);
  });

  afterAll(async () => {
    await connection?.close();
    await mongo?.stop();
  });

  it('chạy thử: liệt kê đúng, không ghi gì', async () => {
    const report = await runApproveAdminSessions(db, { apply: false, now: NOW });
    expect(report.mode).toBe('dry-run');
    expect(report.toApprove.map((r) => r.sessionId).sort()).toEqual(
      [ids.adminFuture, ids.adminFutureLegacyString].map((i) => i.toHexString()).sort(),
    );
    expect(report.skippedPast.map((r) => r.sessionId)).toEqual([ids.adminPast.toHexString()]);
    expect(report.skippedEdited.map((r) => r.sessionId)).toEqual([
      ids.adminEdited.toHexString(),
    ]);
    expect(report.summary.skippedManualConflict).toBe(1);
    expect(report.summary.skippedReturnedToPending).toBe(1);
    expect(report.summary.approved).toBe(0);
    expect(await statusOf(ids.adminFuture)).toBe('pending');
  });

  it('--apply: chỉ duyệt buổi được chọn, ghi approvedBy = người tạo, approvedAt', async () => {
    const report = await runApproveAdminSessions(db, { apply: true, now: NOW });
    expect(report.summary.approved).toBe(2);

    const doc = await db.collection('sessions').findOne({ _id: ids.adminFutureLegacyString });
    expect(doc?.status).toBe('approved');
    expect(doc?.approvedBy).toEqual(admin);
    expect(doc?.approvedAt).toEqual(NOW);

    expect(await statusOf(ids.adminFuture)).toBe('approved');
    for (const id of [
      ids.adminPast,
      ids.adminEdited,
      ids.adminManualConflict,
      ids.adminReturnedToPending,
      ids.teacherFuture,
    ]) {
      expect(await statusOf(id)).toBe('pending');
    }
  });

  it('--include-past --include-edited: gộp thêm buổi đã qua và buổi đã sửa', async () => {
    const report = await runApproveAdminSessions(db, {
      apply: true,
      includePast: true,
      includeEdited: true,
      now: NOW,
    });
    expect(report.summary.approved).toBe(2);
    expect(await statusOf(ids.adminPast)).toBe('approved');
    expect(await statusOf(ids.adminEdited)).toBe('approved');
    expect(await statusOf(ids.adminManualConflict)).toBe('pending');
    expect(await statusOf(ids.teacherFuture)).toBe('pending');
  });
});
