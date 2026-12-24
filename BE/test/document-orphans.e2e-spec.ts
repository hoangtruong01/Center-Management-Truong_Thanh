/**
 * SEC-05: script liệt kê file tài liệu mồ côi. Chỉ đọc: không xoá file, không ghi DB.
 */
import { MongoMemoryServer } from 'mongodb-memory-server';
import mongoose, { Connection } from 'mongoose';
import { mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from 'fs';
import { tmpdir } from 'os';
import { join, resolve } from 'path';
import {
  findDocumentOrphans,
  referencedFileName,
} from '../src/scripts/document-orphans';

describe('documents:orphans (e2e, chỉ đọc)', () => {
  let mongo: MongoMemoryServer;
  let connection: Connection;
  let root: string;
  let active: string;
  let legacy: string;

  beforeAll(async () => {
    mongo = await MongoMemoryServer.create();
    connection = await mongoose.createConnection(mongo.getUri()).asPromise();
    root = mkdtempSync(join(tmpdir(), 'doc-orphans-'));
    active = join(root, 'documents');
    legacy = join(root, 'legacy');
    mkdirSync(active);
    mkdirSync(legacy);
    mkdirSync(join(active, 'subdir'));

    const write = (dir: string, name: string, bytes: number) =>
      writeFileSync(join(dir, name), Buffer.alloc(bytes, 1));
    write(active, 'doc-used.pdf', 10);
    write(active, 'doc-legacy-url.pdf', 20);
    write(active, 'doc-orphan-1.pdf', 300);
    write(active, 'doc-orphan-2.png', 400);
    write(legacy, 'doc-used.pdf', 5);
    write(legacy, 'doc-old.pdf', 7);

    await connection.collection('documententities').insertMany([
      { title: 'a', fileUrl: '/uploads/documents/doc-used.pdf' },
      // Dạng cũ có host + query vẫn tính là đang dùng.
      {
        title: 'b',
        fileUrl:
          'http://localhost:3000/uploads/documents/doc-legacy-url.pdf?v=2',
      },
      // Trỏ tới file đã mất.
      { title: 'c', fileUrl: '/uploads/documents/doc-missing.pdf' },
      { title: 'd', fileUrl: 'https://example.com/link-ngoai.pdf' },
      { title: 'e' },
    ]);
  }, 120000);

  afterAll(async () => {
    if (connection) await connection.close();
    if (mongo) await mongo.stop();
    if (root) rmSync(root, { recursive: true, force: true });
  });

  it('referencedFileName: chỉ nhận tên file an toàn trong /uploads/documents/', () => {
    expect(referencedFileName('/uploads/documents/a.pdf')).toBe('a.pdf');
    expect(
      referencedFileName('https://h/uploads/documents/t%C3%A0i.pdf#x'),
    ).toBe('tài.pdf');
    expect(referencedFileName('/uploads/documents/../secret')).toBeNull();
    expect(referencedFileName('/uploads/documents/')).toBeNull();
    expect(referencedFileName('https://example.com/a.pdf')).toBeNull();
    expect(referencedFileName(undefined)).toBeNull();
  });

  it('liệt kê đúng file mồ côi, tổng dung lượng, document mất file; không đổi gì', async () => {
    const filesBefore = [readdirSync(active), readdirSync(legacy)];
    const docsBefore = JSON.stringify(
      await connection.collection('documententities').find().toArray(),
    );

    const report = await findDocumentOrphans(
      connection,
      [active, legacy, active],
      active,
    );

    expect(report.documentsWithLocalFile).toBe(3);
    expect(report.dirs).toHaveLength(2);

    const a = report.dirs.find((d) => d.dir === resolve(active))!;
    expect(a.activeForApp).toBe(true);
    expect(a.totalFiles).toBe(4); // thư mục con không tính
    expect(a.totalBytes).toBe(730);
    expect(a.referencedFiles).toBe(2);
    expect(a.orphans.map((o) => o.name).sort()).toEqual([
      'doc-orphan-1.pdf',
      'doc-orphan-2.png',
    ]);
    expect(a.orphanBytes).toBe(700);

    const l = report.dirs.find((d) => d.dir === resolve(legacy))!;
    expect(l.activeForApp).toBe(false);
    expect(l.orphans.map((o) => o.name)).toEqual(['doc-old.pdf']);
    expect(l.orphanBytes).toBe(7);

    expect(report.missingFiles.map((m) => m.fileUrl)).toEqual([
      '/uploads/documents/doc-missing.pdf',
    ]);

    // Chỉ đọc.
    expect([readdirSync(active), readdirSync(legacy)]).toEqual(filesBefore);
    expect(
      JSON.stringify(
        await connection.collection('documententities').find().toArray(),
      ),
    ).toBe(docsBefore);
  });

  it('thư mục không tồn tại: báo exists=false, không lỗi', async () => {
    const report = await findDocumentOrphans(
      connection,
      [join(root, 'khong-co')],
      active,
    );
    expect(report.dirs[0]).toMatchObject({
      exists: false,
      totalFiles: 0,
      orphanFiles: 0,
    });
    // Document mất file vẫn so với thư mục app đang dùng.
    expect(report.missingFiles.map((m) => m.fileUrl)).toEqual([
      '/uploads/documents/doc-missing.pdf',
    ]);
  });
});
