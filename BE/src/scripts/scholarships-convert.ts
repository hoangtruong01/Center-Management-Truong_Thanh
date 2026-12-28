/**
 * FIN-13: chuyển học bổng kiểu cũ (ba trường trên hồ sơ học sinh) sang bản ghi học bổng riêng, có
 * lịch sử, sửa và gia hạn được. Mức giảm không đổi: không có thời hạn, giữ nguyên phần trăm và loại.
 *
 * Mặc định CHẠY THỬ: chỉ đọc, in tóm tắt và lưu báo cáo JSON, không ghi gì.
 *
 *   npm run build
 *   npm run scholarships:convert                                 # chạy thử
 *   npm run scholarships:convert -- --out D:/bao-cao
 *   npm run scholarships:convert -- --apply --confirm <tên database>
 *
 * Luật:
 * - Chỉ thêm bản ghi, không sửa hồ sơ. Em đã có bản ghi (admin vừa sửa, hoặc lần chạy trước) thì
 *   bỏ qua, nên chạy lại hay chạy lúc đang có người dùng đều được.
 * - Tính cả học sinh đã lưu trữ, để khôi phục lại vẫn còn học bổng.
 * - Phần trăm không phải số nguyên từ 1 đến 100 thì không chuyển, liệt kê trong `invalid`.
 * - BE đọc được cả hai kiểu, nên chưa chạy script thì học phí vẫn giảm đúng.
 */
import * as dotenv from 'dotenv';
import * as fs from 'fs';
import * as path from 'path';
import mongoose from 'mongoose';
import type { Db, Document } from 'mongodb';
import { isDuplicateKeyError } from '../common/mongo/duplicate-key';
import { legacyItems } from '../scholarships/legacy-scholarship';
import {
  type LegacyScholarshipFields,
  hasLegacyScholarship,
} from '../scholarships/scholarship-rules';
import {
  type ScholarshipSettings,
  defaultScholarshipSettings,
} from '../scholarships/schemas/scholarship-settings.schema';
import type { StudentScholarships } from '../scholarships/schemas/student-scholarships.schema';
import {
  describeScriptError,
  flagValue,
  parseWriteFlags,
  resolveWriteMode,
} from './script-guards';

const COMMAND = 'npm run scholarships:convert --';

interface Row {
  studentId: string;
  studentCode?: string;
  percent: unknown;
  /** Mã loại cũ; bỏ trống là hồ sơ không ghi loại. */
  type?: string;
}

export interface ConvertScholarshipsReport {
  generatedAt: string;
  mode: 'dry-run' | 'apply';
  database: string;
  summary: {
    /** Hồ sơ học sinh đang bật học bổng. */
    profiles: number;
    alreadyConverted: number;
    toConvert: number;
    /** Bật học bổng nhưng 0%: không giảm gì, không chuyển. */
    zeroPercent: number;
    invalid: number;
    written: number;
  };
  converted: Row[];
  invalid: Row[];
}

export async function runConvertScholarships(
  db: Db,
  options: { apply: boolean; now?: Date },
): Promise<ConvertScholarshipsReport> {
  const target = db.collection<StudentScholarships>('student_scholarships');
  const [settings, students, savedIds] = await Promise.all([
    db.collection<ScholarshipSettings>('scholarship_settings').findOne(),
    db
      .collection<LegacyScholarshipFields & { studentCode?: string }>('users')
      .find({ role: 'student', hasScholarship: true } as Document)
      .project<LegacyScholarshipFields & { studentCode?: string }>({
        studentCode: 1,
        hasScholarship: 1,
        scholarshipType: 1,
        scholarshipPercent: 1,
        createdAt: 1,
      })
      .sort({ _id: 1 })
      .toArray(),
    target.distinct('_id'),
  ]);
  const saved = new Set(savedIds.map(String));

  const report: ConvertScholarshipsReport = {
    generatedAt: (options.now ?? new Date()).toISOString(),
    mode: options.apply ? 'apply' : 'dry-run',
    database: db.databaseName,
    summary: {
      profiles: students.length,
      alreadyConverted: 0,
      toConvert: 0,
      zeroPercent: 0,
      invalid: 0,
      written: 0,
    },
    converted: [],
    invalid: [],
  };
  const { summary } = report;

  for (const student of students) {
    const percent: unknown = student.scholarshipPercent;
    const row: Row = {
      studentId: String(student._id),
      studentCode: student.studentCode,
      percent,
      type: student.scholarshipType,
    };
    if (saved.has(row.studentId)) {
      summary.alreadyConverted++;
      continue;
    }
    if (!percent) {
      summary.zeroPercent++;
      continue;
    }
    if (
      !hasLegacyScholarship(student) ||
      !Number.isInteger(percent) ||
      student.scholarshipPercent > 100
    ) {
      summary.invalid++;
      report.invalid.push(row);
      continue;
    }
    summary.toConvert++;
    report.converted.push(row);
    if (!options.apply) continue;
    try {
      await target.insertOne({
        _id: student._id,
        rev: 1,
        items: legacyItems(student, settings ?? defaultScholarshipSettings()),
      });
      summary.written++;
    } catch (error) {
      // Admin vừa sửa học bổng của em này qua web: giữ bản của admin.
      if (!isDuplicateKeyError(error)) throw error;
    }
  }
  return report;
}

async function main() {
  dotenv.config();
  const argv = process.argv.slice(2);
  const uri = process.env.MONGODB_URI;
  if (!uri) {
    console.error('Thiếu MONGODB_URI trong .env');
    process.exit(1);
  }
  const out =
    flagValue(argv, '--out') ?? path.resolve(process.cwd(), 'reports');

  const conn = await mongoose
    .createConnection(uri, { autoIndex: false, autoCreate: false })
    .asPromise();
  const db = conn.db as unknown as Db;
  try {
    const mode = resolveWriteMode(
      parseWriteFlags(argv),
      db.databaseName,
      COMMAND,
    );
    console.log(
      `Database: ${db.databaseName} | Chế độ: ${mode === 'apply' ? 'GHI THẬT' : 'CHẠY THỬ (chỉ đọc)'}`,
    );
    const report = await runConvertScholarships(db, {
      apply: mode === 'apply',
    });
    fs.mkdirSync(out, { recursive: true });
    const stamp = report.generatedAt.replace(/[:.]/g, '-');
    const file = path.join(
      out,
      `scholarships-convert-${report.mode}-${stamp}.json`,
    );
    fs.writeFileSync(file, JSON.stringify(report, null, 2));
    console.log('Tóm tắt:', JSON.stringify(report.summary, null, 2));
    if (report.invalid.length) {
      console.log(
        `Có ${report.invalid.length} hồ sơ phần trăm không hợp lệ: không chuyển, xem "invalid" trong báo cáo.`,
      );
    }
    console.log(`Báo cáo chi tiết: ${file}`);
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
