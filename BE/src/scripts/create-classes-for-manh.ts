import { Connection, Types } from 'mongoose';
import { getConnectionToken } from '@nestjs/mongoose';
import type { Db } from 'mongodb';
import { assertNotProduction } from './seed-safety';
import {
  WriteMode,
  parseWriteFlags,
  describeScriptError,
  resolveWriteMode,
} from './script-guards';
import { createScriptAppContext } from './script-app-context';

/**
 * Script để tạo lớp demo cho giáo viên "mạnh"
 *
 * Dữ liệu demo: không chạy khi NODE_ENV=production.
 * Mặc định CHẠY THỬ: chỉ đếm số lớp sẽ tạo, không ghi gì, không in thông tin giáo viên.
 *   node dist/scripts/create-classes-for-manh.js
 *   node dist/scripts/create-classes-for-manh.js --apply --confirm <tên database>   # ghi thật
 */
const COMMAND = 'node dist/scripts/create-classes-for-manh.js';

export interface CreateClassesForManhResult {
  mode: WriteMode;
  teacherFound: boolean;
  branchFound: boolean;
  /** Số lớp chưa có, sẽ tạo (chạy thử) hoặc đã tạo (ghi thật). */
  toCreate: number;
  created: number;
  alreadyExists: number;
  /** Số lớp của giáo viên sau khi chạy. */
  teacherClasses: number;
}

export async function runCreateClassesForManh(
  db: Db,
  options: { apply: boolean; now?: Date },
): Promise<CreateClassesForManhResult> {
  const UserModel = db.collection('users');
  const ClassModel = db.collection('classes');
  const BranchModel = db.collection('branches');
  const result: CreateClassesForManhResult = {
    mode: options.apply ? 'apply' : 'dry-run',
    teacherFound: false,
    branchFound: false,
    toCreate: 0,
    created: 0,
    alreadyExists: 0,
    teacherClasses: 0,
  };

  // Tìm giáo viên mạnh
  const manh = await UserModel.findOne({ email: 'manh@gmail.com' });
  if (!manh) return result;
  result.teacherFound = true;

  // Tìm branch đầu tiên
  const branch = await BranchModel.findOne({});
  if (!branch) return result;
  result.branchFound = true;

  const now = options.now ?? new Date();

  // Tạo 2 lớp cho mạnh
  const classesToCreate = [
    {
      name: 'Toán - Lớp 10',
      subject: 'Toán',
      grade: '10',
      description: 'Lớp Toán 10 do thầy Mạnh phụ trách',
      teacherId: new Types.ObjectId(manh._id),
      branchId: new Types.ObjectId(branch._id),
      maxStudents: 30,
      status: 'active',
      schedule: [
        { dayOfWeek: 1, startTime: '18:00', endTime: '20:00', room: 'P.201' },
        { dayOfWeek: 3, startTime: '18:00', endTime: '20:00', room: 'P.201' },
        { dayOfWeek: 5, startTime: '18:00', endTime: '20:00', room: 'P.201' },
      ],
      studentIds: [],
      createdAt: now,
      updatedAt: now,
    },
    {
      name: 'Toán - Lớp 11',
      subject: 'Toán',
      grade: '11',
      description: 'Lớp Toán 11 do thầy Mạnh phụ trách',
      teacherId: new Types.ObjectId(manh._id),
      branchId: new Types.ObjectId(branch._id),
      maxStudents: 30,
      status: 'active',
      schedule: [
        { dayOfWeek: 2, startTime: '18:00', endTime: '20:00', room: 'P.202' },
        { dayOfWeek: 4, startTime: '18:00', endTime: '20:00', room: 'P.202' },
        { dayOfWeek: 6, startTime: '08:00', endTime: '10:00', room: 'P.202' },
      ],
      studentIds: [],
      createdAt: now,
      updatedAt: now,
    },
  ];

  for (const classData of classesToCreate) {
    // Check if class already exists
    const existing = await ClassModel.findOne({
      name: classData.name,
      teacherId: classData.teacherId,
    });

    if (existing) {
      result.alreadyExists++;
    } else {
      result.toCreate++;
      if (options.apply) {
        await ClassModel.insertOne(classData);
        result.created++;
      }
    }
  }

  // Verify
  result.teacherClasses = await ClassModel.countDocuments({
    teacherId: new Types.ObjectId(manh._id),
  });
  return result;
}

export async function createClassesForManh(
  argv: string[] = process.argv.slice(2),
) {
  assertNotProduction(COMMAND);
  const flags = parseWriteFlags(argv);
  // Khởi động không tạo index/collection và không chạy cron, để chạy thử không ghi gì.
  const app = await createScriptAppContext();
  try {
    const connection = app.get<Connection>(getConnectionToken());
    const dbName = connection.db?.databaseName;
    const mode = resolveWriteMode(flags, dbName, COMMAND);

    console.log(
      `🔧 Demo classes for teacher "mạnh" | Database: ${dbName} | Chế độ: ${mode === 'apply' ? 'GHI THẬT' : 'CHẠY THỬ (chỉ đọc)'}\n`,
    );
    const result = await runCreateClassesForManh(
      connection.db as unknown as Db,
      { apply: mode === 'apply' },
    );
    if (!result.teacherFound) {
      console.log('❌ Teacher "mạnh" not found!');
      return;
    }
    if (!result.branchFound) {
      console.log('❌ No branch found!');
      return;
    }
    console.log(
      `Lớp đã có: ${result.alreadyExists} | ${mode === 'apply' ? `đã tạo: ${result.created}` : `sẽ tạo: ${result.toCreate}`} | giáo viên hiện có ${result.teacherClasses} lớp`,
    );
    if (mode !== 'apply') {
      console.log(
        `\nCHẠY THỬ, chưa ghi gì. Ghi thật: ${COMMAND} --apply --confirm ${dbName}`,
      );
    }
  } finally {
    await app.close();
  }
}

if (require.main === module) {
  createClassesForManh()
    .then(() => process.exit(0))
    .catch((err) => {
      console.error(
        'Failed:',
        describeScriptError(err, process.env.MONGODB_URI),
      );
      process.exit(1);
    });
}
