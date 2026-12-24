import { Connection } from 'mongoose';
import { getConnectionToken } from '@nestjs/mongoose';
import { ConfigService } from '@nestjs/config';
import type { Db } from 'mongodb';
import * as bcrypt from 'bcrypt';
import {
  assertNotProduction,
  describeSeedPassword,
  resolveSeedPassword,
} from './scripts/seed-safety';
import {
  WriteMode,
  assertLocalMongoHost,
  parseWriteFlags,
  describeScriptError,
  resolveWriteMode,
} from './scripts/script-guards';
import {
  createScriptAppContext,
  mongoUriBeforeBoot,
} from './scripts/script-app-context';

/**
 * Tạo dữ liệu demo (3 cơ sở, 4 tài khoản @example.com, 3 lớp, buổi học 7 ngày tới) cho máy dev.
 * Chỉ tạo phần còn thiếu, không xoá gì.
 *   npm run seed                                     # chạy thử: chỉ in sẽ tạo gì
 *   npm run seed -- --apply --confirm <tên database> # ghi thật
 * Không chạy khi NODE_ENV=production. Chỉ chạy trên MongoDB ở máy này (localhost/127.0.0.1);
 * database ở máy khác phải thêm --force-remote.
 */
const SEED_COMMAND = 'npm run seed';
const SEED_ACTION = 'tạo dữ liệu demo';

const DEMO_EMAILS = [
  'admin@example.com',
  'student@example.com',
  'teacher@example.com',
  'parent@example.com',
] as const;

export interface SeedResult {
  mode: WriteMode;
  /** Số cơ sở / lớp / buổi sẽ tạo (chạy thử) hoặc đã tạo (ghi thật). */
  branches: number;
  /** Email tài khoản demo sẽ tạo / đã tạo (chỉ tài khoản demo @example.com). */
  users: string[];
  classes: number;
  sessions: number;
  existing: {
    branches: number;
    classes: number;
    sessions: number;
  };
}

function demoBranches(now: Date) {
  return [
    {
      name: 'Cơ sở 1 - Quận 1',
      address: '123 Nguyễn Huệ, Quận 1, TP.HCM',
      phone: '028-1234-5678',
      email: 'cs1@truongthanh.edu.vn',
      status: 'active',
      createdAt: now,
      updatedAt: now,
    },
    {
      name: 'Cơ sở 2 - Quận 3',
      address: '456 Võ Văn Tần, Quận 3, TP.HCM',
      phone: '028-2345-6789',
      email: 'cs2@truongthanh.edu.vn',
      status: 'active',
      createdAt: now,
      updatedAt: now,
    },
    {
      name: 'Cơ sở 3 - Thủ Đức',
      address: '789 Võ Văn Ngân, Thủ Đức, TP.HCM',
      phone: '028-3456-7890',
      email: 'cs3@truongthanh.edu.vn',
      status: 'active',
      createdAt: now,
      updatedAt: now,
    },
  ];
}

function demoUsers(
  branchId: string | undefined,
  passwordHash: string,
  now: Date,
) {
  return [
    {
      name: 'Admin Trường Thành',
      email: 'admin@example.com',
      phone: '0901234567',
      role: 'admin',
      status: 'active',
      branchId,
      passwordHash,
      createdAt: now,
      updatedAt: now,
    },
    {
      name: 'Nguyễn Văn A (Học sinh)',
      email: 'student@example.com',
      phone: '0901234568',
      role: 'student',
      status: 'active',
      branchId,
      passwordHash,
      studentCode: 'HS0001',
      parentName: 'Lê Văn C (Phụ huynh)',
      parentPhone: '0901234570',
      createdAt: now,
      updatedAt: now,
    },
    {
      name: 'Trần Thị B (Giáo viên)',
      email: 'teacher@example.com',
      phone: '0901234569',
      role: 'teacher',
      status: 'active',
      branchId,
      passwordHash,
      createdAt: now,
      updatedAt: now,
    },
    {
      name: 'Lê Văn C (Phụ huynh)',
      email: 'parent@example.com',
      phone: '0901234570',
      role: 'parent',
      status: 'active',
      branchId,
      passwordHash,
      parentCode: 'PH0001',
      childEmail: 'student@example.com',
      createdAt: now,
      updatedAt: now,
    },
  ];
}

function demoClasses(
  teacherId: string,
  studentIds: string[],
  branchId: string | undefined,
  now: Date,
) {
  return [
    {
      name: 'Toán 12 - Lớp A1',
      description: 'Lớp luyện thi đại học môn Toán',
      teacherId,
      branchId,
      maxStudents: 30,
      status: 'active',
      schedule: [
        { dayOfWeek: '1', startTime: '18:00', endTime: '20:00', room: 'P.101' },
        { dayOfWeek: '3', startTime: '18:00', endTime: '20:00', room: 'P.101' },
        { dayOfWeek: '5', startTime: '18:00', endTime: '20:00', room: 'P.101' },
      ],
      studentIds,
      createdAt: now,
      updatedAt: now,
    },
    {
      name: 'Văn 12 - Lớp B1',
      description: 'Lớp luyện thi đại học môn Văn',
      teacherId,
      branchId,
      maxStudents: 25,
      status: 'active',
      schedule: [
        { dayOfWeek: '2', startTime: '18:00', endTime: '20:00', room: 'P.102' },
        { dayOfWeek: '4', startTime: '18:00', endTime: '20:00', room: 'P.102' },
        { dayOfWeek: '6', startTime: '08:00', endTime: '10:00', room: 'P.102' },
      ],
      studentIds,
      createdAt: now,
      updatedAt: now,
    },
    {
      name: 'Anh Văn Giao Tiếp',
      description: 'Lớp tiếng Anh giao tiếp cơ bản',
      teacherId,
      branchId,
      maxStudents: 20,
      status: 'active',
      schedule: [
        { dayOfWeek: '0', startTime: '09:00', endTime: '11:00', room: 'P.201' },
        { dayOfWeek: '6', startTime: '14:00', endTime: '16:00', room: 'P.201' },
      ],
      studentIds,
      createdAt: now,
      updatedAt: now,
    },
  ];
}

const SESSION_DAYS = 7;

/**
 * Tạo phần dữ liệu demo còn thiếu. Chạy thử (`apply: false`) chỉ đọc và đếm.
 * Ghi thật cần `passwordHash` cho tài khoản demo.
 */
export async function runSeed(
  db: Db,
  options: { apply: boolean; passwordHash?: string; now?: Date },
): Promise<SeedResult> {
  const { apply } = options;
  if (apply && !options.passwordHash) {
    throw new Error('runSeed: ghi thật cần passwordHash');
  }
  const now = options.now ?? new Date();
  const UserModel = db.collection('users');
  const BranchModel = db.collection('branches');
  const ClassModel = db.collection('classes');
  const SessionModel = db.collection('sessions');

  // Create branches
  const existingBranches = await BranchModel.find({}).toArray();
  let branches: any[] = existingBranches;
  let branchesToCreate = 0;
  if (existingBranches.length === 0) {
    const docs = demoBranches(now);
    branchesToCreate = docs.length;
    if (apply) {
      await BranchModel.insertMany(docs);
      branches = await BranchModel.find({}).toArray();
    }
  }
  const branchId: string | undefined = branches[0]?._id.toString();

  // Create demo users (chỉ tài khoản chưa có)
  const usersToCreate: string[] = [];
  for (const user of demoUsers(branchId, options.passwordHash ?? '', now)) {
    const exists = await UserModel.findOne({ email: user.email });
    if (!exists) {
      usersToCreate.push(user.email);
      if (apply) await UserModel.insertOne(user);
    }
  }

  // Get created users for reference
  const teacher = await UserModel.findOne({ email: 'teacher@example.com' });
  const student = await UserModel.findOne({ email: 'student@example.com' });
  const teacherAvailable =
    !!teacher || (!apply && usersToCreate.includes('teacher@example.com'));

  // Create classes
  const existingClasses = await ClassModel.find({}).toArray();
  let classes: any[] = existingClasses;
  let classesToCreate = 0;
  if (existingClasses.length === 0 && teacherAvailable) {
    const docs = demoClasses(
      teacher ? teacher._id.toString() : '',
      student ? [student._id.toString()] : [],
      branchId,
      now,
    );
    classesToCreate = docs.length;
    if (apply) {
      await ClassModel.insertMany(docs);
      classes = await ClassModel.find({}).toArray();
    }
  }
  const classCount = apply
    ? classes.length
    : existingClasses.length + classesToCreate;

  // Create sessions for today and upcoming days
  const existingSessions = await SessionModel.countDocuments({});
  let sessionsToCreate = 0;
  if (existingSessions === 0 && classCount > 0) {
    sessionsToCreate = classCount * SESSION_DAYS;
    if (apply) {
      const today = new Date(now);
      const sessions: any[] = [];
      for (const cls of classes) {
        // Create sessions for the next 7 days
        for (let i = 0; i < SESSION_DAYS; i++) {
          const sessionDate = new Date(today);
          sessionDate.setDate(today.getDate() + i);
          sessions.push({
            classId: cls._id.toString(),
            date: sessionDate,
            startTime: cls.schedule?.[0]?.startTime || '18:00',
            endTime: cls.schedule?.[0]?.endTime || '20:00',
            topic: `Buổi học ngày ${sessionDate.toLocaleDateString('vi-VN')}`,
            status: i === 0 ? 'completed' : 'scheduled',
            createdAt: now,
            updatedAt: now,
          });
        }
      }
      await SessionModel.insertMany(sessions);
    }
  }

  return {
    mode: apply ? 'apply' : 'dry-run',
    branches: branchesToCreate,
    users: usersToCreate,
    classes: classesToCreate,
    sessions: sessionsToCreate,
    existing: {
      branches: existingBranches.length,
      classes: existingClasses.length,
      sessions: existingSessions,
    },
  };
}

export async function seed(argv: string[] = process.argv.slice(2)) {
  // Dữ liệu demo (chi nhánh, tài khoản @example.com): không bao giờ chạy trên production.
  assertNotProduction(SEED_COMMAND);
  const flags = parseWriteFlags(argv);
  // Chặn trước khi kết nối: URI thiếu, còn ${...}, hoặc trỏ máy khác (trừ --force-remote).
  assertLocalMongoHost(SEED_COMMAND, argv, mongoUriBeforeBoot(), SEED_ACTION);
  const seedPassword = flags.apply
    ? resolveSeedPassword('SEED_PASSWORD')
    : undefined;
  // Khởi động không tạo index/collection và không chạy cron (scripts/script-app-context.ts).
  const app = await createScriptAppContext();
  try {
    const connection = app.get<Connection>(getConnectionToken());
    const dbName = connection.db?.databaseName;
    // Kiểm lại bằng đúng URI app vừa dùng để kết nối.
    assertLocalMongoHost(
      SEED_COMMAND,
      argv,
      app.get(ConfigService).get<string>('MONGODB_URI'),
      SEED_ACTION,
    );
    const mode = resolveWriteMode(flags, dbName, `${SEED_COMMAND} --`);
    console.log(
      `🌱 Seed | Database: ${dbName} | Chế độ: ${mode === 'apply' ? 'GHI THẬT' : 'CHẠY THỬ (chỉ đọc)'}`,
    );

    const result = await runSeed(connection.db as unknown as Db, {
      apply: mode === 'apply',
      passwordHash: seedPassword
        ? await bcrypt.hash(seedPassword.password, 10)
        : undefined,
    });
    const verb = mode === 'apply' ? 'Đã tạo' : 'Sẽ tạo';
    console.log(
      `${verb}: ${result.branches} cơ sở (đang có ${result.existing.branches}), ` +
        `${result.users.length}/${DEMO_EMAILS.length} tài khoản demo, ` +
        `${result.classes} lớp (đang có ${result.existing.classes}), ` +
        `${result.sessions} buổi học (đang có ${result.existing.sessions})`,
    );
    for (const email of result.users) console.log(`  - ${email}`);

    if (mode !== 'apply') {
      console.log(
        `\nCHẠY THỬ, chưa ghi gì. Ghi thật: ${SEED_COMMAND} -- --apply --confirm ${dbName}`,
      );
      return;
    }
    console.log('\n🎉 Seed completed!');
    if (seedPassword && result.users.length > 0) {
      console.log('\n📝 Demo accounts (chỉ tài khoản mới tạo ở lần chạy này):');
      console.log(`  ${describeSeedPassword(seedPassword, 'SEED_PASSWORD')}`);
    }
  } finally {
    await app.close();
  }
}

if (require.main === module) {
  seed().catch((err) => {
    console.error(
      '❌ Seed failed:',
      describeScriptError(err, process.env.MONGODB_URI),
    );
    process.exit(1);
  });
}
