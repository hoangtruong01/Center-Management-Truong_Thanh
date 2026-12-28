/**
 * Đồng bộ 2 cờ trạng thái của cơ sở (branches): status ("active" | "inactive", trường gốc)
 * và isActive (boolean, app mobile cũ đọc/ghi). Từ d07587d BE luôn ghi đồng bộ; script này
 * sửa dữ liệu cũ bị lệch do app cũ chỉ ghi isActive.
 *
 * Mặc định CHẠY THỬ (dry-run): chỉ đọc, in tóm tắt và lưu báo cáo, không ghi gì.
 *
 *   npm run build
 *   npm run branches:sync-status                                  # chạy thử
 *   npm run branches:sync-status -- --out D:/bao-cao              # đổi thư mục báo cáo
 *   npm run branches:sync-status -- --apply --confirm <tên database>
 *
 * Luật (đóng thắng): cơ sở MỞ khi status !== "inactive" VÀ isActive !== false; một trong hai
 * cờ báo đóng thì coi là ĐÓNG. Sau khi sửa: status = mở ? "active" : "inactive", isActive = mở.
 * Thiếu cờ (dữ liệu rất cũ) coi như không ý kiến.
 * status lạ (không phải "active"/"inactive"/trống): chỉ liệt kê trong báo cáo, KHÔNG tự sửa.
 * Ghi thật lọc theo đúng giá trị cũ của 2 cờ, nên không đè thay đổi xảy ra giữa lúc đọc và ghi.
 */
import * as dotenv from 'dotenv';
import * as fs from 'fs';
import * as path from 'path';
import mongoose from 'mongoose';
import { Db, Document, ObjectId } from 'mongodb';
import { describeScriptError } from './script-guards';

type BranchDoc = Document & { _id: ObjectId; name?: string; status?: unknown; isActive?: unknown };

export interface BranchesSyncStatusOptions {
  apply: boolean;
  now?: Date;
}

interface FlagRow {
  branchId: string;
  name?: string;
  before: { status: unknown; isActive: unknown };
  after?: { status: 'active' | 'inactive'; isActive: boolean };
}

export interface BranchesSyncStatusReport {
  generatedAt: string;
  mode: 'dry-run' | 'apply';
  database: string;
  summary: {
    branches: number;
    consistent: number;
    toFix: number;
    unknownStatus: number;
    fixed: number;
  };
  toFix: FlagRow[];
  unknownStatus: FlagRow[];
}

const KNOWN = new Set(['active', 'inactive']);

export async function runBranchesSyncStatus(
  db: Db,
  options: BranchesSyncStatusOptions,
): Promise<BranchesSyncStatusReport> {
  const now = options.now ?? new Date();
  const branches = await db
    .collection<BranchDoc>('branches')
    .find({}, { projection: { name: 1, status: 1, isActive: 1 } })
    .toArray();

  const report: BranchesSyncStatusReport = {
    generatedAt: now.toISOString(),
    mode: options.apply ? 'apply' : 'dry-run',
    database: db.databaseName,
    summary: { branches: branches.length, consistent: 0, toFix: 0, unknownStatus: 0, fixed: 0 },
    toFix: [],
    unknownStatus: [],
  };

  for (const b of branches) {
    const before = { status: b.status, isActive: b.isActive };
    const row: FlagRow = { branchId: b._id.toHexString(), name: b.name, before };
    if (b.status != null && !(typeof b.status === 'string' && KNOWN.has(b.status))) {
      report.unknownStatus.push(row);
      continue;
    }
    const open = b.status !== 'inactive' && b.isActive !== false;
    const after = { status: open ? ('active' as const) : ('inactive' as const), isActive: open };
    if (b.status === after.status && b.isActive === after.isActive) {
      report.summary.consistent++;
      continue;
    }
    report.toFix.push({ ...row, after });
  }
  report.summary.toFix = report.toFix.length;
  report.summary.unknownStatus = report.unknownStatus.length;

  if (options.apply && report.toFix.length) {
    const res = await db.collection<BranchDoc>('branches').bulkWrite(
      report.toFix.map((r) => ({
        updateOne: {
          // {field: null} khớp cả thiếu trường lẫn null: đúng giá trị cũ đã đọc.
          filter: {
            _id: new ObjectId(r.branchId),
            status: r.before.status ?? null,
            isActive: r.before.isActive ?? null,
          },
          update: { $set: { ...r.after!, updatedAt: now } },
        },
      })),
      { ordered: false },
    );
    report.summary.fixed = res.modifiedCount;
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
      console.error(`Ghi thật cần xác nhận tên database: --apply --confirm ${db.databaseName}`);
      process.exit(1);
    }
    console.log(
      `Database: ${db.databaseName} | Chế độ: ${args.apply ? 'GHI THẬT' : 'CHẠY THỬ (chỉ đọc)'}`,
    );

    const report = await runBranchesSyncStatus(db, { apply: args.apply });
    fs.mkdirSync(args.out, { recursive: true });
    const stamp = report.generatedAt.replace(/[:.]/g, '-');
    const file = path.join(args.out, `branches-sync-status-${report.mode}-${stamp}.json`);
    fs.writeFileSync(file, JSON.stringify(report, null, 2));
    console.log('Tóm tắt:', JSON.stringify(report.summary, null, 2));
    if (report.unknownStatus.length) {
      console.log(
        `Có ${report.unknownStatus.length} cơ sở mang status lạ: không tự sửa, xem báo cáo để xử lý tay.`,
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
