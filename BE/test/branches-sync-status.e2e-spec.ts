/**
 * Script dữ liệu cũ: đồng bộ status / isActive của cơ sở (đóng thắng).
 * Chạy trên DB bộ nhớ, không đụng DB thật.
 */
import { MongoMemoryServer } from 'mongodb-memory-server';
import mongoose, { Connection } from 'mongoose';
import { Db, ObjectId } from 'mongodb';
import { runBranchesSyncStatus } from '../src/scripts/branches-sync-status';

describe('branches-sync-status (script)', () => {
  let mongo: MongoMemoryServer;
  let connection: Connection;
  let db: Db;

  const NOW = new Date('2026-12-24T05:00:00.000Z');
  const ids = {
    okOpen: new ObjectId(),
    okClosed: new ObjectId(),
    oldAppClosed: new ObjectId(), // app cũ chỉ ghi isActive=false
    statusClosedOnly: new ObjectId(), // status inactive, isActive true
    missingBoth: new ObjectId(), // dữ liệu rất cũ: thiếu cả 2 cờ
    missingIsActive: new ObjectId(),
    weird: new ObjectId(), // status lạ
  };

  const seed = async () => {
    await db.collection('branches').deleteMany({});
    await db.collection('branches').insertMany([
      { _id: ids.okOpen, name: 'A', status: 'active', isActive: true },
      { _id: ids.okClosed, name: 'B', status: 'inactive', isActive: false },
      { _id: ids.oldAppClosed, name: 'C', status: 'active', isActive: false },
      { _id: ids.statusClosedOnly, name: 'D', status: 'inactive', isActive: true },
      { _id: ids.missingBoth, name: 'E' },
      { _id: ids.missingIsActive, name: 'F', status: 'inactive' },
      { _id: ids.weird, name: 'G', status: 'xyz', isActive: true },
    ]);
  };
  const flags = async (id: ObjectId) => {
    const b = await db.collection('branches').findOne({ _id: id });
    return { status: b?.status, isActive: b?.isActive };
  };

  beforeAll(async () => {
    mongo = await MongoMemoryServer.create();
    connection = await mongoose.createConnection(mongo.getUri()).asPromise();
    db = connection.db as unknown as Db;
  });

  afterAll(async () => {
    await connection?.close();
    await mongo?.stop();
  });

  it('chạy thử: liệt kê đúng, không ghi gì', async () => {
    await seed();
    const report = await runBranchesSyncStatus(db, { apply: false, now: NOW });
    expect(report.mode).toBe('dry-run');
    expect(report.summary).toEqual({
      branches: 7,
      consistent: 2,
      toFix: 4,
      unknownStatus: 1,
      fixed: 0,
    });
    const after = Object.fromEntries(report.toFix.map((r) => [r.branchId, r.after]));
    expect(after[ids.oldAppClosed.toHexString()]).toEqual({ status: 'inactive', isActive: false });
    expect(after[ids.statusClosedOnly.toHexString()]).toEqual({ status: 'inactive', isActive: false });
    expect(after[ids.missingBoth.toHexString()]).toEqual({ status: 'active', isActive: true });
    expect(after[ids.missingIsActive.toHexString()]).toEqual({ status: 'inactive', isActive: false });
    expect(report.unknownStatus.map((r) => r.branchId)).toEqual([ids.weird.toHexString()]);
    // Không ghi
    expect(await flags(ids.oldAppClosed)).toEqual({ status: 'active', isActive: false });
  });

  it('ghi thật: sửa theo luật đóng thắng, không đụng status lạ, chạy lại không còn gì để sửa', async () => {
    await seed();
    const report = await runBranchesSyncStatus(db, { apply: true, now: NOW });
    expect(report.summary.fixed).toBe(4);
    expect(await flags(ids.oldAppClosed)).toEqual({ status: 'inactive', isActive: false });
    expect(await flags(ids.statusClosedOnly)).toEqual({ status: 'inactive', isActive: false });
    expect(await flags(ids.missingBoth)).toEqual({ status: 'active', isActive: true });
    expect(await flags(ids.missingIsActive)).toEqual({ status: 'inactive', isActive: false });
    expect(await flags(ids.weird)).toEqual({ status: 'xyz', isActive: true });
    expect(await flags(ids.okOpen)).toEqual({ status: 'active', isActive: true });

    const again = await runBranchesSyncStatus(db, { apply: true, now: NOW });
    expect(again.summary).toMatchObject({ consistent: 6, toFix: 0, unknownStatus: 1, fixed: 0 });
  });

  it('cờ bị đổi giữa lúc đọc và ghi: không đè (lọc theo giá trị cũ)', async () => {
    await seed();
    const dry = await runBranchesSyncStatus(db, { apply: false, now: NOW });
    expect(dry.summary.toFix).toBe(4);
    // Mô phỏng admin vừa mở lại cơ sở C bằng app mới sau khi script đã đọc.
    const realCollection = db.collection.bind(db);
    let first = true;
    const spy = jest.spyOn(db, 'collection').mockImplementation(((name: string) => {
      const col = realCollection(name);
      if (name === 'branches' && first) {
        first = false;
        const realToArrayFind = col.find.bind(col);
        col.find = ((...args: Parameters<typeof col.find>) => {
          const cursor = realToArrayFind(...args);
          const realToArray = cursor.toArray.bind(cursor);
          cursor.toArray = async () => {
            const rows = await realToArray();
            await realCollection('branches').updateOne(
              { _id: ids.oldAppClosed },
              { $set: { status: 'active', isActive: true } },
            );
            return rows;
          };
          return cursor;
        }) as typeof col.find;
      }
      return col;
    }) as typeof db.collection);
    try {
      const report = await runBranchesSyncStatus(db, { apply: true, now: NOW });
      expect(report.summary.fixed).toBe(3);
    } finally {
      spy.mockRestore();
    }
    expect(await flags(ids.oldAppClosed)).toEqual({ status: 'active', isActive: true });
  });
});
