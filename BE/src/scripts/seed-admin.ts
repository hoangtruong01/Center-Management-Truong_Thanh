/**
 * Tạo TÀI KHOẢN QUẢN TRỊ ĐẦU TIÊN cho database mới (kể cả production). Không tạo dữ liệu demo.
 * Chi nhánh, giáo viên, học sinh... do quản trị viên tạo trên web sau khi đăng nhập.
 *
 *   SEED_ADMIN_EMAIL=quantri@ten-mien.vn npm run seed:admin -- --confirm <tên database>
 *
 * Biến môi trường:
 *   SEED_ADMIN_EMAIL     (bắt buộc) email đăng nhập
 *   SEED_ADMIN_NAME      (tuỳ chọn) tên hiển thị, mặc định "Quản trị viên"
 *   SEED_ADMIN_PASSWORD  (tuỳ chọn) ít nhất 8 ký tự; không đặt thì sinh ngẫu nhiên và in 1 lần
 *
 * Tài khoản tạo ra bắt buộc đổi mật khẩu ở lần đăng nhập đầu (mustChangePassword).
 * Chạy lại an toàn: nếu database đã có quản trị viên thì không tạo thêm.
 */
import * as dotenv from 'dotenv';
import * as bcrypt from 'bcrypt';
import mongoose, { Connection, Model } from 'mongoose';
import { User, UserSchema } from '../users/schemas/user.schema';
import { UserRole } from '../common/enums/role.enum';
import { UserStatus } from '../common/enums/user-status.enum';
import {
  SeedPassword,
  confirmArg,
  describeSeedPassword,
  resolveSeedPassword,
} from './seed-safety';
import { describeScriptError } from './script-guards';

export type SeedAdminResult =
  | { status: 'created'; email: string; seedPassword: SeedPassword }
  | { status: 'admin-exists'; email: string };

export async function seedAdmin(
  connection: Connection,
  options: { email: string; name?: string; env?: NodeJS.ProcessEnv },
): Promise<SeedAdminResult> {
  const email = options.email.trim().toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    throw new Error(`Email không hợp lệ: ${email}`);
  }
  const model: Model<User> =
    (connection.models.User as Model<User>) ??
    connection.model<User>('User', UserSchema);

  const existingAdmin = await model
    .findOne({ role: UserRole.Admin })
    .select('email')
    .lean();
  if (existingAdmin) {
    return { status: 'admin-exists', email: existingAdmin.email };
  }
  const sameEmail = await model.exists({ email });
  if (sameEmail) {
    throw new Error(
      `Email ${email} đã thuộc một tài khoản khác (không phải quản trị). Dùng email khác.`,
    );
  }

  const seedPassword = resolveSeedPassword(
    'SEED_ADMIN_PASSWORD',
    options.env ?? process.env,
  );
  await model.create({
    name: options.name?.trim() || 'Quản trị viên',
    email,
    role: UserRole.Admin,
    status: UserStatus.Active,
    passwordHash: await bcrypt.hash(seedPassword.password, 10),
    mustChangePassword: true,
  });
  return { status: 'created', email, seedPassword };
}

async function main() {
  dotenv.config();
  const uri = process.env.MONGODB_URI;
  if (!uri) {
    console.error('Thiếu MONGODB_URI trong .env');
    process.exit(1);
  }
  const email = process.env.SEED_ADMIN_EMAIL;
  if (!email) {
    console.error(
      'Thiếu SEED_ADMIN_EMAIL (email đăng nhập của quản trị viên).',
    );
    process.exit(1);
  }
  const connection = await mongoose
    .createConnection(uri, { autoIndex: false, autoCreate: false })
    .asPromise();
  try {
    const dbName = connection.db?.databaseName;
    if (confirmArg() !== dbName) {
      console.error(
        `Cần xác nhận tên database: npm run seed:admin -- --confirm ${dbName}`,
      );
      process.exitCode = 1;
      return;
    }
    const result = await seedAdmin(connection, {
      email,
      name: process.env.SEED_ADMIN_NAME,
    });
    if (result.status === 'admin-exists') {
      console.log(
        `Database ${dbName} đã có quản trị viên (${result.email}). Không tạo thêm.`,
      );
      return;
    }
    console.log(
      `Đã tạo quản trị viên ${result.email} trên database ${dbName}.`,
    );
    console.log(
      describeSeedPassword(result.seedPassword, 'SEED_ADMIN_PASSWORD'),
    );
    console.log('Lần đăng nhập đầu sẽ bắt buộc đổi mật khẩu.');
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
