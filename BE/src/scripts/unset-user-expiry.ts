/**
 * DAT-12: gỡ trường `expiresAt` (hạn 5 năm) khỏi users. Hệ thống không còn ghi hay dùng trường này.
 *
 * Mặc định CHẠY THỬ: chỉ đếm, không ghi gì.
 *
 *   npm run build
 *   npm run users:unset-expiry                                      # chạy thử
 *   npm run users:unset-expiry -- --apply --confirm <tên database>
 *
 * Không xoá tài khoản nào, không đổi trường khác. Không cần giữ bản sao: giá trị cũ luôn bằng
 * ngày tạo cộng 5 năm.
 */
import * as dotenv from 'dotenv';
import mongoose from 'mongoose';
import { Db } from 'mongodb';
import {
  WriteMode,
  describeScriptError,
  parseWriteFlags,
  resolveWriteMode,
} from './script-guards';

export async function runUnsetUserExpiry(
  db: Db,
  mode: WriteMode,
): Promise<{ users: number; withExpiry: number; updated: number }> {
  const col = db.collection('users');
  const filter = { expiresAt: { $exists: true } };
  const users = await col.countDocuments();
  const withExpiry = await col.countDocuments(filter);
  let updated = 0;
  if (mode === 'apply') {
    const res = await col.updateMany(filter, { $unset: { expiresAt: '' } });
    updated = res.modifiedCount;
  }
  return { users, withExpiry, updated };
}

async function main() {
  dotenv.config();
  const uri = process.env.MONGODB_URI;
  if (!uri) throw new Error('Thiếu MONGODB_URI trong .env');
  const conn = await mongoose
    .createConnection(uri, { autoIndex: false, autoCreate: false })
    .asPromise();
  const db = conn.db as unknown as Db;
  try {
    const mode = resolveWriteMode(
      parseWriteFlags(process.argv.slice(2)),
      db.databaseName,
      'npm run users:unset-expiry --',
    );
    console.log(
      `Database: ${db.databaseName} | Chế độ: ${mode === 'apply' ? 'GHI THẬT' : 'CHẠY THỬ (chỉ đọc)'}`,
    );
    const res = await runUnsetUserExpiry(db, mode);
    console.log(
      `Tổng ${res.users} tài khoản, ${res.withExpiry} còn trường expiresAt, đã gỡ ${res.updated}.`,
    );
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
