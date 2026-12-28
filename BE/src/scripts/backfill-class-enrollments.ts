/**
 * Bù ngày vào lớp (classes.enrollments) cho dữ liệu cũ, và (tuỳ chọn) gỡ các bản ghi vắng
 * TỰ ĐỘNG đã lỡ ghi ở buổi diễn ra trước khi HS vào lớp.
 *
 * Mặc định CHẠY THỬ (dry-run): chỉ đọc, xuất báo cáo, không ghi gì.
 *
 *   npm run classes:backfill-enrollments                                   # dry-run
 *   npm run classes:backfill-enrollments -- --fix-auto-absent              # dry-run, kèm liệt kê vắng tự động cần gỡ
 *   npm run classes:backfill-enrollments -- --out D:/bao-cao               # đổi thư mục báo cáo
 *   npm run classes:backfill-enrollments -- --apply --confirm <tên database>
 *   npm run classes:backfill-enrollments -- --fix-auto-absent --apply --confirm <tên database>
 *
 * Chạy thật trên database thật là việc của chủ dự án (theo runbook), sau khi đọc báo cáo
 * dry-run. Nên chạy thử trên bản sao/staging trước.
 *
 * Việc script làm:
 *   a. Mỗi HS đang trong lớp mà lớp chưa có dòng ngày vào lớp: ghi dòng với mốc suy ra
 *      = mốc muộn nhất trong (ngày duyệt chuyển lớp vào lớp này, ngày tạo tài khoản HS);
 *      nguồn "approval" hoặc "createdAt". Không đụng dòng đã có. Chạy lại không đổi gì.
 *   b. (--fix-auto-absent) Liệt kê / xoá bản ghi điểm danh source "auto" ở buổi bắt đầu
 *      trước mốc vào lớp của HS. KHÔNG BAO GIỜ xoá bản do GV / admin điểm danh. Bản bị xoá
 *      có bản sao trong báo cáo JSON để khôi phục nếu cần. Thông báo đã gửi không thu hồi.
 */
import * as dotenv from 'dotenv';
import * as fs from 'fs';
import * as path from 'path';
import mongoose from 'mongoose';
import { AnyBulkWriteOperation, Db, Document, ObjectId } from 'mongodb';
import {
  ClassForEnrollment,
  EnrollmentFallbackSource,
  EnrollmentMark,
  loadEnrollmentMarks,
} from '../classes/enrollment-dates';
import { describeScriptError } from './script-guards';

type AnyDoc = Document & { _id: ObjectId };

const HEX24 = /^[0-9a-fA-F]{24}$/;
const idStr = (v: unknown): string | null => {
  if (v instanceof ObjectId) return v.toHexString();
  const s = v === null || v === undefined ? '' : String(v);
  return HEX24.test(s) ? s.toLowerCase() : null;
};

export interface EnrollmentBackfillOptions {
  apply: boolean;
  /** Kèm bước b: gỡ vắng tự động ở buổi trước ngày vào lớp. */
  fixAutoAbsent: boolean;
  now?: Date;
}

export interface EnrollmentBackfillReport {
  generatedAt: string;
  mode: 'dry-run' | 'apply';
  database: string;
  fixAutoAbsent: boolean;
  summary: {
    classes: number;
    /** HS trong lớp nhưng lớp chưa có dòng ngày vào lớp. */
    studentsMissingRow: number;
    rowsBySource: { approval: number; createdAt: number };
    /** HS trong studentIds nhưng không còn tài khoản: không ghi dòng. */
    studentsWithoutAccount: number;
    /** Bản vắng tự động ở buổi trước mốc vào lớp (bước b). */
    autoAbsentBeforeEnrollment: number;
    autoAbsentDeleted: number;
  };
  rows: Array<{
    classId: string;
    studentId: string;
    enrolledAt: string;
    enrolledAtSource: string;
  }>;
  autoAbsentBeforeEnrollment: Array<{
    attendanceId: string;
    classId: string;
    sessionId: string;
    studentId: string;
    sessionStart: string;
    enrolledAt: string;
    enrolledAtSource: string;
  }>;
  /** Bản sao đầy đủ các bản ghi điểm danh bị xoá khi --apply, để khôi phục nếu cần. */
  deletedAttendanceBackup: AnyDoc[];
}

/** Nguồn suy mốc đọc thẳng collection (không qua Nest). */
function nativeFallbackSource(db: Db): EnrollmentFallbackSource {
  return {
    userCreatedAt: async (studentIds) => {
      const users = await db
        .collection<AnyDoc>('users')
        .find({ _id: { $in: studentIds.map((id) => new ObjectId(id)) } })
        .project<{ _id: ObjectId; createdAt?: Date }>({ createdAt: 1 })
        .toArray();
      const map = new Map<string, Date>();
      for (const u of users) {
        if (u.createdAt) map.set(u._id.toHexString(), new Date(u.createdAt));
      }
      return map;
    },
    transferApprovals: async (classIds, studentIds) => {
      const rows = await db
        .collection<AnyDoc>('approvalrequests')
        .find({
          type: 'class_transfer',
          status: 'approved',
          'metadata.toClassId': { $in: classIds },
          'metadata.studentId': { $in: studentIds },
        })
        .project<{ metadata?: Record<string, unknown> }>({ metadata: 1 })
        .toArray();
      return rows.flatMap((r) => {
        const m = r.metadata ?? {};
        return m.approvedAt && m.studentId && m.toClassId
          ? [
              {
                studentId: String(m.studentId),
                toClassId: String(m.toClassId),
                approvedAt: new Date(m.approvedAt as string),
              },
            ]
          : [];
      });
    },
  };
}

export async function runEnrollmentBackfill(
  db: Db,
  options: EnrollmentBackfillOptions,
): Promise<EnrollmentBackfillReport> {
  const now = options.now ?? new Date();
  const classesCol = db.collection<AnyDoc>('classentities');
  const classes = await classesCol
    .find({})
    .project<AnyDoc & ClassForEnrollment>({ studentIds: 1, enrollments: 1 })
    .toArray();

  const marks = await loadEnrollmentMarks(classes, nativeFallbackSource(db));

  const report: EnrollmentBackfillReport = {
    generatedAt: now.toISOString(),
    mode: options.apply ? 'apply' : 'dry-run',
    database: db.databaseName,
    fixAutoAbsent: options.fixAutoAbsent,
    summary: {
      classes: classes.length,
      studentsMissingRow: 0,
      rowsBySource: { approval: 0, createdAt: 0 },
      studentsWithoutAccount: 0,
      autoAbsentBeforeEnrollment: 0,
      autoAbsentDeleted: 0,
    },
    rows: [],
    autoAbsentBeforeEnrollment: [],
    deletedAttendanceBackup: [],
  };

  // ---------- a. Dòng ngày vào lớp còn thiếu ----------
  const rowOps: AnyBulkWriteOperation<AnyDoc>[] = [];
  for (const cls of classes) {
    const classId = cls._id.toHexString();
    const hasRow = new Set(
      ((cls.enrollments as ClassForEnrollment['enrollments']) ?? [])
        .map((r) => idStr(r.studentId))
        .filter(Boolean),
    );
    const classMarks = marks.get(classId) ?? new Map<string, EnrollmentMark>();
    const seen = new Set<string>();
    for (const raw of (cls.studentIds as unknown[]) ?? []) {
      const sid = idStr(raw);
      if (!sid || seen.has(sid) || hasRow.has(sid)) continue;
      seen.add(sid);
      report.summary.studentsMissingRow++;
      const mark = classMarks.get(sid);
      if (!mark) {
        report.summary.studentsWithoutAccount++;
        continue;
      }
      if (mark.source === 'approval') report.summary.rowsBySource.approval++;
      else report.summary.rowsBySource.createdAt++;
      report.rows.push({
        classId,
        studentId: sid,
        enrolledAt: mark.at.toISOString(),
        enrolledAtSource: mark.source,
      });
      rowOps.push({
        updateOne: {
          // Chỉ ghi khi vẫn chưa có dòng (app có thể vừa ghi trong lúc script chạy).
          filter: {
            _id: cls._id,
            'enrollments.studentId': { $nin: [new ObjectId(sid), sid] },
          },
          update: {
            $push: {
              enrollments: {
                studentId: new ObjectId(sid),
                enrolledAt: mark.at,
                enrolledAtSource: mark.source,
              },
            },
          } as never,
        },
      });
    }
  }

  // ---------- b. Vắng tự động ở buổi trước mốc vào lớp ----------
  const toDelete: ObjectId[] = [];
  if (options.fixAutoAbsent && classes.length > 0) {
    const sessions = await db
      .collection<AnyDoc>('sessions')
      .find({ classId: { $in: classes.map((c) => c._id) } })
      .project<{ _id: ObjectId; classId: ObjectId; startTime: Date }>({
        classId: 1,
        startTime: 1,
      })
      .toArray();
    const sessionById = new Map(sessions.map((s) => [s._id.toHexString(), s]));
    const autoRecords = await db
      .collection<AnyDoc>('attendances')
      .find({
        source: 'auto',
        sessionId: { $in: sessions.map((s) => s._id) },
      })
      .toArray();
    for (const rec of autoRecords) {
      const session = sessionById.get(idStr(rec.sessionId) ?? '');
      const classId = idStr(session?.classId);
      const studentId = idStr(rec.studentId);
      if (!session || !classId || !studentId || !session.startTime) continue;
      const mark = marks.get(classId)?.get(studentId);
      // Không có mốc (HS không còn trong lớp / không còn tài khoản): không đoán, bỏ qua.
      if (!mark) continue;
      const start = new Date(session.startTime);
      if (start.getTime() >= mark.at.getTime()) continue;
      report.autoAbsentBeforeEnrollment.push({
        attendanceId: rec._id.toHexString(),
        classId,
        sessionId: session._id.toHexString(),
        studentId,
        sessionStart: start.toISOString(),
        enrolledAt: mark.at.toISOString(),
        enrolledAtSource: mark.source,
      });
      toDelete.push(rec._id);
      if (options.apply) report.deletedAttendanceBackup.push(rec);
    }
    report.summary.autoAbsentBeforeEnrollment = toDelete.length;
  }

  // ---------- Ghi thật ----------
  if (options.apply) {
    if (rowOps.length) await classesCol.bulkWrite(rowOps, { ordered: false });
    if (toDelete.length) {
      const res = await db
        .collection<AnyDoc>('attendances')
        // Điều kiện source "auto" lặp lại để chắc chắn không xoá bản do người điểm danh.
        .deleteMany({ _id: { $in: toDelete }, source: 'auto' });
      report.summary.autoAbsentDeleted = res.deletedCount ?? 0;
    }
  }

  return report;
}

function parseArgs(argv: string[]) {
  const get = (name: string) => {
    const i = argv.indexOf(name);
    return i >= 0 ? argv[i + 1] : undefined;
  };
  return {
    apply: argv.includes('--apply'),
    fixAutoAbsent: argv.includes('--fix-auto-absent'),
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
      `Database: ${db.databaseName} | Chế độ: ${args.apply ? 'GHI THẬT' : 'CHẠY THỬ (chỉ đọc)'}${args.fixAutoAbsent ? ' | kèm gỡ vắng tự động trước ngày vào lớp' : ''}`,
    );

    // Luôn chạy thử trước để lưu báo cáo, kể cả khi --apply.
    const preview = await runEnrollmentBackfill(db, {
      apply: false,
      fixAutoAbsent: args.fixAutoAbsent,
    });
    fs.mkdirSync(args.out, { recursive: true });
    const stamp = preview.generatedAt.replace(/[:.]/g, '-');
    const base = path.join(args.out, `class-enrollments-${stamp}`);
    fs.writeFileSync(`${base}.json`, JSON.stringify(preview, null, 2));
    console.log('Tóm tắt:', JSON.stringify(preview.summary, null, 2));
    console.log(`Chi tiết: ${base}.json`);

    if (args.apply) {
      const applied = await runEnrollmentBackfill(db, {
        apply: true,
        fixAutoAbsent: args.fixAutoAbsent,
      });
      fs.writeFileSync(`${base}.applied.json`, JSON.stringify(applied, null, 2));
      console.log('Đã ghi:', JSON.stringify(applied.summary, null, 2));
      console.log(`Bản sao bản ghi đã xoá (nếu có): ${base}.applied.json`);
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
