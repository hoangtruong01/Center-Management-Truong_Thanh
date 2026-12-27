/**
 * DAT-05: gộp điểm trùng và bài nộp trùng để tạo được unique index.
 *
 * Mặc định CHẠY THỬ: chỉ đọc, in tóm tắt và lưu báo cáo JSON, không ghi gì.
 *
 *   npm run build
 *   npm run grades:dedupe                                      # chạy thử
 *   npm run submissions:dedupe -- --out D:/bao-cao
 *   npm run grades:dedupe -- --apply --confirm <tên database>
 *   npm run submissions:dedupe -- --apply --confirm <tên database>
 *
 * Luật:
 * - Điểm: trùng khi cùng (HS, bài tập) hoặc cùng (HS, bảng điểm). Giữ bản chấm mới nhất (gradedAt).
 * - Bài nộp: trùng khi cùng (HS, bài tập). Giữ bản nộp mới nhất (submittedAt). Nếu bản giữ lại chưa
 *   chấm mà bản bị xoá đã chấm thì chép điểm (graded, grade, maxScore) sang bản giữ lại.
 * - File báo cáo chứa NGUYÊN VĂN các bản ghi bị xoá (dạng EJSON, nhập lại được bằng mongoimport hoặc
 *   insertMany) và luôn được ghi ra đĩa TRƯỚC khi xoá. Báo cáo có bài làm và nhận xét của HS: giữ kín.
 * - Bản ghi bị sửa giữa lúc đọc và lúc xoá thì không xoá; chạy lại để xử lý tiếp.
 * - File đính kèm của bài nộp bị xoá vẫn giữ nguyên trên đĩa.
 * Chạy TRƯỚC `npm run db:indexes`.
 */
import * as dotenv from 'dotenv';
import * as fs from 'fs';
import * as path from 'path';
import mongoose from 'mongoose';
import { BSON, Db, Document, ObjectId } from 'mongodb';
import {
  describeScriptError,
  flagValue,
  parseWriteFlags,
  resolveWriteMode,
} from './script-guards';

export type DedupeKind = 'grades' | 'submissions';

const KINDS: Record<DedupeKind, { ownerKeys: string[]; dateField: string }> = {
  grades: {
    ownerKeys: ['assignmentId', 'gradingSheetId'],
    dateField: 'gradedAt',
  },
  submissions: { ownerKeys: ['assignmentId'], dateField: 'submittedAt' },
};

type Doc = Document & { _id: ObjectId };

export interface DuplicateGroup {
  key: string;
  keptId: ObjectId;
  /** Điểm chép từ bản bị xoá sang bản giữ lại (chỉ bài nộp). */
  carryOver?: Document;
  /** Nguyên văn các bản ghi sẽ xoá. */
  removed: Doc[];
}

export interface DedupePlan {
  kind: DedupeKind;
  database: string;
  generatedAt: string;
  summary: { records: number; duplicateGroups: number; toRemove: number };
  groups: DuplicateGroup[];
}

const timeOf = (d: Doc, field: string): number => {
  const v = d[field] as unknown;
  return v instanceof Date ? v.getTime() : d._id.getTimestamp().getTime();
};

/** Đọc dữ liệu và lập kế hoạch gộp, không ghi gì. */
export async function planDedupe(
  db: Db,
  kind: DedupeKind,
  now: Date = new Date(),
): Promise<DedupePlan> {
  const { ownerKeys, dateField } = KINDS[kind];
  const col = db.collection<Doc>(kind);
  const groups: DuplicateGroup[] = [];

  for (const ownerKey of ownerKeys) {
    // Gộp theo chuỗi để bắt cả bản cũ lưu id dạng chuỗi.
    const dups = await col
      .aggregate<{ _id: { owner: string; student: string }; ids: ObjectId[] }>(
        [
          { $match: { [ownerKey]: { $exists: true, $ne: null } } },
          {
            $group: {
              _id: {
                owner: { $toString: `$${ownerKey}` },
                student: { $toString: '$studentId' },
              },
              ids: { $push: '$_id' },
            },
          },
          { $match: { 'ids.1': { $exists: true } } },
          { $sort: { _id: 1 } },
        ],
        { allowDiskUse: true },
      )
      .toArray();
    for (const dup of dups) {
      const docs = await col.find({ _id: { $in: dup.ids } }).toArray();
      docs.sort(
        (a, b) =>
          timeOf(b, dateField) - timeOf(a, dateField) ||
          b._id.toHexString().localeCompare(a._id.toHexString()),
      );
      const [kept, ...removed] = docs;
      const graded = removed.find((d) => d.graded === true);
      groups.push({
        key: `${ownerKey}=${dup._id.owner} studentId=${dup._id.student}`,
        keptId: kept._id,
        ...(kind === 'submissions' && !kept.graded && graded
          ? {
              carryOver: {
                graded: true,
                ...(graded.grade != null && { grade: graded.grade }),
                ...(graded.maxScore != null && { maxScore: graded.maxScore }),
              },
            }
          : {}),
        removed,
      });
    }
  }

  return {
    kind,
    database: db.databaseName,
    generatedAt: now.toISOString(),
    summary: {
      records: await col.countDocuments(),
      duplicateGroups: groups.length,
      toRemove: groups.reduce((n, g) => n + g.removed.length, 0),
    },
    groups,
  };
}

/** Xoá đúng các bản ghi trong kế hoạch. Nơi gọi phải lưu kế hoạch ra đĩa trước. */
export async function applyDedupe(
  db: Db,
  plan: DedupePlan,
): Promise<{ removed: number; carriedOver: number; skipped: number }> {
  const col = db.collection<Doc>(plan.kind);
  let removed = 0;
  let carriedOver = 0;
  for (const g of plan.groups) {
    // Bản giữ lại đã mất (bị xoá sau khi lập kế hoạch): không xoá nhóm này.
    if (!(await col.findOne({ _id: g.keptId }, { projection: { _id: 1 } }))) {
      continue;
    }
    if (g.carryOver) {
      const res = await col.updateOne(
        { _id: g.keptId, graded: { $ne: true } },
        { $set: g.carryOver },
      );
      carriedOver += res.modifiedCount;
    }
    for (const d of g.removed) {
      const res = await col.deleteOne({
        _id: d._id,
        updatedAt: d.updatedAt ?? { $exists: false },
      });
      removed += res.deletedCount;
    }
  }
  return { removed, carriedOver, skipped: plan.summary.toRemove - removed };
}

async function main() {
  dotenv.config();
  const argv = process.argv.slice(2);
  const kind = argv[0] as DedupeKind;
  if (!Object.keys(KINDS).includes(kind)) {
    throw new Error('Cần loại dữ liệu: grades hoặc submissions');
  }
  const uri = process.env.MONGODB_URI;
  if (!uri) throw new Error('Thiếu MONGODB_URI trong .env');
  const out = flagValue(argv, '--out') ?? path.resolve(process.cwd(), 'reports');

  const conn = await mongoose
    .createConnection(uri, { autoIndex: false, autoCreate: false })
    .asPromise();
  const db = conn.db as unknown as Db;
  try {
    const mode = resolveWriteMode(
      parseWriteFlags(argv),
      db.databaseName,
      `npm run ${kind}:dedupe --`,
    );
    console.log(
      `Database: ${db.databaseName} | Chế độ: ${mode === 'apply' ? 'GHI THẬT' : 'CHẠY THỬ (chỉ đọc)'}`,
    );
    const plan = await planDedupe(db, kind);
    fs.mkdirSync(out, { recursive: true });
    const stamp = plan.generatedAt.replace(/[:.]/g, '-');
    const file = path.join(out, `${kind}-dedupe-${mode}-${stamp}.json`);
    fs.writeFileSync(file, BSON.EJSON.stringify(plan, undefined, 2));
    console.log('Tóm tắt:', JSON.stringify(plan.summary, null, 2));
    console.log(`Báo cáo (kèm bản sao bản ghi sẽ xoá): ${file}`);
    if (mode === 'apply') {
      const res = await applyDedupe(db, plan);
      console.log('Đã ghi:', JSON.stringify(res));
      if (res.skipped > 0) {
        console.log('Có bản ghi vừa bị sửa nên chưa xoá, hãy chạy lại.');
      }
      console.log('Bước tiếp theo: npm run db:indexes');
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
