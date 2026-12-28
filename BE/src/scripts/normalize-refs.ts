/**
 * BE-15: Đổi mọi field tham chiếu đang lưu dạng chuỗi hex sang ObjectId, cho TẤT CẢ collection.
 * Danh sách field lấy tự động từ schema (model-registry.ts), không liệt kê tay.
 *
 *   npm run db:normalize-refs                                  # chạy thử: đếm theo từng field
 *   npm run db:normalize-refs -- --apply --confirm <tên database>   # ghi thật
 *   npm run db:normalize-refs -- --only ClassEntity,Grade      # giới hạn model
 *
 * Phải chạy NGAY SAU khi deploy bản schema ObjectId thật: từ lúc deploy tới lúc chạy xong,
 * truy vấn bằng ObjectId sẽ không thấy các bản ghi còn lưu dạng chuỗi.
 * Chỉ đổi kiểu (chuỗi hex 24 ký tự -> ObjectId), không xoá/gộp gì; chạy lại nhiều lần an toàn.
 * Chuỗi KHÔNG phải ObjectId hợp lệ (vd "ALL", "") không tự sửa, chỉ liệt kê để người xem xử lý.
 * Nên chạy thử trên bản sao/staging trước.
 */
import * as dotenv from 'dotenv';
import * as fs from 'fs';
import * as path from 'path';
import mongoose, { Connection } from 'mongoose';
import type { AnyBulkWriteOperation, Document } from 'mongodb';
import { MODEL_REGISTRY } from './model-registry';
import {
  invalidRefPaths,
  objectIdQueryPaths,
  refUpdatesFor,
} from '../utils/ref-paths';
import { describeScriptError } from './script-guards';

const BATCH = 500;

export interface PathStats {
  /** Số bản ghi có giá trị ObjectId tại path (mảng: có ít nhất 1 phần tử ObjectId). */
  objectId: number;
  /** Số bản ghi có chuỗi hex đổi được sang ObjectId. */
  convertible: number;
  /** Số bản ghi có chuỗi không phải ObjectId hợp lệ (không tự sửa). */
  invalid: number;
}

export interface NormalizeReport {
  generatedAt: string;
  mode: 'dry-run' | 'apply';
  database: string;
  /** Tổng bản ghi có ít nhất 1 field đổi được. */
  totalDocuments: number;
  totalInvalidDocuments: number;
  models: Array<{
    model: string;
    collection: string;
    documents: number;
    invalidDocuments: number;
    byPath: Record<string, PathStats>;
    sampleIds: string[];
    invalidSampleIds: string[];
  }>;
}

export async function normalizeRefs(
  connection: Connection,
  options: { apply: boolean; only?: string[] },
): Promise<NormalizeReport> {
  const report: NormalizeReport = {
    generatedAt: new Date().toISOString(),
    mode: options.apply ? 'apply' : 'dry-run',
    database: connection.db?.databaseName ?? '',
    totalDocuments: 0,
    totalInvalidDocuments: 0,
    models: [],
  };

  for (const { name, schema } of MODEL_REGISTRY) {
    if (options.only && !options.only.includes(name)) continue;
    const model = connection.models[name] ?? connection.model(name, schema);
    const collectionName = model.collection.collectionName;
    const collection = connection.collection(collectionName);

    const paths = objectIdQueryPaths(schema);
    if (paths.length === 0) continue;

    const entry: NormalizeReport['models'][number] = {
      model: name,
      collection: collectionName,
      documents: 0,
      invalidDocuments: 0,
      byPath: {},
      sampleIds: [],
      invalidSampleIds: [],
    };
    for (const p of paths) {
      entry.byPath[p] = {
        // Đếm trước khi ghi để báo cáo phản ánh trạng thái ban đầu.
        objectId: await collection.countDocuments({
          [p]: { $type: 'objectId' },
        }),
        convertible: 0,
        invalid: 0,
      };
    }

    const cursor = collection.find({
      $or: paths.map((p) => ({ [p]: { $type: 'string' } })),
    });
    let ops: AnyBulkWriteOperation<Document>[] = [];

    for await (const doc of cursor) {
      const record = doc as Record<string, unknown>;
      const invalid = invalidRefPaths(record, schema);
      if (invalid.length > 0) {
        entry.invalidDocuments++;
        if (entry.invalidSampleIds.length < 10) {
          entry.invalidSampleIds.push(String(doc._id));
        }
        for (const p of invalid) entry.byPath[p].invalid++;
      }

      const { $set, paths: changed } = refUpdatesFor(record, schema);
      if (changed.length === 0) continue;
      entry.documents++;
      if (entry.sampleIds.length < 5) entry.sampleIds.push(String(doc._id));
      for (const p of changed) {
        // refUpdatesFor trả path cấp mảng tài liệu con (vd "items"); gộp vào path con đầu tiên.
        const key = entry.byPath[p]
          ? p
          : paths.find((q) => q.startsWith(`${p}.`));
        if (key) entry.byPath[key].convertible++;
      }

      if (options.apply) {
        ops.push({ updateOne: { filter: { _id: doc._id }, update: { $set } } });
        if (ops.length >= BATCH) {
          await collection.bulkWrite(ops, { ordered: false });
          ops = [];
        }
      }
    }
    if (options.apply && ops.length > 0) {
      await collection.bulkWrite(ops, { ordered: false });
    }

    report.models.push(entry);
    report.totalDocuments += entry.documents;
    report.totalInvalidDocuments += entry.invalidDocuments;
  }
  return report;
}

/** Các field có dữ liệu dạng chuỗi (đổi được hoặc không hợp lệ). */
export function pathsNeedingAttention(report: NormalizeReport) {
  return report.models.flatMap((m) =>
    Object.entries(m.byPath)
      .filter(([, s]) => s.convertible > 0 || s.invalid > 0)
      .map(([p, s]) => ({
        model: m.model,
        collection: m.collection,
        path: p,
        ...s,
      })),
  );
}

export function renderNormalizeMarkdown(report: NormalizeReport): string {
  const lines = [
    `# Chuẩn hoá ObjectId (${report.mode === 'apply' ? 'ĐÃ GHI' : 'CHẠY THỬ, chưa ghi gì'})`,
    '',
    `- Database: \`${report.database}\``,
    `- Thời điểm: ${report.generatedAt}`,
    `- Bản ghi có tham chiếu dạng chuỗi đổi được: **${report.totalDocuments}**`,
    `- Bản ghi có chuỗi KHÔNG hợp lệ (cần người xử lý): **${report.totalInvalidDocuments}**`,
    '',
  ];

  const attention = pathsNeedingAttention(report);
  if (attention.length === 0) {
    lines.push('Không có field nào lưu dạng chuỗi.');
  } else {
    lines.push(
      '## Field cần đổi',
      '',
      '| Model (collection) | Field | Đang là ObjectId | Chuỗi đổi được | Chuỗi không hợp lệ |',
      '|---|---|---|---|---|',
    );
    for (const a of attention) {
      lines.push(
        `| ${a.model} (${a.collection}) | ${a.path} | ${a.objectId} | ${a.convertible} | ${a.invalid} |`,
      );
    }
  }

  const invalidModels = report.models.filter((m) => m.invalidDocuments > 0);
  if (invalidModels.length > 0) {
    lines.push(
      '',
      '## Mã bản ghi có chuỗi không hợp lệ (tối đa 10 mỗi model)',
      '',
    );
    for (const m of invalidModels) {
      lines.push(`- ${m.model}: ${m.invalidSampleIds.join(', ')}`);
    }
  }

  lines.push(
    '',
    '## Toàn bộ field tham chiếu',
    '',
    '| Model | Field | ObjectId | Chuỗi đổi được | Chuỗi không hợp lệ |',
    '|---|---|---|---|---|',
  );
  for (const m of report.models) {
    for (const [p, s] of Object.entries(m.byPath)) {
      lines.push(
        `| ${m.model} | ${p} | ${s.objectId} | ${s.convertible} | ${s.invalid} |`,
      );
    }
  }
  return lines.join('\n');
}

async function main() {
  dotenv.config();
  const argv = process.argv.slice(2);
  const get = (flag: string) => {
    const i = argv.indexOf(flag);
    return i >= 0 ? argv[i + 1] : undefined;
  };
  const apply = argv.includes('--apply');
  const confirm = get('--confirm');
  const only = get('--only')
    ?.split(',')
    .map((s) => s.trim())
    .filter(Boolean);
  const out = get('--out') ?? path.resolve(process.cwd(), 'reports');

  const uri = process.env.MONGODB_URI;
  if (!uri) {
    console.error('Thiếu MONGODB_URI trong .env');
    process.exit(1);
  }
  const connection = await mongoose
    .createConnection(uri, { autoIndex: false, autoCreate: false })
    .asPromise();
  try {
    const dbName = connection.db?.databaseName;
    if (apply && confirm !== dbName) {
      console.error(
        `Ghi thật cần xác nhận tên database: --apply --confirm ${dbName}`,
      );
      process.exit(1);
    }
    console.log(
      `Database: ${dbName} | ${apply ? 'GHI THẬT' : 'CHẠY THỬ (chỉ đọc)'}`,
    );

    const report = await normalizeRefs(connection, { apply, only });
    fs.mkdirSync(out, { recursive: true });
    const base = path.join(
      out,
      `normalize-refs-${report.mode}-${report.generatedAt.replace(/[:.]/g, '-')}`,
    );
    fs.writeFileSync(`${base}.json`, JSON.stringify(report, null, 2));
    fs.writeFileSync(`${base}.md`, renderNormalizeMarkdown(report));

    console.log(
      `Bản ghi đổi được: ${report.totalDocuments} | chuỗi không hợp lệ: ${report.totalInvalidDocuments}`,
    );
    for (const a of pathsNeedingAttention(report)) {
      console.log(
        `  ${a.model}.${a.path}: ObjectId=${a.objectId} chuỗi=${a.convertible} không hợp lệ=${a.invalid}`,
      );
    }
    // Số liệu phiên điều phối cần: doanh thu theo chi nhánh phụ thuộc payments.branchId.
    const payBranch = report.models.find((m) => m.model === 'Payment')?.byPath
      .branchId;
    if (payBranch) {
      console.log(
        `  [payments.branchId] ObjectId=${payBranch.objectId} chuỗi=${payBranch.convertible} không hợp lệ=${payBranch.invalid}`,
      );
    }
    console.log(`Báo cáo: ${base}.md`);
  } finally {
    await connection.close();
  }
}

if (require.main === module) {
  main().catch((error) => {
    console.error(describeScriptError(error, process.env.MONGODB_URI));
    process.exit(1);
  });
}
