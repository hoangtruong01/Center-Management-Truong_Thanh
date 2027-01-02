/**
 * ATT-03: cron điểm danh xử lý theo lô, kết quả cảnh báo giữ nguyên.
 * Đo thời gian (không chạy trong CI): ATT_SCAN_BENCH=1 npx jest --config ./test/jest-e2e.json scan-batch
 */
import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { getModelToken } from '@nestjs/mongoose';
import { writeFileSync } from 'fs';
import { MongoMemoryServer } from 'mongodb-memory-server';
import { Model, Types } from 'mongoose';
import { AppModule } from '../src/app.module';
import { AttendanceService } from '../src/attendance/attendance.service';
import { formatVnDate, vnTimeKey } from '../src/utils/vn-time';

const MIN = 60_000;
const DAY = 24 * 60 * MIN;
const oid = () => new Types.ObjectId();

describe('ATT-03: quét điểm danh theo lô (e2e)', () => {
  let app: INestApplication;
  let mongo: MongoMemoryServer;
  let scan: AttendanceService;
  let n = 0;
  const m = (name: string): Model<any> => app.get(getModelToken(name));
  const user = async (
    name: string,
    role: string,
    extra: object = {},
  ): Promise<Types.ObjectId> =>
    (
      await m('User').create({
        name,
        email: `${name}@scan.test`,
        role,
        status: 'active',
        passwordHash: 'x',
        ...extra,
      })
    )._id;
  const enroll = (ids: Types.ObjectId[], daysAgo = 300) =>
    ids.map((studentId) => ({
      studentId,
      enrolledAt: new Date(Date.now() - daysAgo * DAY),
      enrolledAtSource: 'exact',
    }));
  const session = (
    classId: Types.ObjectId,
    startMs: number,
    extra: object = {},
  ) => ({
    _id: oid(),
    classId,
    startTime: new Date(startMs),
    endTime: new Date(startMs + 60 * MIN),
    status: 'approved',
    type: 'makeup',
    isActive: true,
    slotKey: String(++n),
    ...extra,
  });

  beforeAll(async () => {
    mongo = await MongoMemoryServer.create();
    process.env.MONGODB_URI = mongo.getUri();
    process.env.JWT_SECRET = 'test-secret';
    process.env.REFRESH_JWT_SECRET = 'test-refresh';
    process.env.DISABLE_CRON = 'true';
    const mod = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();
    app = mod.createNestApplication();
    await app.init();
    for (const name of [
      'User',
      'Session',
      'Attendance',
      'Notification',
      'ClassEntity',
    ])
      await m(name).init();
    scan = app.get(AttendanceService);
  }, 60_000);
  beforeEach(async () => {
    for (const name of [
      'User',
      'Session',
      'Attendance',
      'Notification',
      'ClassEntity',
    ])
      await m(name).deleteMany({});
  });
  afterAll(async () => {
    delete process.env.DISABLE_CRON;
    if (app) await app.close();
    if (mongo) await mongo.stop();
  });

  it('đúng người nhận, đúng nội dung, đúng ngưỡng gọi phụ huynh; quét lại không gửi thêm', async () => {
    const now = Date.now();
    const admins = [await user('ad1', 'admin'), await user('ad2', 'admin')];
    await user('ad3', 'admin', { archivedAt: new Date() });
    const a = await user('a', 'student', {
      studentCode: 'HS1',
      parentPhone: '0901',
    });
    const b = await user('b', 'student', { studentCode: 'HS2' });
    const c = await user('c', 'student', { studentCode: 'HS3' });
    const d = await user('d', 'student', { studentCode: 'HS4' });
    const ghost = oid();
    // ph1: 2 con; ph2: childEmail cũ khác hoa thường, thừa khoảng trắng; ph3 đã lưu trữ.
    const ph1 = await user('ph1', 'parent', {
      childrenIds: [String(a), String(b)],
    });
    const ph2 = await user('ph2', 'parent');
    await m('User').collection.updateOne(
      { _id: ph2 },
      { $set: { childEmail: ' A@Scan.Test ' } },
    );
    await user('ph3', 'parent', {
      childrenIds: [String(a)],
      archivedAt: new Date(),
    });

    const [l1, l2] = await m('ClassEntity').create([
      {
        name: 'L1',
        studentIds: [a, b, c, ghost],
        enrollments: enroll([a, b, c, ghost]),
      },
      { name: 'L2', studentIds: [a, d], enrollments: enroll([a, d]) },
    ]);
    const s1 = session(l1._id, now - 120 * MIN);
    const s2 = session(l2._id, now - 110 * MIN);
    // Lịch sử L1: h1, h2 đã điểm danh; h3 chưa ai điểm danh (vắng tạm); h4 đã huỷ.
    const h = [100, 80, 60, 50].map((x, i) =>
      session(
        l1._id,
        now - x * DAY,
        i === 3 ? { status: 'cancelled', isActive: false } : {},
      ),
    );
    const pending = session(l1._id, now - 115 * MIN, { status: 'pending' });
    await m('Session').collection.insertMany([s1, s2, ...h, pending] as never);
    const rec = (
      s: { _id: Types.ObjectId },
      studentId: Types.ObjectId,
      status: string,
    ) => ({
      sessionId: s._id,
      studentId,
      status,
      source: 'manual',
    });
    await m('Attendance').insertMany([
      rec(h[0], a, 'present'),
      rec(h[1], a, 'present'),
      rec(h[3], a, 'absent'),
      rec(h[0], b, 'present'),
      rec(h[1], b, 'present'),
      rec(h[2], b, 'present'),
      rec(h[3], b, 'absent'),
      ...Array.from({ length: 9 }, () => rec({ _id: oid() }, c, 'present')),
      rec(h[0], c, 'excused'),
      rec(h[1], c, 'late'),
      rec(s1, c, 'present'),
    ]);

    await scan.runAttendanceScan(new Date(now));
    const rows = async () =>
      (
        await m('Notification')
          .find()
          .sort({ dedupeKey: 1, userId: 1 })
          .lean<any[]>()
      ).map((x) => ({
        to: String(x.userId),
        title: x.title,
        body: x.body,
        type: x.type,
        studentId: x.studentId && String(x.studentId),
        key: x.dedupeKey,
        read: x.read,
      }));
    const list = await rows();
    if (process.env.ATT_SCAN_DUMP) {
      const names = new Map(
        [
          ...(await m('User').find().lean<any[]>()),
          { _id: s1._id, name: 's1' },
          { _id: s2._id, name: 's2' },
        ].map((u) => [String(u._id), u.name as string]),
      );
      const text = list.map((r) =>
        JSON.stringify(r)
          .replace(/[0-9a-f]{24}/g, (id) => names.get(id) ?? '?')
          .replace(/\d\d:\d\d ngày [\d/]+/g, 'T'),
      );
      writeFileSync(process.env.ATT_SCAN_DUMP, text.sort().join('\n'));
    }

    const alert = (s: typeof s1, id: Types.ObjectId) =>
      `attendance:absent:${String(s._id)}:${String(id)}`;
    const receivers = (key: string) =>
      list
        .filter((r) => r.key === key)
        .map((r) => r.to)
        .sort();
    const sorted = (...ids: Types.ObjectId[]) => ids.map(String).sort();
    expect(receivers(alert(s1, a))).toEqual(sorted(a, ph1, ph2));
    expect(receivers(alert(s2, a))).toEqual(sorted(a, ph1, ph2));
    expect(receivers(alert(s1, b))).toEqual(sorted(ph1, b));
    expect(receivers(alert(s2, d))).toEqual(sorted(d));
    expect(receivers(alert(s1, c))).toEqual([]);
    expect(receivers(alert(s1, ghost))).toEqual([]);
    const when = `${vnTimeKey(s1.startTime)} ngày ${formatVnDate(s1.startTime)}`;
    expect(
      list.find((r) => r.key === alert(s1, a) && r.to === String(ph1)),
    ).toMatchObject({
      title: '⚠️ Cảnh báo vắng học',
      body: `Học sinh a vắng mặt trong buổi học lớp L1 lúc ${when}.`,
      type: 'warning',
      studentId: String(a),
      read: false,
    });

    // a: 2 có mặt, vắng s1 + s2 + h3 chưa điểm danh, bỏ h4 đã huỷ => 3/5 = 60%.
    const chronic = list.filter((r) => r.type === 'urgent');
    expect(new Set(chronic.map((r) => r.body))).toEqual(
      new Set([
        'Học sinh a (HS1) lớp L1 đã nghỉ 3/5 buổi (60.0%). Vui lòng gọi điện cho PH: 0901.',
        'Học sinh a (HS1) lớp L2 đã nghỉ 3/5 buổi (60.0%). Vui lòng gọi điện cho PH: 0901.',
      ]),
    );
    expect(chronic.map((r) => r.to).sort()).toEqual(
      sorted(...admins, ...admins),
    );

    await scan.runAttendanceScan(new Date(now));
    expect(await rows()).toEqual(list);
  });

  const bench = process.env.ATT_SCAN_BENCH ? it : it.skip;
  bench(
    'đo: 200 buổi × 30 HS',
    async () => {
      const history = Number(process.env.ATT_SCAN_HISTORY ?? 0);
      const now = Date.now();
      await user('ad1', 'admin');
      const students = Array.from({ length: 6000 }, (_, i) => ({
        _id: oid(),
        name: `HS ${i}`,
        email: `hs${i}@scan.test`,
        role: 'student',
        status: 'active',
        studentCode: `HS${i}`,
        createdAt: new Date(now - 300 * DAY),
      }));
      const parents = students.map((s, i) => ({
        _id: oid(),
        name: `PH ${i}`,
        email: `ph${i}@scan.test`,
        role: 'parent',
        status: 'active',
        childrenIds: i % 2 ? [String(s._id)] : [],
        ...(i % 2 ? {} : { childEmail: s.email }),
      }));
      await m('User').collection.insertMany([...students, ...parents] as never);
      const classes = Array.from({ length: 200 }, (_, i) => {
        const ids = students.slice(i * 30, i * 30 + 30).map((s) => s._id);
        return {
          _id: oid(),
          name: `Lớp ${i}`,
          status: 'active',
          studentIds: ids,
          enrollments: enroll(ids),
        };
      });
      await m('ClassEntity').collection.insertMany(classes as never);
      const past = classes.flatMap((c) =>
        Array.from({ length: history }, (_, k) =>
          session(c._id, now - (k + 2) * 2 * DAY),
        ),
      );
      await m('Session').collection.insertMany([
        ...classes.map((c) => session(c._id, now - 120 * MIN)),
        ...past,
      ] as never);
      const byClass = new Map(
        classes.map((c) => [String(c._id), c.studentIds]),
      );
      const marks = past.flatMap((s, k) =>
        byClass.get(String(s.classId))!.map((studentId, i) => ({
          sessionId: s._id,
          studentId,
          status: (i + k) % 4 ? 'present' : 'absent',
          source: 'manual',
          createdAt: s.endTime,
        })),
      );
      if (marks.length)
        await m('Attendance').collection.insertMany(marks as never);
      const t0 = Date.now();
      await scan.runAttendanceScan(new Date(now));
      const first = Date.now() - t0;
      const t1 = Date.now();
      await scan.runAttendanceScan(new Date(now));
      console.log(
        `BENCH lịch sử ${history}: lượt đầu ${first} ms, lượt sau ${Date.now() - t1} ms, thông báo ${await m('Notification').countDocuments()}`,
      );
    },
    600_000,
  );
});
