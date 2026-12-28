/**
 * FIN-03: gán kỳ thu cho khoản thu cũ (trước khi có periodKey) để tạo được unique index
 * `uniq_class_active_period` (một khoản thu hiệu lực mỗi lớp mỗi kỳ).
 *
 * Mặc định CHẠY THỬ: chỉ đọc, in tóm tắt và lưu báo cáo JSON, không ghi gì.
 *
 *   npm run build
 *   npm run payment-requests:backfill-period                                 # chạy thử
 *   npm run payment-requests:backfill-period -- --out D:/bao-cao
 *   npm run payment-requests:backfill-period -- --apply --confirm <tên database>
 *
 * Luật:
 * - Thiếu periodKey: periodKey = "YYYY-MM" theo createdAt (giờ VN). Khoản đã huỷ cũng được gán
 *   (chỉ để tra cứu).
 * - activePeriodKey chỉ gán cho khoản CHƯA huỷ. Nhiều khoản chưa huỷ cùng (lớp, kỳ): giữ cho
 *   khoản đã có activePeriodKey, nếu không có thì khoản tạo sớm nhất; các khoản còn lại KHÔNG
 *   được gán và được liệt kê trong báo cáo `duplicates` để admin xử lý tay. Script không xoá,
 *   không huỷ khoản nào.
 * - Ghi thật lọc theo đúng trạng thái đã đọc (thiếu trường), nên không đè thay đổi mới.
 * Chạy TRƯỚC `npm run db:indexes`.
 */
import * as dotenv from 'dotenv';
import * as fs from 'fs';
import * as path from 'path';
import mongoose from 'mongoose';
import { Db, Document, ObjectId } from 'mongodb';
import { vnMonthKey } from '../utils/vn-time';
import {
  describeScriptError,
  flagValue,
  parseWriteFlags,
  resolveWriteMode,
} from './script-guards';

const COMMAND = 'npm run payment-requests:backfill-period --';
const COLLECTION = 'classpaymentrequests';

type ClassRequestDoc = Document & {
  _id: ObjectId;
  classId?: ObjectId;
  title?: string;
  status?: string;
  periodKey?: string;
  activePeriodKey?: string;
  createdAt?: Date;
};

interface Row {
  id: string;
  classId: string;
  title?: string;
  status?: string;
  periodKey: string;
  createdAt?: string;
}

export interface BackfillPeriodReport {
  generatedAt: string;
  mode: 'dry-run' | 'apply';
  database: string;
  summary: {
    requests: number;
    setPeriodKey: number;
    setActivePeriodKey: number;
    duplicateGroups: number;
    duplicateRequests: number;
    written: number;
  };
  /** Nhóm (lớp, kỳ) có nhiều khoản chưa huỷ: `kept` giữ kỳ, `others` cần admin xử lý tay. */
  duplicates: Array<{ classId: string; periodKey: string; kept: Row; others: Row[] }>;
}

const toRow = (d: ClassRequestDoc, periodKey: string): Row => ({
  id: d._id.toHexString(),
  classId: String(d.classId),
  title: d.title,
  status: d.status,
  periodKey,
  createdAt: d.createdAt?.toISOString(),
});

export async function runBackfillPeriod(
  db: Db,
  options: { apply: boolean; now?: Date },
): Promise<BackfillPeriodReport> {
  const now = options.now ?? new Date();
  const docs = await db
    .collection<ClassRequestDoc>(COLLECTION)
    .find(
      {},
      {
        projection: {
          classId: 1,
          title: 1,
          status: 1,
          periodKey: 1,
          activePeriodKey: 1,
          createdAt: 1,
        },
      },
    )
    .sort({ createdAt: 1, _id: 1 })
    .toArray();

  const report: BackfillPeriodReport = {
    generatedAt: now.toISOString(),
    mode: options.apply ? 'apply' : 'dry-run',
    database: db.databaseName,
    summary: {
      requests: docs.length,
      setPeriodKey: 0,
      setActivePeriodKey: 0,
      duplicateGroups: 0,
      duplicateRequests: 0,
      written: 0,
    },
    duplicates: [],
  };

  const updates = new Map<string, { filter: Document; set: Document }>();
  const addSet = (d: ClassRequestDoc, field: string, value: string) => {
    const key = d._id.toHexString();
    const u = updates.get(key) ?? { filter: { _id: d._id }, set: {} };
    u.filter[field] = { $exists: false };
    u.set[field] = value;
    // Khoản bị huỷ giữa lúc đọc và ghi không được giữ kỳ (sẽ chặn tạo lại kỳ đó).
    if (field === 'activePeriodKey') u.filter.status = { $ne: 'cancelled' };
    updates.set(key, u);
  };

  // Nhóm các khoản chưa huỷ theo (lớp, kỳ).
  const groups = new Map<string, Array<{ doc: ClassRequestDoc; periodKey: string }>>();
  for (const d of docs) {
    let periodKey = d.periodKey;
    if (!periodKey) {
      periodKey = vnMonthKey(d.createdAt ?? d._id.getTimestamp());
      addSet(d, 'periodKey', periodKey);
      report.summary.setPeriodKey++;
    }
    if (d.status === 'cancelled' || !d.classId) continue;
    const key = `${String(d.classId)}|${d.activePeriodKey ?? periodKey}`;
    const list = groups.get(key) ?? [];
    list.push({ doc: d, periodKey: d.activePeriodKey ?? periodKey });
    groups.set(key, list);
  }

  for (const list of groups.values()) {
    const kept = list.find((x) => x.doc.activePeriodKey) ?? list[0];
    if (!kept.doc.activePeriodKey) {
      addSet(kept.doc, 'activePeriodKey', kept.periodKey);
      report.summary.setActivePeriodKey++;
    }
    const others = list.filter((x) => x !== kept);
    if (others.length) {
      report.duplicates.push({
        classId: String(kept.doc.classId),
        periodKey: kept.periodKey,
        kept: toRow(kept.doc, kept.periodKey),
        others: others.map((x) => toRow(x.doc, x.periodKey)),
      });
      report.summary.duplicateRequests += others.length;
    }
  }
  report.summary.duplicateGroups = report.duplicates.length;

  if (options.apply && updates.size) {
    const res = await db.collection<ClassRequestDoc>(COLLECTION).bulkWrite(
      [...updates.values()].map((u) => ({
        updateOne: { filter: u.filter, update: { $set: u.set } },
      })),
      { ordered: false },
    );
    report.summary.written = res.modifiedCount;
  }
  return report;
}

async function main() {
  dotenv.config();
  const argv = process.argv.slice(2);
  const uri = process.env.MONGODB_URI;
  if (!uri) {
    console.error('Thiếu MONGODB_URI trong .env');
    process.exit(1);
  }
  const out = flagValue(argv, '--out') ?? path.resolve(process.cwd(), 'reports');

  const conn = await mongoose
    .createConnection(uri, { autoIndex: false, autoCreate: false })
    .asPromise();
  const db = conn.db as unknown as Db;
  try {
    const mode = resolveWriteMode(parseWriteFlags(argv), db.databaseName, COMMAND);
    console.log(
      `Database: ${db.databaseName} | Chế độ: ${mode === 'apply' ? 'GHI THẬT' : 'CHẠY THỬ (chỉ đọc)'}`,
    );
    const report = await runBackfillPeriod(db, { apply: mode === 'apply' });
    fs.mkdirSync(out, { recursive: true });
    const stamp = report.generatedAt.replace(/[:.]/g, '-');
    const file = path.join(out, `payment-requests-backfill-period-${report.mode}-${stamp}.json`);
    fs.writeFileSync(file, JSON.stringify(report, null, 2));
    console.log('Tóm tắt:', JSON.stringify(report.summary, null, 2));
    if (report.duplicates.length) {
      console.log(
        `Có ${report.summary.duplicateGroups} nhóm (lớp, kỳ) có nhiều khoản thu chưa huỷ: không tự xử lý, xem "duplicates" trong báo cáo.`,
      );
    }
    console.log(`Báo cáo chi tiết: ${file}`);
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
