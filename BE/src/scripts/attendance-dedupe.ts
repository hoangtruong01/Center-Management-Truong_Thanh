/**
 * BE-08a: Dọn dữ liệu buổi học / điểm danh trùng TRƯỚC khi tạo unique index.
 *
 * Mặc định CHẠY THỬ (dry-run): chỉ đọc, xuất báo cáo, không ghi gì.
 *
 *   npm run attendance:dedupe                       # dry-run, báo cáo vào ./reports
 *   npm run attendance:dedupe -- --out D:/bao-cao   # đổi thư mục báo cáo
 *   npm run attendance:dedupe -- --apply --normalize-only --confirm <tên database>  # chỉ bước a+b
 *   npm run attendance:dedupe -- --apply --confirm <tên database>   # ghi thật, mọi bước
 *
 * Thứ tự triển khai production (MONGO_AUTO_INDEX tắt). Nên chạy thử trên bản sao/staging trước:
 *   1. Deploy code mới.
 *   2. NGAY SAU deploy: --apply --normalize-only (đổi kiểu chuỗi -> ObjectId + khoá ngày/giờ).
 *      Schema mới là ObjectId thật nên bản ghi còn lưu dạng chuỗi sẽ không truy vấn được
 *      cho tới khi bước này chạy. Bước này không xoá/gộp gì, không cần chờ duyệt.
 *   3. Chạy dry-run, gửi báo cáo gộp trùng cho người duyệt.
 *   4. Được duyệt: chạy --apply (báo cáo kèm bản sao các bản ghi bị xoá để khôi phục nếu cần).
 *   5. Chạy `npm run db:indexes` để tạo unique index.
 *
 * Việc script làm:
 *   a. Đổi các field tham chiếu đang lưu dạng chuỗi sang ObjectId (sessions, attendances,
 *      notifications). Schema cũ khai báo nhầm kiểu Mixed nên dữ liệu có thể lẫn 2 kiểu.
 *   b. Bổ sung dateKey / slotKey / isActive (giờ VN) cho buổi học cũ.
 *   c. Gộp buổi THƯỜNG trùng (cùng lớp + ngày + giờ VN, chưa huỷ): giữ 1 buổi, chuyển điểm danh
 *      và liên kết buổi bù (originalSessionId) sang buổi giữ lại, huỷ các buổi thừa (không xoá).
 *   d. Gộp điểm danh trùng (cùng buổi + học sinh): ưu tiên bản do người điểm danh hơn bản
 *      tự động; cùng loại thì lấy bản sửa gần nhất. Bản thua bị xoá (có bản sao trong báo cáo).
 *   e. Liệt kê (KHÔNG tự gộp) các lớp có nhiều buổi thường khác giờ trong cùng 1 ngày, để người
 *      duyệt xem (vd buổi 12:00 do luồng điểm danh cũ tự tạo cạnh buổi thật 18:00).
 */
import * as dotenv from 'dotenv';
import * as fs from 'fs';
import * as path from 'path';
import mongoose from 'mongoose';
import { Db, ObjectId, AnyBulkWriteOperation, Document } from 'mongodb';
import { vnDateKey, vnTimeKey } from '../utils/vn-time';
import { describeScriptError } from './script-guards';

const AUTO_ABSENT_NOTES = new Set([
  'Tu dong danh vang do giao vien chua diem danh truoc khi ket thuc buoi hoc',
  'Hệ thống tự động đánh vắng do giáo viên không điểm danh.',
]);

const REF_FIELDS: Record<string, string[]> = {
  sessions: [
    'classId',
    'teacherId',
    'originalSessionId',
    'cancelledBy',
    'createdBy',
    'approvedBy',
  ],
  attendances: ['sessionId', 'studentId', 'markedBy'],
  notifications: ['userId', 'studentId'],
};

const HEX24 = /^[0-9a-fA-F]{24}$/;

type AnyDoc = Document & { _id: ObjectId };

type RecordKind = {
  kind: 'manual' | 'auto';
  reason: string;
};

export interface DedupeOptions {
  apply: boolean;
  /**
   * all: mọi bước. normalize: chỉ bước a + b (đổi kiểu tham chiếu, bổ sung khoá ngày/giờ),
   * không gộp/xoá gì. Chạy ngay sau deploy, không cần chờ duyệt.
   */
  scope?: 'all' | 'normalize';
  now?: Date;
}

export interface DedupeReport {
  generatedAt: string;
  mode: 'dry-run' | 'apply' | 'apply-normalize';
  database: string;
  summary: {
    refFieldsToConvert: Record<string, number>;
    sessionsMissingKeys: number;
    duplicateSessionGroups: number;
    sessionsToCancel: number;
    attendanceMovedToKeeper: number;
    duplicateAttendanceGroups: number;
    attendanceToDelete: number;
    makeupLinksToRepoint: number;
    sameDayMultiSlotClasses: number;
    remainingIndexViolations: number;
  };
  duplicateSessionGroups: Array<{
    classId: string;
    className?: string;
    dateKey: string;
    slotKey: string;
    keeper: { sessionId: string; status?: string; attendanceCount: number };
    cancelled: Array<{
      sessionId: string;
      status?: string;
      attendanceCount: number;
    }>;
  }>;
  duplicateAttendanceGroups: Array<{
    sessionId: string;
    studentId: string;
    winner: {
      attendanceId: string;
      status: string;
      kind: string;
      reason: string;
      updatedAt?: string;
    };
    deleted: Array<{
      attendanceId: string;
      status: string;
      kind: string;
      reason: string;
      updatedAt?: string;
    }>;
  }>;
  sameDayMultiSlot: Array<{
    classId: string;
    className?: string;
    dateKey: string;
    sessions: Array<{
      sessionId: string;
      slotKey: string;
      status?: string;
      attendanceCount: number;
      note?: string;
      suspectedLegacyTimetable: boolean;
    }>;
  }>;
  /** Bản sao đầy đủ các bản ghi điểm danh bị xoá khi --apply, để khôi phục nếu cần. */
  deletedAttendanceBackup: AnyDoc[];
}

const idStr = (v: unknown): string | undefined => {
  if (v === null || v === undefined) return undefined;
  if (v instanceof ObjectId) return v.toHexString();
  return String(v);
};

const toObjectIdIfHex = (v: unknown): unknown =>
  typeof v === 'string' && HEX24.test(v) ? new ObjectId(v) : v;

/** Phân loại bản ghi điểm danh: người điểm danh (manual) hay hệ thống tự đánh vắng (auto). */
export function classifyAttendance(rec: AnyDoc): RecordKind {
  if (rec.source === 'auto' || rec.source === 'manual') {
    return { kind: rec.source, reason: `source=${rec.source}` };
  }
  if (rec.markedBy) {
    return { kind: 'manual', reason: 'có markedBy (người điểm danh)' };
  }
  const created = rec.createdAt ? new Date(rec.createdAt).getTime() : NaN;
  const updated = rec.updatedAt ? new Date(rec.updatedAt).getTime() : NaN;
  const untouched =
    Number.isFinite(created) && Number.isFinite(updated)
      ? Math.abs(updated - created) < 2000
      : true;
  if (rec.status === 'absent' && AUTO_ABSENT_NOTES.has(rec.note) && untouched) {
    return {
      kind: 'auto',
      reason:
        'bản cũ: không markedBy + ghi chú tự đánh vắng + chưa sửa sau khi tạo',
    };
  }
  return {
    kind: 'manual',
    reason: untouched
      ? 'bản cũ: không markedBy, không phải mẫu tự đánh vắng'
      : 'bản cũ: đã được sửa sau khi tạo (giáo viên cập nhật qua thời khoá biểu)',
  };
}

const ts = (rec: AnyDoc) =>
  new Date(rec.updatedAt ?? rec.createdAt ?? rec._id.getTimestamp()).getTime();

/** Chọn bản điểm danh giữ lại: manual > auto; cùng loại lấy bản sửa gần nhất. */
export function pickAttendanceWinner(records: AnyDoc[]): AnyDoc {
  return [...records].sort((a, b) => {
    const ka = classifyAttendance(a).kind === 'manual' ? 1 : 0;
    const kb = classifyAttendance(b).kind === 'manual' ? 1 : 0;
    if (ka !== kb) return kb - ka;
    const t = ts(b) - ts(a);
    if (t !== 0) return t;
    return b._id.toHexString().localeCompare(a._id.toHexString());
  })[0];
}

const isRegular = (s: AnyDoc) => !s.type || s.type === 'regular';
const isActive = (s: AnyDoc) => s.status !== 'cancelled';
const STATUS_RANK: Record<string, number> = { approved: 2, pending: 1 };

export async function runAttendanceDedupe(
  db: Db,
  options: DedupeOptions,
): Promise<DedupeReport> {
  const now = options.now ?? new Date();
  const sessionsCol = db.collection<AnyDoc>('sessions');
  const attendanceCol = db.collection<AnyDoc>('attendances');

  // ---------- a. Field tham chiếu lưu dạng chuỗi ----------
  const refFieldsToConvert: Record<string, number> = {};
  const refOps: Record<string, AnyBulkWriteOperation<AnyDoc>[]> = {};
  for (const [col, fields] of Object.entries(REF_FIELDS)) {
    refOps[col] = [];
    const or = fields.map((f) => ({ [f]: { $type: 'string' } }));
    const cursor = db.collection<AnyDoc>(col).find({ $or: or });
    for await (const doc of cursor) {
      const $set: Record<string, unknown> = {};
      for (const f of fields) {
        if (typeof doc[f] === 'string' && HEX24.test(doc[f])) {
          $set[f] = new ObjectId(doc[f]);
          const key = `${col}.${f}`;
          refFieldsToConvert[key] = (refFieldsToConvert[key] ?? 0) + 1;
        }
      }
      if (Object.keys($set).length > 0) {
        refOps[col].push({
          updateOne: { filter: { _id: doc._id }, update: { $set } },
        });
      }
    }
  }

  // ---------- Nạp dữ liệu (đã chuẩn hoá kiểu trong bộ nhớ) ----------
  const sessions = (await sessionsCol.find({}).toArray()).map((s) => {
    for (const f of REF_FIELDS.sessions) s[f] = toObjectIdIfHex(s[f]);
    return s;
  });
  const attendances = (await attendanceCol.find({}).toArray()).map((a) => {
    for (const f of REF_FIELDS.attendances) a[f] = toObjectIdIfHex(a[f]);
    return a;
  });

  const classIds = [
    ...new Set(sessions.map((s) => idStr(s.classId)).filter(Boolean)),
  ] as string[];
  const classNames = new Map<string, string>();
  if (classIds.length > 0) {
    const classes = await db
      .collection<AnyDoc>('classentities')
      .find({
        _id: {
          $in: classIds
            .filter((id) => HEX24.test(id))
            .map((id) => new ObjectId(id)),
        },
      })
      .project({ name: 1 })
      .toArray();
    for (const c of classes) classNames.set(c._id.toHexString(), c.name);
  }

  const attendanceCountBySession = new Map<string, number>();
  for (const a of attendances) {
    const sid = idStr(a.sessionId)!;
    attendanceCountBySession.set(
      sid,
      (attendanceCountBySession.get(sid) ?? 0) + 1,
    );
  }
  const countOf = (s: AnyDoc) =>
    attendanceCountBySession.get(s._id.toHexString()) ?? 0;

  // ---------- b. Bổ sung dateKey / slotKey / isActive ----------
  const keyOps: AnyBulkWriteOperation<AnyDoc>[] = [];
  for (const s of sessions) {
    if (!s.startTime) continue;
    const dateKey = vnDateKey(new Date(s.startTime));
    const slotKey = vnTimeKey(new Date(s.startTime));
    const active = isActive(s);
    if (
      s.dateKey !== dateKey ||
      s.slotKey !== slotKey ||
      s.isActive !== active
    ) {
      keyOps.push({
        updateOne: {
          filter: { _id: s._id },
          update: { $set: { dateKey, slotKey, isActive: active } },
        },
      });
    }
    s.dateKey = dateKey;
    s.slotKey = slotKey;
    s.isActive = active;
  }

  // ---------- c. Buổi thường trùng ----------
  const groups = new Map<string, AnyDoc[]>();
  for (const s of sessions) {
    if (!s.classId || !s.dateKey || !isRegular(s) || !isActive(s)) continue;
    const key = `${idStr(s.classId)}|${s.dateKey}|${s.slotKey}`;
    const list = groups.get(key) ?? [];
    list.push(s);
    groups.set(key, list);
  }

  const report: DedupeReport = {
    generatedAt: now.toISOString(),
    mode: !options.apply
      ? 'dry-run'
      : options.scope === 'normalize'
        ? 'apply-normalize'
        : 'apply',
    database: db.databaseName,
    summary: {
      refFieldsToConvert,
      sessionsMissingKeys: keyOps.length,
      duplicateSessionGroups: 0,
      sessionsToCancel: 0,
      attendanceMovedToKeeper: 0,
      duplicateAttendanceGroups: 0,
      attendanceToDelete: 0,
      makeupLinksToRepoint: 0,
      sameDayMultiSlotClasses: 0,
      remainingIndexViolations: 0,
    },
    duplicateSessionGroups: [],
    duplicateAttendanceGroups: [],
    sameDayMultiSlot: [],
    deletedAttendanceBackup: [],
  };

  const keeperOf = new Map<string, string>(); // sessionId thừa -> sessionId giữ lại
  const sessionCancelOps: AnyBulkWriteOperation<AnyDoc>[] = [];
  for (const [key, list] of groups) {
    if (list.length < 2) continue;
    const sorted = [...list].sort(
      (a, b) =>
        countOf(b) - countOf(a) ||
        (STATUS_RANK[b.status] ?? 0) - (STATUS_RANK[a.status] ?? 0) ||
        new Date(a.createdAt ?? a._id.getTimestamp()).getTime() -
          new Date(b.createdAt ?? b._id.getTimestamp()).getTime(),
    );
    const [keeper, ...losers] = sorted;
    const [classId, dateKey, slotKey] = key.split('|');
    for (const l of losers) {
      keeperOf.set(l._id.toHexString(), keeper._id.toHexString());
      sessionCancelOps.push({
        updateOne: {
          filter: { _id: l._id },
          update: {
            $set: {
              status: 'cancelled',
              isActive: false,
              cancelledAt: now,
              cancelReason: `Gộp buổi trùng vào ${keeper._id.toHexString()}`,
              mergedIntoSessionId: keeper._id,
            },
          },
        },
      });
    }
    report.duplicateSessionGroups.push({
      classId,
      className: classNames.get(classId),
      dateKey,
      slotKey,
      keeper: {
        sessionId: keeper._id.toHexString(),
        status: keeper.status,
        attendanceCount: countOf(keeper),
      },
      cancelled: losers.map((l) => ({
        sessionId: l._id.toHexString(),
        status: l.status,
        attendanceCount: countOf(l),
      })),
    });
  }
  report.summary.duplicateSessionGroups = report.duplicateSessionGroups.length;
  report.summary.sessionsToCancel = sessionCancelOps.length;

  // Liên kết buổi bù trỏ vào buổi bị huỷ -> trỏ về buổi giữ lại.
  const makeupOps: AnyBulkWriteOperation<AnyDoc>[] = [];
  for (const s of sessions) {
    const orig = idStr(s.originalSessionId);
    if (orig && keeperOf.has(orig)) {
      makeupOps.push({
        updateOne: {
          filter: { _id: s._id },
          update: {
            $set: { originalSessionId: new ObjectId(keeperOf.get(orig)!) },
          },
        },
      });
    }
  }
  report.summary.makeupLinksToRepoint = makeupOps.length;

  // ---------- d. Điểm danh trùng (sau khi chuyển sang buổi giữ lại) ----------
  const byKey = new Map<string, AnyDoc[]>();
  for (const a of attendances) {
    const sid = idStr(a.sessionId)!;
    const finalSid = keeperOf.get(sid) ?? sid;
    const key = `${finalSid}|${idStr(a.studentId)}`;
    const list = byKey.get(key) ?? [];
    list.push(a);
    byKey.set(key, list);
  }

  const attendanceOps: AnyBulkWriteOperation<AnyDoc>[] = [];
  const toDeleteIds: ObjectId[] = [];
  for (const [key, list] of byKey) {
    const [finalSid, studentId] = key.split('|');
    const winner = list.length > 1 ? pickAttendanceWinner(list) : list[0];
    if (idStr(winner.sessionId) !== finalSid) {
      attendanceOps.push({
        updateOne: {
          filter: { _id: winner._id },
          update: { $set: { sessionId: new ObjectId(finalSid) } },
        },
      });
      report.summary.attendanceMovedToKeeper++;
    }
    if (list.length < 2) continue;

    const losers = list.filter((a) => !a._id.equals(winner._id));
    const describe = (a: AnyDoc) => {
      const k = classifyAttendance(a);
      return {
        attendanceId: a._id.toHexString(),
        status: a.status,
        kind: k.kind,
        reason: k.reason,
        updatedAt: a.updatedAt
          ? new Date(a.updatedAt).toISOString()
          : undefined,
      };
    };
    report.duplicateAttendanceGroups.push({
      sessionId: finalSid,
      studentId,
      winner: describe(winner),
      deleted: losers.map(describe),
    });
    for (const l of losers) {
      toDeleteIds.push(l._id);
      report.deletedAttendanceBackup.push(l);
    }
  }
  report.summary.duplicateAttendanceGroups =
    report.duplicateAttendanceGroups.length;
  report.summary.attendanceToDelete = toDeleteIds.length;

  // ---------- e. Nhiều buổi thường khác giờ trong cùng ngày (chỉ báo cáo) ----------
  const byDay = new Map<string, AnyDoc[]>();
  for (const s of sessions) {
    if (
      !s.classId ||
      !isRegular(s) ||
      !isActive(s) ||
      keeperOf.has(s._id.toHexString())
    )
      continue;
    const key = `${idStr(s.classId)}|${s.dateKey}`;
    const list = byDay.get(key) ?? [];
    list.push(s);
    byDay.set(key, list);
  }
  for (const [key, list] of byDay) {
    const slots = new Set(list.map((s) => s.slotKey));
    if (slots.size < 2) continue;
    const [classId, dateKey] = key.split('|');
    report.sameDayMultiSlot.push({
      classId,
      className: classNames.get(classId),
      dateKey,
      sessions: list
        .sort((a, b) => String(a.slotKey).localeCompare(String(b.slotKey)))
        .map((s) => ({
          sessionId: s._id.toHexString(),
          slotKey: s.slotKey,
          status: s.status,
          attendanceCount: countOf(s),
          note: s.note,
          suspectedLegacyTimetable:
            s.slotKey === '12:00' && s.note === 'Buổi học theo thời khóa biểu',
        })),
    });
  }
  report.summary.sameDayMultiSlotClasses = report.sameDayMultiSlot.length;

  // ---------- Kiểm tra cuối: sau khi gộp còn vi phạm unique index không ----------
  let violations = 0;
  const seenSlots = new Set<string>();
  for (const s of sessions) {
    if (!s.classId || !s.dateKey || !isRegular(s) || !isActive(s)) continue;
    if (keeperOf.has(s._id.toHexString())) continue; // sẽ bị huỷ
    const key = `${idStr(s.classId)}|${s.dateKey}|${s.slotKey}`;
    if (seenSlots.has(key)) violations++;
    seenSlots.add(key);
  }
  const deleted = new Set(toDeleteIds.map((id) => id.toHexString()));
  const seenAttendance = new Set<string>();
  for (const a of attendances) {
    if (deleted.has(a._id.toHexString())) continue;
    const sid = idStr(a.sessionId)!;
    const key = `${keeperOf.get(sid) ?? sid}|${idStr(a.studentId)}`;
    if (seenAttendance.has(key)) violations++;
    seenAttendance.add(key);
  }
  report.summary.remainingIndexViolations = violations;

  // ---------- Ghi thật ----------
  if (options.apply) {
    for (const [col, ops] of Object.entries(refOps)) {
      if (ops.length)
        await db.collection<AnyDoc>(col).bulkWrite(ops, { ordered: false });
    }
    if (keyOps.length) await sessionsCol.bulkWrite(keyOps, { ordered: false });
  }

  if (options.apply && options.scope !== 'normalize') {
    if (toDeleteIds.length)
      await attendanceCol.deleteMany({ _id: { $in: toDeleteIds } });
    if (attendanceOps.length)
      await attendanceCol.bulkWrite(attendanceOps, { ordered: false });
    if (makeupOps.length)
      await sessionsCol.bulkWrite(makeupOps, { ordered: false });
    if (sessionCancelOps.length)
      await sessionsCol.bulkWrite(sessionCancelOps, { ordered: false });
  }

  return report;
}

/** Báo cáo dạng Markdown để người duyệt đọc (không chứa tên học sinh). */
export function renderMarkdown(report: DedupeReport): string {
  const s = report.summary;
  const lines: string[] = [];
  lines.push(
    `# Báo cáo dọn dữ liệu điểm danh trùng (${report.mode === 'apply' ? 'ĐÃ GHI' : 'CHẠY THỬ, chưa ghi gì'})`,
  );
  lines.push('');
  lines.push(`- Database: \`${report.database}\``);
  lines.push(`- Thời điểm: ${report.generatedAt}`);
  lines.push('');
  lines.push('## Tóm tắt');
  lines.push('');
  lines.push('| Hạng mục | Số lượng |');
  lines.push('|---|---|');
  const refTotal = Object.values(s.refFieldsToConvert).reduce(
    (a, b) => a + b,
    0,
  );
  lines.push(
    `| Field tham chiếu lưu dạng chuỗi cần đổi sang ObjectId | ${refTotal} |`,
  );
  for (const [k, v] of Object.entries(s.refFieldsToConvert))
    lines.push(`| &nbsp;&nbsp;${k} | ${v} |`);
  lines.push(
    `| Buổi học cần bổ sung khoá ngày/giờ VN | ${s.sessionsMissingKeys} |`,
  );
  lines.push(
    `| Nhóm buổi thường trùng (cùng lớp, ngày, giờ) | ${s.duplicateSessionGroups} |`,
  );
  lines.push(`| Buổi thừa sẽ bị HUỶ (không xoá) | ${s.sessionsToCancel} |`);
  lines.push(
    `| Bản ghi điểm danh chuyển sang buổi giữ lại | ${s.attendanceMovedToKeeper} |`,
  );
  lines.push(
    `| Nhóm điểm danh trùng (cùng buổi + học sinh) | ${s.duplicateAttendanceGroups} |`,
  );
  lines.push(
    `| Bản ghi điểm danh sẽ XOÁ (có bản sao trong file JSON) | ${s.attendanceToDelete} |`,
  );
  lines.push(`| Liên kết buổi bù cần trỏ lại | ${s.makeupLinksToRepoint} |`);
  lines.push(
    `| Lớp có nhiều buổi thường KHÁC giờ trong 1 ngày (chỉ liệt kê) | ${s.sameDayMultiSlotClasses} |`,
  );
  lines.push(
    `| Vi phạm unique index còn lại sau khi gộp | ${s.remainingIndexViolations} |`,
  );
  lines.push('');
  lines.push('## Quy tắc chọn bản giữ lại');
  lines.push('');
  lines.push(
    '- Buổi học: giữ buổi có nhiều bản ghi điểm danh nhất; bằng nhau thì ưu tiên đã duyệt, rồi buổi tạo sớm nhất. Buổi thừa bị huỷ, ghi `mergedIntoSessionId`.',
  );
  lines.push(
    '- Điểm danh: bản do người điểm danh (giáo viên/admin) thắng bản hệ thống tự đánh vắng; cùng loại thì lấy bản sửa gần nhất.',
  );
  lines.push(
    '- Nhận diện bản ghi cũ chưa có field `source`: có `markedBy` → người điểm danh. Không có `markedBy` + trạng thái vắng + ghi chú mẫu "tự động đánh vắng" + chưa sửa sau khi tạo → tự động. Còn lại → người điểm danh (đã được sửa qua luồng thời khoá biểu cũ vốn không ghi `markedBy`).',
  );
  lines.push('');

  if (report.duplicateSessionGroups.length) {
    lines.push('## Buổi thường trùng');
    lines.push('');
    lines.push(
      '| Lớp | Ngày | Giờ | Giữ lại (số điểm danh) | Huỷ (số điểm danh) |',
    );
    lines.push('|---|---|---|---|---|');
    for (const g of report.duplicateSessionGroups) {
      lines.push(
        `| ${g.className ?? g.classId} | ${g.dateKey} | ${g.slotKey} | ${g.keeper.sessionId} (${g.keeper.attendanceCount}) | ${g.cancelled.map((c) => `${c.sessionId} (${c.attendanceCount})`).join(', ')} |`,
      );
    }
    lines.push('');
  }

  if (report.duplicateAttendanceGroups.length) {
    lines.push('## Điểm danh trùng');
    lines.push('');
    lines.push('| Buổi | Học sinh | Giữ lại | Xoá |');
    lines.push('|---|---|---|---|');
    for (const g of report.duplicateAttendanceGroups) {
      const fmt = (r: { status: string; kind: string; reason: string }) =>
        `${r.status} / ${r.kind} (${r.reason})`;
      lines.push(
        `| ${g.sessionId} | ${g.studentId} | ${fmt(g.winner)} | ${g.deleted.map(fmt).join('<br>')} |`,
      );
    }
    lines.push('');
  }

  if (report.sameDayMultiSlot.length) {
    lines.push(
      '## Lớp có nhiều buổi khác giờ trong cùng ngày (cần người xem, script KHÔNG tự gộp)',
    );
    lines.push('');
    lines.push(
      'Đánh dấu ⚠ là buổi 12:00 do luồng điểm danh theo thời khoá biểu cũ tự tạo, thường nằm cạnh buổi thật.',
    );
    lines.push('');
    lines.push('| Lớp | Ngày | Các buổi (giờ / trạng thái / số điểm danh) |');
    lines.push('|---|---|---|');
    for (const d of report.sameDayMultiSlot) {
      lines.push(
        `| ${d.className ?? d.classId} | ${d.dateKey} | ${d.sessions.map((x) => `${x.suspectedLegacyTimetable ? '⚠ ' : ''}${x.slotKey} / ${x.status ?? '?'} / ${x.attendanceCount}`).join('<br>')} |`,
      );
    }
    lines.push('');
  }
  return lines.join('\n');
}

function parseArgs(argv: string[]) {
  const get = (name: string) => {
    const i = argv.indexOf(name);
    return i >= 0 ? argv[i + 1] : undefined;
  };
  return {
    apply: argv.includes('--apply'),
    normalizeOnly: argv.includes('--normalize-only'),
    confirm: get('--confirm'),
    out: get('--out') ?? path.resolve(process.cwd(), 'reports'),
  };
}

async function main() {
  dotenv.config();
  const args = parseArgs(process.argv.slice(2));
  const uri = process.env.MONGODB_URI;
  if (!uri) {
    console.error('Thiếu MONGODB_URI trong .env');
    process.exit(1);
  }

  const conn = await mongoose
    .createConnection(uri, { autoIndex: false, autoCreate: false })
    .asPromise();
  const db = conn.db as unknown as Db;
  try {
    if (args.apply && args.confirm !== db.databaseName) {
      console.error(
        `Ghi thật cần xác nhận tên database: --apply --confirm ${db.databaseName}`,
      );
      process.exit(1);
    }

    console.log(
      `Database: ${db.databaseName} | Chế độ: ${!args.apply ? 'CHẠY THỬ (chỉ đọc)' : args.normalizeOnly ? 'GHI: chỉ đổi kiểu + khoá ngày/giờ' : 'GHI THẬT: gộp trùng'}`,
    );

    // Luôn chạy thử trước để lưu báo cáo + bản sao, kể cả khi --apply.
    const preview = await runAttendanceDedupe(db, { apply: false });
    fs.mkdirSync(args.out, { recursive: true });
    const stamp = preview.generatedAt.replace(/[:.]/g, '-');
    const base = path.join(args.out, `attendance-dedupe-${stamp}`);
    fs.writeFileSync(`${base}.json`, JSON.stringify(preview, null, 2));
    fs.writeFileSync(`${base}.md`, renderMarkdown(preview));
    console.log('Tóm tắt:', JSON.stringify(preview.summary, null, 2));
    console.log(`Báo cáo: ${base}.md`);
    console.log(`Chi tiết + bản sao: ${base}.json`);

    if (args.apply) {
      const scope = args.normalizeOnly ? 'normalize' : 'all';
      const applied = await runAttendanceDedupe(db, { apply: true, scope });
      fs.writeFileSync(
        `${base}.applied-${scope}.json`,
        JSON.stringify(applied.summary, null, 2),
      );
      console.log(
        scope === 'normalize'
          ? 'Đã đổi kiểu tham chiếu + bổ sung khoá. Bước tiếp: duyệt báo cáo gộp trùng rồi chạy --apply.'
          : 'Đã ghi. Bước tiếp theo: npm run db:indexes',
      );
    }
  } finally {
    await conn.close();
  }
}

if (require.main === module) {
  main().catch((error) => {
    console.error(describeScriptError(error, process.env.MONGODB_URI));
    process.exit(1);
  });
}
