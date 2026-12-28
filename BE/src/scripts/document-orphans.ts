/**
 * SEC-05: liệt kê file tài liệu mồ côi. CHỈ ĐỌC, không có chế độ xoá.
 *
 * File mồ côi là file trong thư mục tài liệu mà không document nào trỏ tới. Nguồn gốc:
 * tải lên bị từ chối trước bản sửa SEC-05, hoặc process chết giữa lúc ghi file và lúc lưu DB.
 * Script cũng liệt kê document trỏ tới file không còn trên đĩa (tải về sẽ báo 404).
 *
 *   npm run build && npm run documents:orphans                 # in tóm tắt + tối đa 200 file
 *   npm run documents:orphans -- --limit 1000                  # in nhiều hơn
 *   npm run documents:orphans -- --out D:/bao-cao/orphans.json # ghi báo cáo đầy đủ (JSON)
 *   npm run documents:orphans -- --dir D:/data/documents       # quét thư mục khác
 *
 * Thư mục quét: DOCUMENT_FILES_DIR (thư mục app đang dùng) và thư mục mặc định cũ
 * <cwd>/uploads/documents nếu khác nhau. File ở thư mục app KHÔNG dùng thì app không đọc được,
 * dù có document trỏ tới hay không.
 *
 * Chủ dự án tự quyết xoá hay giữ (xem runbook). Nên sao lưu trước khi xoá tay.
 */
import * as dotenv from 'dotenv';
import * as fs from 'fs';
import * as path from 'path';
import mongoose, { Connection } from 'mongoose';
import { DocumentSchema } from '../documents/schemas/document.schema';
import { documentsDir } from '../documents/documents.service';
import { describeScriptError } from './script-guards';

const URL_MARKER = '/uploads/documents/';

export interface OrphanFile {
  name: string;
  bytes: number;
  modifiedAt: string;
}

export interface DirReport {
  dir: string;
  /** Thư mục app đang đọc file tài liệu (documentsDir()). */
  activeForApp: boolean;
  exists: boolean;
  totalFiles: number;
  totalBytes: number;
  referencedFiles: number;
  orphanFiles: number;
  orphanBytes: number;
  orphans: OrphanFile[];
}

export interface DocumentOrphansReport {
  generatedAt: string;
  database: string;
  documentsWithLocalFile: number;
  dirs: DirReport[];
  /** Document trỏ tới file không có trong thư mục app đang dùng. */
  missingFiles: Array<{ documentId: string; fileUrl: string }>;
}

/**
 * Tên file trên đĩa mà fileUrl trỏ tới, hoặc null nếu là link ngoài.
 * Nhận cả dạng cũ có host/query (http://host/uploads/documents/x.pdf?v=1) để không
 * báo nhầm file đang dùng là mồ côi.
 */
export function referencedFileName(fileUrl?: string | null): string | null {
  if (!fileUrl) return null;
  const at = fileUrl.lastIndexOf(URL_MARKER);
  if (at < 0) return null;
  let name = fileUrl.slice(at + URL_MARKER.length).split(/[?#]/)[0];
  try {
    name = decodeURIComponent(name);
  } catch {
    // giữ nguyên
  }
  if (!name || name === '.' || name === '..' || /[/\\:\0]/.test(name)) {
    return null;
  }
  return name;
}

function scanDir(dir: string): Array<{ name: string; stat: fs.Stats }> {
  if (!fs.existsSync(dir)) return [];
  return fs
    .readdirSync(dir, { withFileTypes: true })
    .filter((e) => e.isFile())
    .map((e) => ({ name: e.name, stat: fs.statSync(path.join(dir, e.name)) }));
}

/** Chỉ đọc: chỉ gọi find trên DB và đọc danh sách file. */
export async function findDocumentOrphans(
  connection: Connection,
  dirs: string[],
  activeDir: string = documentsDir(),
): Promise<DocumentOrphansReport> {
  const model =
    connection.models.DocumentEntity ??
    connection.model('DocumentEntity', DocumentSchema);
  const docs = await model
    .find({ fileUrl: { $regex: URL_MARKER } }, { fileUrl: 1 })
    .lean<Array<{ _id: unknown; fileUrl?: string }>>()
    .exec();

  const referenced = new Map<string, Array<{ id: string; fileUrl: string }>>();
  for (const d of docs) {
    const name = referencedFileName(d.fileUrl);
    if (!name) continue;
    const list = referenced.get(name) ?? [];
    list.push({ id: String(d._id), fileUrl: d.fileUrl ?? '' });
    referenced.set(name, list);
  }

  const active = path.resolve(activeDir);
  const uniqueDirs = [...new Set(dirs.map((d) => path.resolve(d)))];
  const reports: DirReport[] = [];
  // Document mất file: luôn so với thư mục app đang đọc, kể cả khi --dir quét chỗ khác.
  const activeNames = new Set(scanDir(active).map((f) => f.name));

  for (const dir of uniqueDirs) {
    const files = scanDir(dir);
    const orphans = files
      .filter((f) => !referenced.has(f.name))
      .map((f) => ({
        name: f.name,
        bytes: f.stat.size,
        modifiedAt: f.stat.mtime.toISOString(),
      }))
      .sort((a, b) => a.modifiedAt.localeCompare(b.modifiedAt));
    reports.push({
      dir,
      activeForApp: dir === active,
      exists: fs.existsSync(dir),
      totalFiles: files.length,
      totalBytes: files.reduce((s, f) => s + f.stat.size, 0),
      referencedFiles: files.length - orphans.length,
      orphanFiles: orphans.length,
      orphanBytes: orphans.reduce((s, f) => s + f.bytes, 0),
      orphans,
    });
  }

  const missingFiles: DocumentOrphansReport['missingFiles'] = [];
  for (const [name, list] of referenced) {
    if (activeNames.has(name)) continue;
    for (const d of list) {
      missingFiles.push({ documentId: d.id, fileUrl: d.fileUrl });
    }
  }

  return {
    generatedAt: new Date().toISOString(),
    database: connection.db?.databaseName ?? '',
    documentsWithLocalFile: docs.length,
    dirs: reports,
    missingFiles,
  };
}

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
  const dirArg = argValue('--dir');
  const activeDir = documentsDir();
  const dirs = dirArg
    ? [dirArg]
    : [activeDir, path.join(process.cwd(), 'uploads', 'documents')];

  const connection = await mongoose
    .createConnection(uri, { autoIndex: false, autoCreate: false })
    .asPromise();
  try {
    const report = await findDocumentOrphans(connection, dirs, activeDir);
    console.log(
      `Database: ${report.database} | CHỈ ĐỌC | document có file nội bộ: ${report.documentsWithLocalFile}`,
    );
    for (const d of report.dirs) {
      console.log(
        `\n${d.dir}${d.activeForApp ? ' (app đang dùng)' : ' (app KHÔNG đọc thư mục này)'}`,
      );
      if (!d.exists) {
        console.log('  Không có thư mục.');
        continue;
      }
      console.log(
        `  Tổng: ${d.totalFiles} file, ${formatBytes(d.totalBytes)} | có document trỏ tới: ${d.referencedFiles} | mồ côi: ${d.orphanFiles} file, ${formatBytes(d.orphanBytes)}`,
      );
      for (const f of d.orphans.slice(0, limit)) {
        console.log(
          `  - ${f.name}  ${formatBytes(f.bytes)}  sửa lần cuối ${f.modifiedAt}`,
        );
      }
      if (d.orphans.length > limit) {
        console.log(
          `  ... còn ${d.orphans.length - limit} file, dùng --limit hoặc --out để xem hết.`,
        );
      }
    }
    console.log(
      `\nDocument trỏ tới file không còn trên đĩa: ${report.missingFiles.length}`,
    );
    for (const m of report.missingFiles.slice(0, limit)) {
      console.log(`  - ${m.documentId}  ${m.fileUrl}`);
    }
    if (out) {
      fs.mkdirSync(path.dirname(path.resolve(out)), { recursive: true });
      fs.writeFileSync(out, JSON.stringify(report, null, 2), 'utf8');
      console.log(`\nĐã ghi báo cáo đầy đủ: ${path.resolve(out)}`);
    }
    console.log('\nScript không xoá gì. Xem runbook trước khi xoá tay.');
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
