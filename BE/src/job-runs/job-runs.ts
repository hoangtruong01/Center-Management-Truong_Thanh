import { Logger } from '@nestjs/common';
import type { Connection } from 'mongoose';

/**
 * Lần chạy gần nhất của mỗi cron, lưu ở collection `job_runs`, để admin biết khi cron ngừng chạy
 * (PLT-07). Mọi @Cron phải chạy qua recordJobRun và có tên ở đây.
 */
export const JOBS = {
  'attendance-scan': {
    name: 'Quét điểm danh, ghi vắng và báo phụ huynh',
    lateAfterMinutes: 60, // 15 phút một lần
  },
  'attendance-remind': {
    name: 'Nhắc giáo viên điểm danh',
    lateAfterMinutes: 30, // 5 phút một lần
  },
  'class-auto-complete': {
    name: 'Đóng lớp đã quá ngày kết thúc',
    lateAfterMinutes: 26 * 60, // mỗi ngày một lần
  },
  'leave-image-cleanup': {
    name: 'Dọn ảnh đơn xin nghỉ chưa gửi',
    lateAfterMinutes: 3 * 60, // mỗi giờ một lần
  },
  'receipt-numbers': {
    name: 'Cấp nốt số biên lai còn thiếu',
    lateAfterMinutes: 60, // 15 phút một lần
  },
  'tuition-reminder': {
    name: 'Nhắc học phí sắp đến hạn và quá hạn',
    lateAfterMinutes: 26 * 60, // mỗi ngày một lần
  },
} as const;

export type JobId = keyof typeof JOBS;
export type JobStatus = 'never' | 'running' | 'success' | 'failed';

interface JobRunDoc {
  _id: JobId;
  /** Lúc BE khởi động lần đầu có cron này. Mốc tính trễ khi cron chưa thành công lần nào. */
  watchedSince: Date;
  status?: Exclude<JobStatus, 'never'>;
  lastStartedAt?: Date;
  lastFinishedAt?: Date | null;
  lastSuccessAt?: Date;
}

/** Một dòng của GET /admin/job-runs. */
export interface JobRun {
  job: JobId;
  name: string;
  status: JobStatus;
  lastStartedAt: Date | null;
  lastFinishedAt: Date | null;
  lastSuccessAt: Date | null;
  lateAfterMinutes: number;
  isLate: boolean;
}

const logger = new Logger('JobRuns');
const jobIds = Object.keys(JOBS) as JobId[];
const runsOf = (connection: Connection) =>
  connection.collection<JobRunDoc>('job_runs');

/** Lỗi chỉ ghi log: không ghi được lần chạy thì cron vẫn phải chạy. */
async function save(
  connection: Connection,
  job: JobId,
  $set?: Partial<JobRunDoc>,
): Promise<void> {
  try {
    await runsOf(connection).updateOne(
      { _id: job },
      { ...($set ? { $set } : {}), $setOnInsert: { watchedSince: new Date() } },
      { upsert: true },
    );
  } catch (error) {
    logger.warn(
      `Không ghi được lần chạy của ${job}: ${(error as Error).message}`,
    );
  }
}

/** Gọi khi BE khởi động. Cron đã được theo dõi từ trước thì giữ nguyên mốc cũ. */
export async function watchJobs(connection: Connection): Promise<void> {
  await Promise.all(jobIds.map((job) => save(connection, job)));
}

/** Chạy một lượt cron và ghi lại bắt đầu, kết thúc, thành công hay lỗi. Lỗi vẫn ném ra ngoài. */
export async function recordJobRun(
  connection: Connection,
  job: JobId,
  run: () => Promise<void>,
): Promise<void> {
  const lastStartedAt = new Date();
  await save(connection, job, {
    status: 'running',
    lastStartedAt,
    lastFinishedAt: null,
  });
  try {
    await run();
  } catch (error) {
    await save(connection, job, {
      status: 'failed',
      lastStartedAt,
      lastFinishedAt: new Date(),
    });
    throw error;
  }
  const finishedAt = new Date();
  await save(connection, job, {
    status: 'success',
    lastStartedAt,
    lastFinishedAt: finishedAt,
    lastSuccessAt: finishedAt,
  });
}

/** Cron đã chạy thành công từ mốc này chưa. */
export async function hasSucceededSince(
  connection: Connection,
  job: JobId,
  since: Date,
): Promise<boolean> {
  const run = await runsOf(connection).findOne({ _id: job });
  return !!run?.lastSuccessAt && run.lastSuccessAt >= since;
}

export async function listJobRuns(
  connection: Connection,
  now: Date,
): Promise<JobRun[]> {
  const docs = await runsOf(connection).find().toArray();
  return jobIds.map((job) => {
    const run = docs.find((doc) => doc._id === job);
    const since = run?.lastSuccessAt ?? run?.watchedSince;
    const { name, lateAfterMinutes } = JOBS[job];
    return {
      job,
      name,
      status: run?.status ?? 'never',
      lastStartedAt: run?.lastStartedAt ?? null,
      lastFinishedAt: run?.lastFinishedAt ?? null,
      lastSuccessAt: run?.lastSuccessAt ?? null,
      lateAfterMinutes,
      // Không có bản ghi nào: cron đang bị tắt (DISABLE_CRON) nên cũng là trễ.
      isLate:
        !since || now.getTime() - since.getTime() > lateAfterMinutes * 60_000,
    };
  });
}
