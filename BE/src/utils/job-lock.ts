import { hostname } from 'os';
import type { Connection } from 'mongoose';
import { isDuplicateKeyError } from './mongo-errors';

/**
 * Khoá có thời hạn (lease) cho tác vụ định kỳ, lưu ở collection `job_locks`.
 * Khi chạy nhiều instance BE, chỉ một instance giữ khoá tại một thời điểm.
 * Nếu instance giữ khoá chết giữa chừng, khoá tự hết hạn sau ttlMs.
 */
interface JobLockDoc {
  _id: string;
  owner: string;
  lockedAt: Date;
  lockedUntil: Date;
}

const COLLECTION = 'job_locks';

export const jobLockOwner = () => `${hostname()}:${process.pid}`;

export async function acquireJobLock(
  connection: Connection,
  name: string,
  ttlMs: number,
  owner: string = jobLockOwner(),
): Promise<boolean> {
  const now = new Date();
  try {
    await connection.collection<JobLockDoc>(COLLECTION).findOneAndUpdate(
      { _id: name, lockedUntil: { $lte: now } },
      {
        $set: {
          owner,
          lockedAt: now,
          lockedUntil: new Date(now.getTime() + ttlMs),
        },
      },
      { upsert: true },
    );
    return true;
  } catch (error) {
    // Khoá đang được giữ: upsert đụng _id đã tồn tại.
    if (isDuplicateKeyError(error)) return false;
    throw error;
  }
}

export async function releaseJobLock(
  connection: Connection,
  name: string,
  owner: string = jobLockOwner(),
): Promise<void> {
  await connection
    .collection<JobLockDoc>(COLLECTION)
    .updateOne({ _id: name, owner }, { $set: { lockedUntil: new Date(0) } });
}

/** Chạy fn nếu lấy được khoá; trả về false nếu instance khác đang chạy. */
export async function runWithJobLock(
  connection: Connection,
  name: string,
  ttlMs: number,
  fn: () => Promise<void>,
): Promise<boolean> {
  const owner = `${jobLockOwner()}:${Math.random().toString(36).slice(2, 8)}`;
  if (!(await acquireJobLock(connection, name, ttlMs, owner))) return false;
  try {
    await fn();
  } finally {
    await releaseJobLock(connection, name, owner);
  }
  return true;
}
