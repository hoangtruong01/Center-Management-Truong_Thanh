/**
 * Đổi môn học đang lưu bằng mã của app ("math") sang tên chuẩn ("Toán", xem subject.enum.ts):
 * lớp, buổi học, giáo viên và các bản chụp tên môn ở khoản thu, đơn, giao dịch.
 *
 * Mặc định CHẠY THỬ: chỉ đọc, in tóm tắt và lưu báo cáo JSON, không ghi gì.
 *
 *   npm run build
 *   npm run db:normalize-subjects                                  # chạy thử
 *   npm run db:normalize-subjects -- --out D:/bao-cao
 *   npm run db:normalize-subjects -- --apply --confirm <tên database>
 *
 * - Chỉ đổi đúng các mã trong common/subject-codes.ts. Môn trung tâm tự đặt giữ nguyên, được
 *   liệt kê ở `otherNames` để người xem.
 * - Mỗi bản ghi chỉ được ghi khi môn học vẫn như lúc đọc, nên không đè thay đổi mới.
 * - Chạy lại nhiều lần an toàn. Lớp được đổi trước các bản chụp lấy từ lớp.
 */
import * as dotenv from 'dotenv';
import * as fs from 'fs';
import * as path from 'path';
import mongoose, { Connection } from 'mongoose';
import type { AnyBulkWriteOperation, Document } from 'mongodb';
import { SUBJECT_LIST } from '../common/enums/subject.enum';
import {
  ANY_STORED_CODE,
  subjectName,
  subjectNames,
} from '../common/subject-codes';
import { MODEL_REGISTRY } from './model-registry';
import {
  describeScriptError,
  flagValue,
  parseWriteFlags,
  resolveWriteMode,
  WriteMode,
} from './script-guards';

const COMMAND = 'npm run db:normalize-subjects --';
const BATCH = 500;

/** Trường lưu môn học. `items.classSubject` là mảng các dòng của đơn. */
const TARGETS = [
  { model: 'ClassEntity', field: 'subject' },
  { model: 'Session', field: 'subject' },
  { model: 'User', field: 'subjects' },
  { model: 'ClassPaymentRequest', field: 'classSubject' },
  { model: 'StudentPaymentRequest', field: 'classSubject' },
  { model: 'Order', field: 'items.classSubject' },
  { model: 'Payment', field: 'subjectName' },
] as const;

interface FieldReport {
  collection: string;
  field: string;
  /** Số bản ghi còn lưu mã. */
  documents: number;
  written: number;
  sampleIds: string[];
  /** Tên không có trong danh sách môn chuẩn: không đổi, chỉ để người xem. */
  otherNames: string[];
}

export interface NormalizeSubjectsReport {
  generatedAt: string;
  mode: WriteMode;
  database: string;
  documents: number;
  written: number;
  fields: FieldReport[];
}

const SEPARATOR = ', ';

/** Các cặp [đường dẫn, giá trị cũ, giá trị mới] cần đổi trong một bản ghi. */
function changesIn(
  doc: Document,
  field: string,
): Array<[string, unknown, unknown]> {
  if (field === 'items.classSubject') {
    const items = doc.items as Array<{ classSubject?: string }>;
    return items.flatMap(({ classSubject }, i) =>
      classSubject && subjectName(classSubject) !== classSubject
        ? [[`items.${i}.classSubject`, classSubject, subjectName(classSubject)]]
        : [],
    );
  }
  const value = doc[field] as string | string[];
  return [
    [
      field,
      value,
      Array.isArray(value)
        ? subjectNames(value)
        : subjectNames(value.split(SEPARATOR)).join(SEPARATOR),
    ],
  ];
}

export async function normalizeSubjects(
  connection: Connection,
  options: { apply: boolean },
): Promise<NormalizeSubjectsReport> {
  const report: NormalizeSubjectsReport = {
    generatedAt: new Date().toISOString(),
    mode: options.apply ? 'apply' : 'dry-run',
    database: connection.db?.databaseName ?? '',
    documents: 0,
    written: 0,
    fields: [],
  };

  for (const { model: name, field } of TARGETS) {
    const { schema } = MODEL_REGISTRY.find((m) => m.name === name)!;
    const { collection } =
      connection.models[name] ?? connection.model(name, schema);
    const names = ((await collection.distinct(field)) as unknown[])
      .filter((v): v is string => typeof v === 'string' && v !== '')
      .flatMap((v) => v.split(SEPARATOR));
    const entry: FieldReport = {
      collection: collection.collectionName,
      field,
      documents: 0,
      written: 0,
      sampleIds: [],
      otherNames: subjectNames(names).filter(
        (n) => !(SUBJECT_LIST as string[]).includes(n),
      ),
    };

    let ops: AnyBulkWriteOperation<Document>[] = [];
    const flush = async () => {
      if (ops.length === 0) return;
      const { modifiedCount } = await collection.bulkWrite(ops, {
        ordered: false,
      });
      entry.written += modifiedCount;
      ops = [];
    };
    const cursor = collection.find(
      { [field]: ANY_STORED_CODE },
      { projection: { [field]: 1 } },
    );
    for await (const doc of cursor) {
      entry.documents++;
      if (entry.sampleIds.length < 5) entry.sampleIds.push(String(doc._id));
      if (!options.apply) continue;
      const changes = changesIn(doc, field);
      ops.push({
        updateOne: {
          filter: {
            _id: doc._id,
            ...Object.fromEntries(changes.map(([p, old]) => [p, old])),
          },
          update: {
            $set: Object.fromEntries(changes.map(([p, , next]) => [p, next])),
          },
        },
      });
      if (ops.length >= BATCH) await flush();
    }
    await flush();

    report.fields.push(entry);
    report.documents += entry.documents;
    report.written += entry.written;
  }
  return report;
}

async function main() {
  dotenv.config();
  const argv = process.argv.slice(2);
  const uri = process.env.MONGODB_URI;
  if (!uri) throw new Error('Thiếu MONGODB_URI trong .env');
  const out =
    flagValue(argv, '--out') ?? path.resolve(process.cwd(), 'reports');

  const connection = await mongoose
    .createConnection(uri, { autoIndex: false, autoCreate: false })
    .asPromise();
  try {
    const dbName = connection.db?.databaseName;
    const mode = resolveWriteMode(parseWriteFlags(argv), dbName, COMMAND);
    console.log(
      `Database: ${dbName} | Chế độ: ${mode === 'apply' ? 'GHI THẬT' : 'CHẠY THỬ (chỉ đọc)'}`,
    );
    const report = await normalizeSubjects(connection, {
      apply: mode === 'apply',
    });
    fs.mkdirSync(out, { recursive: true });
    const stamp = report.generatedAt.replace(/[:.]/g, '-');
    const file = path.join(
      out,
      `normalize-subjects-${report.mode}-${stamp}.json`,
    );
    fs.writeFileSync(file, JSON.stringify(report, null, 2));
    for (const f of report.fields) {
      const others = f.otherNames.length
        ? ` | tên khác danh sách chuẩn: ${f.otherNames.join('; ')}`
        : '';
      console.log(
        `  ${f.collection}.${f.field}: còn mã ${f.documents}, đã ghi ${f.written}${others}`,
      );
    }
    console.log(
      `Tổng: còn mã ${report.documents}, đã ghi ${report.written}. Báo cáo: ${file}`,
    );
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
