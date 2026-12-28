/**
 * Liệt kê file bài nộp mồ côi / treo trong SUBMISSION_FILES_DIR. CHỈ ĐỌC, không có chế độ xoá.
 *
 *   npm run build && npm run submissions:orphans                  # tóm tắt + tối đa 200 dòng mỗi nhóm
 *   npm run submissions:orphans -- --limit 1000                   # in nhiều hơn
 *   npm run submissions:orphans -- --out ./reports/sub-orphans.json  # báo cáo đầy đủ (JSON)
 *   npm run submissions:orphans -- --dir D:/data/submissions      # quét thư mục khác
 *   npm run submissions:orphans -- --older-than-days 60           # ngưỡng "treo" (mặc định 30)
 *
 * Các nhóm:
 *  A. diskOrphans: file trên đĩa không có bản ghi nào (process chết giữa ghi file và lưu DB,
 *     hoặc xoá file lỗi).
 *  B. missingFiles: bản ghi trỏ tới file không còn trên đĩa (tải về sẽ 404).
 *  C. stalePending: bản ghi chưa gắn bài nộp, không bài nộp nào trỏ tới, và có lý do:
 *     assignment-missing (bài tập đã xoá), owner-missing (tài khoản đã xoá),
 *     older-than-days (tải lên quá N ngày mà chưa nộp).
 *  D. halfSubmitted: bản ghi chưa có submissionId nhưng fileUrls của 1 bài nộp ĐÃ trỏ tới
 *     (process chết giữa lưu bài nộp và gắn file). KHÔNG phải rác; cần sửa tay.
 *  Thêm: số file ĐÃ NỘP của tài khoản không còn (chỉ đếm, không liệt kê).
 *
 * Không in tên file gốc của HS (có thể chứa họ tên), chỉ id và tên lưu trên đĩa.
 * Chủ dự án tự quyết xoá hay giữ. Nên sao lưu trước khi xoá tay.
 */
import * as dotenv from 'dotenv';
import * as fs from 'fs';
import * as path from 'path';
import mongoose, { Connection, Schema } from 'mongoose';
import {
  SUBMISSION_FILE_REF,
  SubmissionFileSchema,
} from '../submissions/schemas/submission-file.schema';
import { SubmissionSchema } from '../submissions/schemas/submission.schema';
import { submissionFilesDir } from '../submissions/submission-files.service';
import { describeScriptError } from './script-guards';

export const DEFAULT_OLDER_THAN_DAYS = 30;
const DAY_MS = 24 * 3600 * 1000;

export type StaleReason = 'assignment-missing' | 'owner-missing' | 'older-than-days';

export interface SubmissionOrphansReport {
  generatedAt: string;
  database: string;
  dir: string;
  exists: boolean;
  olderThanDays: number;
  totals: { files: number; bytes: number; records: number; pendingRecords: number };
  diskOrphans: {
    count: number;
    bytes: number;
    items: Array<{ name: string; bytes: number; modifiedAt: string }>;
  };
  missingFiles: {
    count: number;
    items: Array<{ fileId: string; storedName: string; submitted: boolean }>;
  };
  stalePending: {
    count: number;
    bytes: number;
    items: Array<{
      fileId: string;
      storedName: string;
      bytes: number;
      createdAt: string | null;
      reasons: StaleReason[];
    }>;
  };
  halfSubmitted: {
    count: number;
    items: Array<{ fileId: string; storedName: string; submissionId: string }>;
  };
  /** File đã gắn bài nộp nhưng tài khoản HS không còn. Chỉ đếm. */
  submittedFilesOfDeletedOwners: number;
}

type FileRow = {
  _id: unknown;
  ownerId?: unknown;
  assignmentId?: unknown;
  submissionId?: unknown;
  storedName?: string;
  size?: number;
  createdAt?: Date;
};

function scanDir(dir: string): Array<{ name: string; stat: fs.Stats }> {
  if (!fs.existsSync(dir)) return [];
  return fs
    .readdirSync(dir, { withFileTypes: true })
    .filter((e) => e.isFile())
    .map((e) => ({ name: e.name, stat: fs.statSync(path.join(dir, e.name)) }));
}

/** Model chỉ để đọc; dùng lại nếu connection đã có. */
function readModel(connection: Connection, name: string, schema: Schema) {
  return connection.models[name] ?? connection.model(name, schema);
}

const idStr = (v: unknown) => (v === null || v === undefined ? '' : String(v));

/** Chỉ đọc: chỉ gọi find/distinct trên DB và đọc danh sách file. */
export async function findSubmissionOrphans(
  connection: Connection,
  dir: string = submissionFilesDir(),
  olderThanDays: number = DEFAULT_OLDER_THAN_DAYS,
  now: Date = new Date(),
): Promise<SubmissionOrphansReport> {
  const fileModel = readModel(connection, 'SubmissionFile', SubmissionFileSchema);
  const submissionModel = readModel(connection, 'Submission', SubmissionSchema);
  // Chỉ cần biết _id còn hay không: đọc thẳng collection (tên mặc định của model Assignment, User).
  const assignmentCol = connection.collection('assignments');
  const userCol = connection.collection('users');

  const records = await fileModel
    .find({}, { ownerId: 1, assignmentId: 1, submissionId: 1, storedName: 1, size: 1, createdAt: 1 })
    .lean<FileRow[]>()
    .exec();

  const resolvedDir = path.resolve(dir);
  const files = scanDir(resolvedDir);
  const onDisk = new Set(files.map((f) => f.name));
  const byStoredName = new Set(records.map((r) => r.storedName ?? ''));

  // A. File trên đĩa không có bản ghi
  const diskOrphanItems = files
    .filter((f) => !byStoredName.has(f.name))
    .map((f) => ({ name: f.name, bytes: f.stat.size, modifiedAt: f.stat.mtime.toISOString() }))
    .sort((a, b) => a.modifiedAt.localeCompare(b.modifiedAt));

  // B. Bản ghi mất file
  const missingItems = records
    .filter((r) => !r.storedName || !onDisk.has(r.storedName))
    .map((r) => ({
      fileId: idStr(r._id),
      storedName: r.storedName ?? '',
      submitted: !!r.submissionId,
    }));

  // File được bài nộp trỏ tới qua fileUrls / fileUrl (kể cả khi bản ghi chưa có submissionId).
  const submissions = await submissionModel
    .find(
      { $or: [{ fileUrls: { $regex: '^/submissions/files/' } }, { fileUrl: { $regex: '^/submissions/files/' } }] },
      { fileUrls: 1, fileUrl: 1 },
    )
    .lean<Array<{ _id: unknown; fileUrls?: string[]; fileUrl?: string }>>()
    .exec();
  const referencedBy = new Map<string, string>();
  for (const s of submissions) {
    for (const url of [...(s.fileUrls ?? []), ...(s.fileUrl ? [s.fileUrl] : [])]) {
      const id = SUBMISSION_FILE_REF.exec(url)?.[1]?.toLowerCase();
      if (id && !referencedBy.has(id)) referencedBy.set(id, idStr(s._id));
    }
  }

  // Bài tập và tài khoản còn tồn tại
  const assignmentIds = [...new Set(records.map((r) => r.assignmentId).filter(Boolean))];
  const ownerIds = [...new Set(records.map((r) => r.ownerId).filter(Boolean))];
  const existingAssignments = new Set(
    (await assignmentCol.find({ _id: { $in: assignmentIds as never[] } }, { projection: { _id: 1 } }).toArray()).map(
      (d) => idStr(d._id),
    ),
  );
  const existingOwners = new Set(
    (await userCol.find({ _id: { $in: ownerIds as never[] } }, { projection: { _id: 1 } }).toArray()).map((d) =>
      idStr(d._id),
    ),
  );

  const cutoff = now.getTime() - olderThanDays * DAY_MS;
  const pending = records.filter((r) => !r.submissionId);
  const halfItems: SubmissionOrphansReport['halfSubmitted']['items'] = [];
  const staleItems: SubmissionOrphansReport['stalePending']['items'] = [];
  for (const r of pending) {
    const fileId = idStr(r._id).toLowerCase();
    const submissionId = referencedBy.get(fileId);
    if (submissionId) {
      halfItems.push({ fileId, storedName: r.storedName ?? '', submissionId });
      continue;
    }
    const reasons: StaleReason[] = [];
    if (!existingAssignments.has(idStr(r.assignmentId))) reasons.push('assignment-missing');
    if (!existingOwners.has(idStr(r.ownerId))) reasons.push('owner-missing');
    const created = r.createdAt ? new Date(r.createdAt) : null;
    if (!created || created.getTime() < cutoff) reasons.push('older-than-days');
    if (reasons.length === 0) continue;
    staleItems.push({
      fileId,
      storedName: r.storedName ?? '',
      bytes: r.size ?? 0,
      createdAt: created ? created.toISOString() : null,
      reasons,
    });
  }
  staleItems.sort((a, b) => (a.createdAt ?? '').localeCompare(b.createdAt ?? ''));

  const submittedFilesOfDeletedOwners = records.filter(
    (r) => !!r.submissionId && !existingOwners.has(idStr(r.ownerId)),
  ).length;

  return {
    generatedAt: now.toISOString(),
    database: connection.db?.databaseName ?? '',
    dir: resolvedDir,
    exists: fs.existsSync(resolvedDir),
    olderThanDays,
    totals: {
      files: files.length,
      bytes: files.reduce((s, f) => s + f.stat.size, 0),
      records: records.length,
      pendingRecords: pending.length,
    },
    diskOrphans: {
      count: diskOrphanItems.length,
      bytes: diskOrphanItems.reduce((s, f) => s + f.bytes, 0),
      items: diskOrphanItems,
    },
    missingFiles: { count: missingItems.length, items: missingItems },
    stalePending: {
      count: staleItems.length,
      bytes: staleItems.reduce((s, f) => s + f.bytes, 0),
      items: staleItems,
    },
    halfSubmitted: { count: halfItems.length, items: halfItems },
    submittedFilesOfDeletedOwners,
  };
}

/** Chép từ document-orphans (không import để script này không kéo module tài liệu). */
export function formatBytes(bytes: number): string {
  const units = ['B', 'KB', 'MB', 'GB'];
  let v = bytes;
  let i = 0;
  while (v >= 1024 && i < units.length - 1) {
    v /= 1024;
    i++;
  }
  return `${i === 0 ? v : v.toFixed(1)} ${units[i]}`;
}

function argValue(name: string): string | undefined {
  const i = process.argv.indexOf(name);
  return i >= 0 ? process.argv[i + 1] : undefined;
}

async function main() {
  dotenv.config();
  const uri = process.env.MONGODB_URI;
  if (!uri) {
    console.error('Thiếu MONGODB_URI trong .env');
    process.exit(1);
  }
  const limit = Number(argValue('--limit') ?? 200);
  const out = argValue('--out');
  const dir = argValue('--dir') ?? submissionFilesDir();
  const olderRaw = argValue('--older-than-days');
  const olderThanDays = olderRaw === undefined ? DEFAULT_OLDER_THAN_DAYS : Number(olderRaw);
  if (!Number.isFinite(olderThanDays) || olderThanDays < 0) {
    console.error('--older-than-days phải là số ngày >= 0');
    process.exit(1);
  }

  const connection = await mongoose
    .createConnection(uri, { autoIndex: false, autoCreate: false })
    .asPromise();
  try {
    const r = await findSubmissionOrphans(connection, dir, olderThanDays);
    console.log(`Database: ${r.database} | CHỈ ĐỌC`);
    console.log(`Thư mục: ${r.dir}${r.exists ? '' : ' (KHÔNG có thư mục)'}`);
    console.log(
      `Tổng: ${r.totals.files} file, ${formatBytes(r.totals.bytes)} | bản ghi: ${r.totals.records} (chưa nộp: ${r.totals.pendingRecords})`,
    );

    const section = <T>(title: string, items: T[], line: (x: T) => string) => {
      console.log(`\n${title}: ${items.length}`);
      for (const x of items.slice(0, limit)) console.log(`  - ${line(x)}`);
      if (items.length > limit) {
        console.log(`  ... còn ${items.length - limit}, dùng --limit hoặc --out để xem hết.`);
      }
    };
    section(
      `A. File trên đĩa không có bản ghi (${formatBytes(r.diskOrphans.bytes)})`,
      r.diskOrphans.items,
      (f) => `${f.name}  ${formatBytes(f.bytes)}  sửa lần cuối ${f.modifiedAt}`,
    );
    section('B. Bản ghi mất file trên đĩa', r.missingFiles.items, (f) =>
      `${f.fileId}  ${f.storedName}  ${f.submitted ? 'đã nộp' : 'chưa nộp'}`,
    );
    section(
      `C. File chờ nộp đang treo, ngưỡng ${r.olderThanDays} ngày (${formatBytes(r.stalePending.bytes)})`,
      r.stalePending.items,
      (f) => `${f.fileId}  ${f.storedName}  ${formatBytes(f.bytes)}  ${f.createdAt ?? '?'}  [${f.reasons.join(', ')}]`,
    );
    section('D. Đã có bài nộp trỏ tới nhưng chưa gắn submissionId (KHÔNG xoá, sửa tay)', r.halfSubmitted.items, (f) =>
      `${f.fileId}  ${f.storedName}  bài nộp ${f.submissionId}`,
    );
    console.log(`\nFile đã nộp của tài khoản không còn: ${r.submittedFilesOfDeletedOwners}`);

    if (out) {
      fs.mkdirSync(path.dirname(path.resolve(out)), { recursive: true });
      fs.writeFileSync(out, JSON.stringify(r, null, 2), 'utf8');
      console.log(`\nĐã ghi báo cáo đầy đủ: ${path.resolve(out)}`);
    }
    console.log('\nScript không xoá gì. Sao lưu trước khi xoá tay.');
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
