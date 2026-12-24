import { Connection, Types } from 'mongoose';
import { getConnectionToken } from '@nestjs/mongoose';
import type { Db } from 'mongodb';
import {
  WriteMode,
  parseWriteFlags,
  describeScriptError,
  resolveWriteMode,
} from './script-guards';
import { createScriptAppContext } from './script-app-context';

/**
 * Script để fix teacherId trong collection classes
 * Chuyển đổi từ string sang ObjectId
 *
 * Mặc định CHẠY THỬ: chỉ đếm số lớp sẽ đổi, không ghi gì, không in dữ liệu từng lớp.
 *   node dist/scripts/fix-class-teacher-ids.js
 *   node dist/scripts/fix-class-teacher-ids.js --apply --confirm <tên database>   # ghi thật
 * (Việc này nay đã có `npm run db:normalize-refs` làm đầy đủ hơn.)
 */
const COMMAND = 'node dist/scripts/fix-class-teacher-ids.js';

export interface FixClassTeacherIdsResult {
  mode: WriteMode;
  scanned: number;
  /** Số lớp cần đổi (chạy thử) hoặc đã đổi (ghi thật). */
  toFix: number;
  fixed: number;
  byField: { teacherId: number; branchId: number; studentIds: number };
  /** Số giá trị chuỗi không đổi được sang ObjectId (giữ nguyên). */
  invalid: number;
}

export async function runFixClassTeacherIds(
  db: Db,
  options: { apply: boolean },
): Promise<FixClassTeacherIdsResult> {
  const ClassModel = db.collection('classes');
  const result: FixClassTeacherIdsResult = {
    mode: options.apply ? 'apply' : 'dry-run',
    scanned: 0,
    toFix: 0,
    fixed: 0,
    byField: { teacherId: 0, branchId: 0, studentIds: 0 },
    invalid: 0,
  };

  // Tìm tất cả classes có teacherId là string
  const classes = await ClassModel.find({}).toArray();
  result.scanned = classes.length;

  for (const classDoc of classes) {
    const updates: any = {};
    let needsUpdate = false;

    // Fix teacherId
    if (classDoc.teacherId && typeof classDoc.teacherId === 'string') {
      try {
        updates.teacherId = new Types.ObjectId(classDoc.teacherId);
        needsUpdate = true;
        result.byField.teacherId++;
      } catch {
        result.invalid++;
      }
    }

    // Fix branchId
    if (classDoc.branchId && typeof classDoc.branchId === 'string') {
      try {
        updates.branchId = new Types.ObjectId(classDoc.branchId);
        needsUpdate = true;
        result.byField.branchId++;
      } catch {
        result.invalid++;
      }
    }

    // Fix studentIds array
    if (classDoc.studentIds && Array.isArray(classDoc.studentIds)) {
      const fixedStudentIds = classDoc.studentIds.map((sid: any) => {
        if (typeof sid === 'string') {
          try {
            return new Types.ObjectId(sid);
          } catch {
            result.invalid++;
            return sid;
          }
        }
        return sid;
      });

      const hasStringIds = classDoc.studentIds.some(
        (sid: any) => typeof sid === 'string',
      );
      if (hasStringIds) {
        updates.studentIds = fixedStudentIds;
        needsUpdate = true;
        result.byField.studentIds++;
      }
    }

    if (needsUpdate) {
      result.toFix++;
      if (options.apply) {
        await ClassModel.updateOne({ _id: classDoc._id }, { $set: updates });
        result.fixed++;
      }
    }
  }

  return result;
}

export async function fixTeacherIds(argv: string[] = process.argv.slice(2)) {
  const flags = parseWriteFlags(argv);
  // Khởi động không tạo index/collection và không chạy cron, để chạy thử không ghi gì.
  const app = await createScriptAppContext();
  try {
    const connection = app.get<Connection>(getConnectionToken());
    const dbName = connection.db?.databaseName;
    const mode = resolveWriteMode(flags, dbName, COMMAND);

    console.log(
      `🔧 teacherId fix migration | Database: ${dbName} | Chế độ: ${mode === 'apply' ? 'GHI THẬT' : 'CHẠY THỬ (chỉ đọc)'}\n`,
    );
    const result = await runFixClassTeacherIds(connection.db as unknown as Db, {
      apply: mode === 'apply',
    });
    console.log(
      `Lớp đã quét: ${result.scanned} | cần đổi: ${result.toFix} (teacherId ${result.byField.teacherId}, branchId ${result.byField.branchId}, studentIds ${result.byField.studentIds}) | chuỗi không hợp lệ: ${result.invalid}`,
    );
    if (mode === 'apply') {
      console.log(
        `\n✅ Migration complete! Fixed ${result.fixed}/${result.scanned} classes`,
      );
    } else {
      console.log(
        `\nCHẠY THỬ, chưa ghi gì. Ghi thật: ${COMMAND} --apply --confirm ${dbName}`,
      );
    }
  } finally {
    await app.close();
  }
}

if (require.main === module) {
  fixTeacherIds()
    .then(() => process.exit(0))
    .catch((err) => {
      console.error(
        'Migration failed:',
        describeScriptError(err, process.env.MONGODB_URI),
      );
      process.exit(1);
    });
}
