/**
 * BE-08a: script gộp dữ liệu trùng (dry-run / apply) + script tạo index.
 */
process.env.TZ = 'UTC';

import { MongoMemoryServer } from 'mongodb-memory-server';
import mongoose, { Connection } from 'mongoose';
import { Db, ObjectId } from 'mongodb';
import {
  classifyAttendance,
  renderMarkdown,
  runAttendanceDedupe,
} from '../src/scripts/attendance-dedupe';
import { syncIndexes } from '../src/scripts/sync-indexes';

describe('attendance-dedupe + db:indexes (e2e)', () => {
  let mongo: MongoMemoryServer;
  let connection: Connection;
  let db: Db;

  const classId = new ObjectId();
  const teacherId = new ObjectId();
  const [stA, stB, stC] = [new ObjectId(), new ObjectId(), new ObjectId()];
  const keeperId = new ObjectId();
  const loserId = new ObjectId();
  const legacyNoonId = new ObjectId();
  const makeupId = new ObjectId();

  // 18:00 VN ngày 22/12/2026 = 11:00Z
  const start = new Date('2026-12-22T11:00:00.000Z');
  const end = new Date('2026-12-22T12:30:00.000Z');
  const t = (iso: string) => new Date(iso);

  beforeAll(async () => {
    mongo = await MongoMemoryServer.create();
    connection = await mongoose
      .createConnection(mongo.getUri('dedupe'), { autoIndex: false })
      .asPromise();
    db = connection.db as unknown as Db;

    await db
      .collection('classentities')
      .insertOne({ _id: classId, name: 'Toán 9A' });

    await db.collection('sessions').insertMany([
      // Bản giữ lại: nhiều điểm danh hơn
      {
        _id: keeperId,
        classId,
        teacherId,
        startTime: start,
        endTime: end,
        status: 'approved',
        type: 'regular',
        createdAt: t('2026-12-01T00:00:00Z'),
      },
      // Bản trùng (classId lưu dạng CHUỖI do schema cũ là Mixed)
      {
        _id: loserId,
        classId: classId.toHexString(),
        startTime: start,
        endTime: end,
        status: 'pending',
        createdAt: t('2026-12-02T00:00:00Z'),
      },
      // Buổi 12:00 do luồng điểm danh TKB cũ tự tạo cùng ngày: chỉ liệt kê
      {
        _id: legacyNoonId,
        classId,
        startTime: t('2026-12-22T05:00:00.000Z'),
        endTime: t('2026-12-22T06:30:00.000Z'),
        status: 'approved',
        note: 'Buổi học theo thời khóa biểu',
      },
      // Buổi bù trỏ vào bản trùng (dạng chuỗi)
      {
        _id: makeupId,
        classId,
        startTime: t('2026-12-26T02:00:00.000Z'),
        endTime: t('2026-12-26T03:30:00.000Z'),
        status: 'pending',
        type: 'makeup',
        originalSessionId: loserId.toHexString(),
      },
    ]);

    await db.collection('attendances').insertMany([
      // HS A: giáo viên điểm danh có mặt ở buổi giữ lại...
      {
        sessionId: keeperId,
        studentId: stA,
        status: 'present',
        markedBy: teacherId,
        createdAt: t('2026-12-22T11:05:00Z'),
        updatedAt: t('2026-12-22T11:05:00Z'),
      },
      // ...nhưng cron cũ tự đánh vắng ở buổi trùng, MUỘN hơn. Không được thắng.
      {
        sessionId: loserId,
        studentId: stA,
        status: 'absent',
        note: 'Hệ thống tự động đánh vắng do giáo viên không điểm danh.',
        createdAt: t('2026-12-22T12:45:00Z'),
        updatedAt: t('2026-12-22T12:45:00Z'),
      },
      // HS B chỉ có ở buổi trùng: chuyển sang buổi giữ lại
      {
        sessionId: loserId,
        studentId: stB.toHexString(),
        status: 'late',
        markedBy: teacherId,
        createdAt: t('2026-12-22T11:10:00Z'),
        updatedAt: t('2026-12-22T11:10:00Z'),
      },
      // HS C có 2 bản ở cùng 1 buổi (chưa có unique index): lấy bản sửa gần nhất
      {
        sessionId: keeperId,
        studentId: stC,
        status: 'absent',
        markedBy: teacherId,
        createdAt: t('2026-12-22T11:00:00Z'),
        updatedAt: t('2026-12-22T11:00:00Z'),
      },
      {
        sessionId: keeperId,
        studentId: stC,
        status: 'present',
        markedBy: teacherId,
        createdAt: t('2026-12-22T11:01:00Z'),
        updatedAt: t('2026-12-22T11:20:00Z'),
      },
    ]);
  }, 120000);

  afterAll(async () => {
    if (connection) await connection.close();
    if (mongo) await mongo.stop();
  });

  it('phân loại bản ghi cũ: auto chỉ khi không markedBy + ghi chú mẫu + chưa sửa', () => {
    const base = {
      _id: new ObjectId(),
      status: 'absent',
      note: 'Hệ thống tự động đánh vắng do giáo viên không điểm danh.',
    };
    expect(
      classifyAttendance({
        ...base,
        createdAt: t('2026-01-01T00:00:00Z'),
        updatedAt: t('2026-01-01T00:00:00Z'),
      }).kind,
    ).toBe('auto');
    expect(
      classifyAttendance({
        ...base,
        createdAt: t('2026-01-01T00:00:00Z'),
        updatedAt: t('2026-01-01T01:00:00Z'),
      }).kind,
    ).toBe('manual');
    expect(classifyAttendance({ ...base, markedBy: new ObjectId() }).kind).toBe(
      'manual',
    );
    expect(
      classifyAttendance({ ...base, source: 'auto', markedBy: new ObjectId() })
        .kind,
    ).toBe('auto');
  });

  it('db:indexes khi còn trùng: báo trùng và KHÔNG tạo index', async () => {
    // Bổ sung khoá cho buổi học để kiểm tra trùng chạy được trên dữ liệu thật.
    await db.collection('sessions').updateMany(
      { _id: { $in: [keeperId, loserId] } },
      {
        $set: {
          isActive: true,
          type: 'regular',
          dateKey: '2026-12-22',
          slotKey: '18:00',
          classId,
        },
      },
    );
    const results = await syncIndexes(connection, { checkOnly: false });
    const att = results.find((r) => r.modelName === 'Attendance')!;
    const ses = results.find((r) => r.modelName === 'Session')!;
    expect(att.duplicates.length).toBeGreaterThan(0);
    expect(att.created).toBe(false);
    expect(ses.duplicates.length).toBeGreaterThan(0);
    const names = (await db.collection('attendances').indexes()).map(
      (i) => i.name,
    );
    expect(names).not.toContain('uniq_session_student');
  });

  it('dry-run: báo cáo đúng và không ghi gì', async () => {
    const beforeSessions = await db.collection('sessions').find().toArray();
    const beforeAtt = await db.collection('attendances').find().toArray();

    const report = await runAttendanceDedupe(db, { apply: false });

    expect(report.mode).toBe('dry-run');
    expect(report.summary.duplicateSessionGroups).toBe(1);
    expect(report.summary.sessionsToCancel).toBe(1);
    expect(report.duplicateSessionGroups[0].keeper.sessionId).toBe(
      keeperId.toHexString(),
    );
    expect(report.duplicateSessionGroups[0].className).toBe('Toán 9A');
    expect(report.summary.attendanceMovedToKeeper).toBe(1); // HS B
    expect(report.summary.duplicateAttendanceGroups).toBe(2); // HS A, HS C
    expect(report.summary.attendanceToDelete).toBe(2);
    expect(report.summary.makeupLinksToRepoint).toBe(1);
    expect(report.summary.sameDayMultiSlotClasses).toBe(1);
    expect(
      report.sameDayMultiSlot[0].sessions.find((s) => s.slotKey === '12:00')
        ?.suspectedLegacyTimetable,
    ).toBe(true);
    expect(report.summary.remainingIndexViolations).toBe(0);
    expect(report.summary.refFieldsToConvert['attendances.studentId']).toBe(1);
    expect(
      report.summary.refFieldsToConvert['sessions.originalSessionId'],
    ).toBe(1);

    const groupA = report.duplicateAttendanceGroups.find(
      (g) => g.studentId === stA.toHexString(),
    )!;
    expect(groupA.winner.status).toBe('present');
    expect(groupA.winner.kind).toBe('manual');
    expect(groupA.deleted[0].kind).toBe('auto');

    const groupC = report.duplicateAttendanceGroups.find(
      (g) => g.studentId === stC.toHexString(),
    )!;
    expect(groupC.winner.status).toBe('present');

    expect(renderMarkdown(report)).toContain('CHẠY THỬ');

    // Không ghi gì
    expect(await db.collection('sessions').find().toArray()).toEqual(
      beforeSessions,
    );
    expect(await db.collection('attendances').find().toArray()).toEqual(
      beforeAtt,
    );
  });

  it('apply --normalize-only: chỉ đổi kiểu chuỗi -> ObjectId + khoá, không gộp/xoá gì', async () => {
    const attBefore = await db.collection('attendances').countDocuments();
    const report = await runAttendanceDedupe(db, {
      apply: true,
      scope: 'normalize',
    });
    expect(report.mode).toBe('apply-normalize');

    const b = await db.collection('attendances').findOne({ studentId: stB });
    expect(b?.studentId).toBeInstanceOf(ObjectId);
    const makeup = await db.collection('sessions').findOne({ _id: makeupId });
    expect(makeup?.originalSessionId).toEqual(loserId); // chưa trỏ lại

    const loser = await db.collection('sessions').findOne({ _id: loserId });
    expect(loser?.status).toBe('pending'); // chưa huỷ
    expect(await db.collection('attendances').countDocuments()).toBe(attBefore);

    const after = await runAttendanceDedupe(db, { apply: false });
    expect(Object.keys(after.summary.refFieldsToConvert)).toHaveLength(0);
    expect(after.summary.sessionsMissingKeys).toBe(0);
    expect(after.summary.duplicateSessionGroups).toBe(1); // vẫn chờ duyệt
  });

  it('apply: gộp đúng, chạy lại lần 2 không còn gì để làm, rồi tạo được index', async () => {
    await runAttendanceDedupe(db, { apply: true });

    const loser = await db.collection('sessions').findOne({ _id: loserId });
    expect(loser?.status).toBe('cancelled');
    expect(loser?.isActive).toBe(false);
    expect(loser?.mergedIntoSessionId).toEqual(keeperId);

    const makeup = await db.collection('sessions').findOne({ _id: makeupId });
    expect(makeup?.originalSessionId).toEqual(keeperId);

    const att = await db.collection('attendances').find().toArray();
    expect(att).toHaveLength(3);
    const byStudent = new Map(att.map((a) => [String(a.studentId), a]));
    expect(byStudent.get(stA.toHexString())?.status).toBe('present');
    expect(byStudent.get(stB.toHexString())?.sessionId).toEqual(keeperId);
    expect(byStudent.get(stB.toHexString())?.studentId).toBeInstanceOf(
      ObjectId,
    );
    expect(byStudent.get(stC.toHexString())?.status).toBe('present');

    const keeper = await db.collection('sessions').findOne({ _id: keeperId });
    expect(keeper?.dateKey).toBe('2026-12-22');
    expect(keeper?.slotKey).toBe('18:00');

    const again = await runAttendanceDedupe(db, { apply: false });
    expect(again.summary.duplicateSessionGroups).toBe(0);
    expect(again.summary.duplicateAttendanceGroups).toBe(0);
    expect(again.summary.sessionsMissingKeys).toBe(0);
    expect(Object.keys(again.summary.refFieldsToConvert)).toHaveLength(0);

    const results = await syncIndexes(connection, { checkOnly: false });
    for (const r of results) {
      expect(r.duplicates).toEqual([]);
      expect(r.error).toBeUndefined();
    }
    const attIdx = (await db.collection('attendances').indexes()).map(
      (i) => i.name,
    );
    expect(attIdx).toContain('uniq_session_student');
    const sesIdx = (await db.collection('sessions').indexes()).map(
      (i) => i.name,
    );
    expect(sesIdx).toContain('uniq_active_regular_session_slot');
    const payIdx = await db.collection('payments').indexes();
    expect(
      payIdx.some((i) => i.key.requestIds === 1 && i.key.status === 1),
    ).toBe(true);

    // Index thật sự chặn trùng
    await expect(
      db
        .collection('attendances')
        .insertOne({ sessionId: keeperId, studentId: stA, status: 'absent' }),
    ).rejects.toMatchObject({ code: 11000 });
  });
});
