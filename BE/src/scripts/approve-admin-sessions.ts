/**
 * Dữ liệu cũ: trước đây buổi học do ADMIN tạo (tạo lẻ, tạo hàng loạt, sinh từ thời khoá biểu,
 * buổi bù) cũng bị để "pending". Nay buổi admin tạo là "approved" ngay. Script này chuyển
 * các buổi cũ như vậy sang "approved" (approvedBy = người tạo, approvedAt = lúc chạy).
 *
 * Mặc định CHẠY THỬ (dry-run): chỉ đọc, in tóm tắt và lưu báo cáo, không ghi gì.
 *
 *   npm run build
 *   npm run sessions:approve-admin                                   # chạy thử
 *   npm run sessions:approve-admin -- --out D:/bao-cao               # đổi thư mục báo cáo
 *   npm run sessions:approve-admin -- --apply --confirm <tên database>
 *
 * Chọn buổi: status = "pending", createdBy là tài khoản admin.
 * Mặc định BỎ QUA và chỉ liệt kê trong báo cáo (thêm cờ để gộp vào):
 *   - Buổi đã bắt đầu trước lúc chạy (--include-past). Duyệt buổi đã qua làm hệ thống tự
 *     đánh vắng cả lớp cho các buổi đó, kèm cảnh báo vắng gửi phụ huynh.
 *   - Buổi đã bị sửa sau khi tạo (--include-edited): có thể GV đã dời giờ và đang chờ duyệt lại.
 * Luôn bỏ qua: buổi bù còn xung đột phải xử lý tay, buổi đã từng duyệt rồi bị đưa về chờ
 * (approvedBy = null do GV dời giờ).
 */
import * as dotenv from 'dotenv';
import * as fs from 'fs';
import * as path from 'path';
import mongoose from 'mongoose';
import { Db, Document, ObjectId } from 'mongodb';
import { describeScriptError } from './script-guards';

type AnyDoc = Document & { _id: ObjectId };

export interface ApproveAdminSessionsOptions {
  apply: boolean;
  includePast?: boolean;
  includeEdited?: boolean;
  now?: Date;
}

interface SessionRow {
  sessionId: string;
  classId?: string;
  startTime?: string;
  type?: string;
  createdBy: string;
}

export interface ApproveAdminSessionsReport {
  generatedAt: string;
  mode: 'dry-run' | 'apply';
  database: string;
  summary: {
    adminAccounts: number;
    pendingCreatedByAdmin: number;
    toApprove: number;
    skippedPast: number;
    skippedEdited: number;
    skippedManualConflict: number;
    skippedReturnedToPending: number;
    approved: number;
  };
  toApprove: SessionRow[];
  skippedPast: SessionRow[];
  skippedEdited: SessionRow[];
}

const HEX24 = /^[0-9a-fA-F]{24}$/;
const idStr = (v: unknown) =>
  v instanceof ObjectId ? v.toHexString() : v == null ? undefined : String(v);

/** Bản ghi bị sửa nếu updatedAt lệch createdAt quá 2 giây. */
const wasEdited = (s: AnyDoc) => {
  const c = s.createdAt ? new Date(s.createdAt).getTime() : NaN;
  const u = s.updatedAt ? new Date(s.updatedAt).getTime() : NaN;
  return Number.isFinite(c) && Number.isFinite(u) && Math.abs(u - c) > 2000;
};

export async function runApproveAdminSessions(
  db: Db,
  options: ApproveAdminSessionsOptions,
): Promise<ApproveAdminSessionsReport> {
  const now = options.now ?? new Date();
  const admins = await db
    .collection<AnyDoc>('users')
    .find({ role: 'admin' })
    .project({ _id: 1 })
    .toArray();
  // createdBy có thể còn lưu dạng chuỗi ở dữ liệu cũ: so cả 2 kiểu.
  const adminIds = admins.flatMap((a) => [a._id, a._id.toHexString()]);

  const candidates = adminIds.length
    ? await db
        .collection<AnyDoc>('sessions')
        .find({ status: 'pending', createdBy: { $in: adminIds } })
        .toArray()
    : [];

  const report: ApproveAdminSessionsReport = {
    generatedAt: now.toISOString(),
    mode: options.apply ? 'apply' : 'dry-run',
    database: db.databaseName,
    summary: {
      adminAccounts: admins.length,
      pendingCreatedByAdmin: candidates.length,
      toApprove: 0,
      skippedPast: 0,
      skippedEdited: 0,
      skippedManualConflict: 0,
      skippedReturnedToPending: 0,
      approved: 0,
    },
    toApprove: [],
    skippedPast: [],
    skippedEdited: [],
  };

  const row = (s: AnyDoc): SessionRow => ({
    sessionId: s._id.toHexString(),
    classId: idStr(s.classId),
    startTime: s.startTime ? new Date(s.startTime).toISOString() : undefined,
    type: s.type,
    createdBy: idStr(s.createdBy)!,
  });

  const approveIds: ObjectId[] = [];
  const approverOf = new Map<string, ObjectId>();
  for (const s of candidates) {
    if (
      s.conflictResolutionRequired === true &&
      s.conflictResolutionStatus === 'pending'
    ) {
      report.summary.skippedManualConflict++;
      continue;
    }
    // approvedBy = null: đã từng duyệt rồi bị GV dời giờ, phải chờ admin duyệt lại.
    if ('approvedBy' in s && s.approvedBy === null) {
      report.summary.skippedReturnedToPending++;
      continue;
    }
    const started =
      s.startTime && new Date(s.startTime).getTime() < now.getTime();
    if (started && !options.includePast) {
      report.skippedPast.push(row(s));
      continue;
    }
    if (wasEdited(s) && !options.includeEdited) {
      report.skippedEdited.push(row(s));
      continue;
    }
    report.toApprove.push(row(s));
    approveIds.push(s._id);
    const creator = idStr(s.createdBy)!;
    approverOf.set(
      s._id.toHexString(),
      HEX24.test(creator) ? new ObjectId(creator) : (s.createdBy as ObjectId),
    );
  }
  report.summary.toApprove = report.toApprove.length;
  report.summary.skippedPast = report.skippedPast.length;
  report.summary.skippedEdited = report.skippedEdited.length;

  if (options.apply && approveIds.length) {
    const res = await db.collection<AnyDoc>('sessions').bulkWrite(
      approveIds.map((id) => ({
        updateOne: {
          // Điều kiện lặp lại status để không ghi đè buổi vừa đổi trạng thái giữa chừng.
          filter: { _id: id, status: 'pending' },
          update: {
            $set: {
              status: 'approved',
              approvedBy: approverOf.get(id.toHexString()),
              approvedAt: now,
            },
          },
        },
      })),
      { ordered: false },
    );
    report.summary.approved = res.modifiedCount;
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
    includePast: argv.includes('--include-past'),
    includeEdited: argv.includes('--include-edited'),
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
      `Database: ${db.databaseName} | Chế độ: ${args.apply ? 'GHI THẬT' : 'CHẠY THỬ (chỉ đọc)'}`,
    );

    const report = await runApproveAdminSessions(db, {
      apply: args.apply,
      includePast: args.includePast,
      includeEdited: args.includeEdited,
    });
    fs.mkdirSync(args.out, { recursive: true });
    const stamp = report.generatedAt.replace(/[:.]/g, '-');
    const file = path.join(
      args.out,
      `approve-admin-sessions-${report.mode}-${stamp}.json`,
    );
    fs.writeFileSync(file, JSON.stringify(report, null, 2));
    console.log('Tóm tắt:', JSON.stringify(report.summary, null, 2));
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
