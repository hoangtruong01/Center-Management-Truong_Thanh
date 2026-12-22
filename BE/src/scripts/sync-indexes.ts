/**
 * Tạo index MongoDB theo schema, dùng khi production tắt autoIndex (MONGO_AUTO_INDEX=false).
 *
 *   npm run db:indexes             # kiểm tra trùng rồi tạo index còn thiếu
 *   npm run db:indexes -- --check  # chỉ liệt kê index còn thiếu, không tạo
 *
 * Chạy SAU `npm run attendance:dedupe -- --apply ...`. Nếu dữ liệu còn trùng, script dừng
 * trước khi tạo index và báo rõ collection/khoá nào còn trùng (không tạo lỗi âm thầm).
 * Chỉ tạo index còn thiếu (createIndexes), KHÔNG xoá index đang có trên database.
 */
import * as dotenv from 'dotenv';
import mongoose, { Connection, Model, PipelineStage, Schema } from 'mongoose';
import {
  SessionSchema,
  SESSION_SLOT_INDEX_NAME,
} from '../sessions/schemas/session.schema';
import {
  AttendanceSchema,
  ATTENDANCE_UNIQUE_INDEX_NAME,
} from '../attendance/schemas/attendance.schema';
import {
  NotificationSchema,
  NOTIFICATION_DEDUPE_INDEX_NAME,
} from '../notifications/schemas/notification.schema';
import { PaymentSchema } from '../payments/schemas/payment.schema';

type Target = {
  modelName: string;
  schema: Schema;
  /** Kiểm tra trùng cho từng unique index trước khi tạo. */
  uniqueChecks: Array<{ indexName: string; pipeline: PipelineStage[] }>;
};

const dupPipeline = (
  match: Record<string, unknown>,
  keys: Record<string, string>,
): PipelineStage[] => [
  { $match: match },
  { $group: { _id: keys, count: { $sum: 1 } } },
  { $match: { count: { $gt: 1 } } },
  { $limit: 20 },
];

export const INDEX_TARGETS: Target[] = [
  {
    modelName: 'Session',
    schema: SessionSchema,
    uniqueChecks: [
      {
        indexName: SESSION_SLOT_INDEX_NAME,
        pipeline: dupPipeline(
          {
            isActive: true,
            type: 'regular',
            classId: { $exists: true },
            dateKey: { $exists: true },
            slotKey: { $exists: true },
          },
          { classId: '$classId', dateKey: '$dateKey', slotKey: '$slotKey' },
        ),
      },
    ],
  },
  {
    modelName: 'Attendance',
    schema: AttendanceSchema,
    uniqueChecks: [
      {
        indexName: ATTENDANCE_UNIQUE_INDEX_NAME,
        pipeline: dupPipeline(
          {},
          { sessionId: '$sessionId', studentId: '$studentId' },
        ),
      },
    ],
  },
  {
    modelName: 'Notification',
    schema: NotificationSchema,
    uniqueChecks: [
      {
        indexName: NOTIFICATION_DEDUPE_INDEX_NAME,
        pipeline: dupPipeline(
          { dedupeKey: { $exists: true } },
          { userId: '$userId', dedupeKey: '$dedupeKey' },
        ),
      },
    ],
  },
  // Index của tab Bảo mật (SEC-01): { requestIds: 1, status: 1 } và các index khác của Payment.
  { modelName: 'Payment', schema: PaymentSchema, uniqueChecks: [] },
];

export interface SyncResult {
  modelName: string;
  missingBefore: string[];
  created: boolean;
  duplicates: Array<{ indexName: string; samples: unknown[] }>;
  error?: string;
}

export async function syncIndexes(
  connection: Connection,
  options: { checkOnly: boolean },
): Promise<SyncResult[]> {
  const results: SyncResult[] = [];
  for (const target of INDEX_TARGETS) {
    const model: Model<unknown> =
      (connection.models[target.modelName] as Model<unknown>) ??
      connection.model(target.modelName, target.schema);

    const diff = await model.diffIndexes();
    const result: SyncResult = {
      modelName: target.modelName,
      missingBefore: diff.toCreate.map((spec) =>
        typeof spec === 'object' && spec && 'name' in spec
          ? String((spec as { name?: string }).name)
          : JSON.stringify(spec),
      ),
      created: false,
      duplicates: [],
    };

    for (const check of target.uniqueChecks) {
      const samples = await model.aggregate(check.pipeline).exec();
      if (samples.length > 0) {
        result.duplicates.push({ indexName: check.indexName, samples });
      }
    }

    if (
      !options.checkOnly &&
      result.duplicates.length === 0 &&
      diff.toCreate.length > 0
    ) {
      try {
        await model.createIndexes();
        result.created = true;
      } catch (error) {
        // Không dừng cả script vì lỗi của 1 collection; báo rõ để xử lý.
        result.error = error instanceof Error ? error.message : String(error);
      }
    }
    results.push(result);
  }
  return results;
}

async function main() {
  dotenv.config();
  const uri = process.env.MONGODB_URI;
  if (!uri) {
    console.error('Thiếu MONGODB_URI trong .env');
    process.exit(1);
  }
  const checkOnly = process.argv.includes('--check');
  const connection = await mongoose
    .createConnection(uri, { autoIndex: false })
    .asPromise();
  try {
    console.log(
      `Database: ${connection.db?.databaseName} | ${checkOnly ? 'CHỈ KIỂM TRA' : 'TẠO INDEX'}`,
    );
    const results = await syncIndexes(connection, { checkOnly });
    let failed = false;
    for (const r of results) {
      if (r.duplicates.length > 0) {
        failed = true;
        console.error(`✖ ${r.modelName}: còn dữ liệu trùng, KHÔNG tạo index.`);
        for (const d of r.duplicates) {
          console.error(
            `   ${d.indexName}: ${d.samples.length}+ nhóm trùng, ví dụ:`,
            JSON.stringify(d.samples.slice(0, 3)),
          );
        }
        console.error('   → Chạy `npm run attendance:dedupe` rồi thử lại.');
        continue;
      }
      if (r.error) {
        failed = true;
        console.error(`✖ ${r.modelName}: tạo index lỗi: ${r.error}`);
      } else if (r.missingBefore.length === 0) {
        console.log(`✓ ${r.modelName}: đủ index.`);
      } else if (r.created) {
        console.log(`✓ ${r.modelName}: đã tạo ${r.missingBefore.join(', ')}`);
      } else {
        console.log(
          `• ${r.modelName}: còn thiếu ${r.missingBefore.join(', ')}`,
        );
      }
    }
    if (failed) process.exit(1);
  } finally {
    await connection.close();
  }
}

if (require.main === module) {
  main().catch((error) => {
    console.error(error);
    process.exit(1);
  });
}
