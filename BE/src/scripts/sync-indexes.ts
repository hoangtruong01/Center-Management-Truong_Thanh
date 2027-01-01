/**
 * Tạo index MongoDB theo schema, dùng khi production tắt autoIndex (MONGO_AUTO_INDEX=false).
 *
 *   npm run db:indexes                     # model đổi index ở Đợt 1 (Session, Attendance, Notification, Payment)
 *                                          # Đợt 3 (ClassPaymentRequest, InviteToken), Đợt 4 (ApprovalRequest, User, ClassEntity, Grade, Submission),
 *                                          # Đợt 5 (Notification: danh sách theo con trỏ),
 *                                          # Đợt 6 (User, ClassEntity, Session: danh sách theo trang),
 *                                          # Đợt 7 (RefreshSession: xoá phiên hết hạn)
 *   npm run db:indexes -- --all            # MỌI model (dùng cho database mới, còn trống)
 *   npm run db:indexes -- --check [--all]  # chỉ liệt kê index còn thiếu, không tạo
 *
 * Chạy SAU `npm run attendance:dedupe`, `grades:dedupe`, `submissions:dedupe` (`-- --apply ...`). Nếu dữ liệu còn trùng, script dừng
 * trước khi tạo index và báo rõ collection/khoá nào còn trùng (không tạo lỗi âm thầm).
 * Chỉ tạo index còn thiếu (createIndexes), KHÔNG xoá index đang có trên database.
 */
import * as dotenv from 'dotenv';
import mongoose, { Connection, Model, PipelineStage, Schema } from 'mongoose';
import { MODEL_REGISTRY } from './model-registry';
import {
  SessionSchema,
  MOVED_SLOT_INDEX_NAME,
  SESSION_SLOT_INDEX_NAME,
} from '../sessions/schemas/session.schema';
import {
  AttendanceSchema,
  ATTENDANCE_UNIQUE_INDEX_NAME,
} from '../attendance/schemas/attendance.schema';
import { RefreshSessionSchema } from '../auth/refresh-sessions/refresh-session.schema';
import {
  NotificationSchema,
  NOTIFICATION_DEDUPE_INDEX_NAME,
} from '../notifications/schemas/notification.schema';
import { PaymentSchema } from '../payments/schemas/payment.schema';
import {
  ClassPaymentRequestSchema,
  CLASS_PAYMENT_PERIOD_INDEX_NAME,
} from '../payment-requests/schemas/class-payment-request.schema';
import { InviteTokenSchema } from '../invites/schemas/invite-token.schema';
import { ClassSchema } from '../classes/schemas/class.schema';
import { UserSchema } from '../users/schemas/user.schema';
import {
  ApprovalRequestSchema,
  TRANSFER_CLAIM_INDEX_NAME,
} from '../approvals/schemas/approval-request.schema';
import {
  GradeSchema,
  GRADE_ASSIGNMENT_INDEX_NAME,
  GRADE_SHEET_INDEX_NAME,
} from '../grades/schemas/grade.schema';
import {
  SubmissionSchema,
  SUBMISSION_UNIQUE_INDEX_NAME,
} from '../submissions/schemas/submission.schema';
import { describeScriptError } from './script-guards';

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
      {
        indexName: MOVED_SLOT_INDEX_NAME,
        pipeline: dupPipeline(
          { oldSlotOf: { $exists: true } },
          { oldSlotOf: '$oldSlotOf', startTime: '$startTime' },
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
  // FIN-07: số biên lai không trùng.
  {
    modelName: 'Payment',
    schema: PaymentSchema,
    uniqueChecks: [
      {
        indexName: 'receiptNo_1',
        pipeline: dupPipeline(
          { receiptNo: { $type: 'string' } },
          { receiptNo: '$receiptNo' },
        ),
      },
    ],
  },
  // Đợt 3 (FIN-03): một khoản thu hiệu lực mỗi (lớp, kỳ). Chạy payment-requests:backfill-period trước.
  {
    modelName: 'ClassPaymentRequest',
    schema: ClassPaymentRequestSchema,
    uniqueChecks: [
      {
        indexName: CLASS_PAYMENT_PERIOD_INDEX_NAME,
        pipeline: dupPipeline(
          { activePeriodKey: { $exists: true, $type: 'string' } },
          { classId: '$classId', activePeriodKey: '$activePeriodKey' },
        ),
      },
    ],
  },
  // Đợt 3 (DAT-01): TTL xoá lời mời hết hạn sau 30 ngày.
  { modelName: 'InviteToken', schema: InviteTokenSchema, uniqueChecks: [] },
  // Đợt 4 (ACC-02): index cho hàng duyệt của admin.
  {
    modelName: 'ApprovalRequest',
    schema: ApprovalRequestSchema,
    uniqueChecks: [
      {
        indexName: TRANSFER_CLAIM_INDEX_NAME,
        pipeline: dupPipeline(
          { type: 'class_transfer', status: 'processing' },
          { studentId: '$metadata.studentId' },
        ),
      },
    ],
  },
  // Đợt 4 (DAT-03): index danh sách đã lưu trữ. Đợt 6 (CLS-08): index danh sách theo trang.
  { modelName: 'User', schema: UserSchema, uniqueChecks: [] },
  { modelName: 'ClassEntity', schema: ClassSchema, uniqueChecks: [] },
  // Đợt 7 (DAT-08): TTL xoá phiên đăng nhập đã hết hạn.
  {
    modelName: 'RefreshSession',
    schema: RefreshSessionSchema,
    uniqueChecks: [],
  },
  // Đợt 4 (DAT-05): chạy grades:dedupe và submissions:dedupe trước.
  {
    modelName: 'Grade',
    schema: GradeSchema,
    uniqueChecks: [
      {
        indexName: GRADE_ASSIGNMENT_INDEX_NAME,
        pipeline: dupPipeline(
          { assignmentId: { $type: 'objectId' } },
          { assignmentId: '$assignmentId', studentId: '$studentId' },
        ),
      },
      {
        indexName: GRADE_SHEET_INDEX_NAME,
        pipeline: dupPipeline(
          { gradingSheetId: { $type: 'objectId' } },
          { gradingSheetId: '$gradingSheetId', studentId: '$studentId' },
        ),
      },
    ],
  },
  {
    modelName: 'Submission',
    schema: SubmissionSchema,
    uniqueChecks: [
      {
        indexName: SUBMISSION_UNIQUE_INDEX_NAME,
        pipeline: dupPipeline(
          {},
          { studentId: '$studentId', assignmentId: '$assignmentId' },
        ),
      },
    ],
  },
];

/**
 * Kiểm tra trùng cho unique index của các model chỉ có trong chế độ --all, để script dừng
 * trước và báo rõ khoá trùng thay vì để createIndexes lỗi E11000.
 */
const ALL_MODE_UNIQUE_CHECKS: Record<string, Target['uniqueChecks']> = {
  // BE-02 feedback (G5b-6): mỗi HS 1 đánh giá đã nộp cho (GV, lớp, đợt).
  Feedback: [
    {
      indexName: 'uniq_submitted_feedback',
      pipeline: dupPipeline(
        {
          status: 'submitted',
          classId: { $exists: true },
          evaluationPeriodId: { $exists: true },
        },
        {
          studentId: '$studentId',
          teacherId: '$teacherId',
          classId: '$classId',
          evaluationPeriodId: '$evaluationPeriodId',
        },
      ),
    },
  ],
};

/** Việc cần làm khi một model còn dữ liệu trùng. */
const DUPLICATE_HINTS: Record<string, string> = {
  Feedback:
    'Admin xử lý các đánh giá trùng (giữ 1 bản ghi mỗi nhóm) rồi thử lại.',
  ClassPaymentRequest:
    'Chạy `npm run payment-requests:backfill-period` (báo nhóm trùng) và xử lý tay rồi thử lại.',
  Grade: 'Chạy `npm run grades:dedupe` rồi thử lại.',
  Submission: 'Chạy `npm run submissions:dedupe` rồi thử lại.',
};
const DEFAULT_HINT = 'Chạy `npm run attendance:dedupe` rồi thử lại.';

export interface SyncResult {
  modelName: string;
  missingBefore: string[];
  created: boolean;
  duplicates: Array<{ indexName: string; samples: unknown[] }>;
  error?: string;
}

/**
 * Danh sách model cần đồng bộ index. `all`: thêm mọi model còn lại trong MODEL_REGISTRY
 * (không có bước kiểm tra trùng riêng; nếu trùng, createIndexes báo lỗi cho model đó).
 */
export function indexTargets(all: boolean): Target[] {
  if (!all) return INDEX_TARGETS;
  const known = new Set(INDEX_TARGETS.map((t) => t.modelName));
  const rest = MODEL_REGISTRY.filter((m) => !known.has(m.name)).map(
    (m): Target => ({
      modelName: m.name,
      schema: m.schema,
      uniqueChecks: ALL_MODE_UNIQUE_CHECKS[m.name] ?? [],
    }),
  );
  return [...INDEX_TARGETS, ...rest];
}

export async function syncIndexes(
  connection: Connection,
  options: { checkOnly: boolean; all?: boolean },
): Promise<SyncResult[]> {
  const results: SyncResult[] = [];
  for (const target of indexTargets(options.all === true)) {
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

/**
 * Kết nối của db:indexes. autoCreate:false: --check chỉ đọc, không tạo collection còn thiếu.
 * Khi tạo index thật, createIndexes tự tạo collection nếu cần; model không có index nào thì
 * collection do backend tạo lúc khởi động hoặc lần ghi đầu tiên.
 */
export function openIndexConnection(uri: string): Promise<Connection> {
  return mongoose
    .createConnection(uri, { autoIndex: false, autoCreate: false })
    .asPromise();
}

async function main() {
  dotenv.config();
  const uri = process.env.MONGODB_URI;
  if (!uri) {
    console.error('Thiếu MONGODB_URI trong .env');
    process.exit(1);
  }
  const checkOnly = process.argv.includes('--check');
  const all = process.argv.includes('--all');
  const connection = await openIndexConnection(uri);
  try {
    console.log(
      `Database: ${connection.db?.databaseName} | ${checkOnly ? 'CHỈ KIỂM TRA' : 'TẠO INDEX'} | ${all ? 'mọi model' : 'các model chính (thêm --all để làm mọi model)'}`,
    );
    const results = await syncIndexes(connection, { checkOnly, all });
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
        console.error(`   → ${DUPLICATE_HINTS[r.modelName] ?? DEFAULT_HINT}`);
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
    console.error(describeScriptError(error, process.env.MONGODB_URI));
    process.exit(1);
  });
}
