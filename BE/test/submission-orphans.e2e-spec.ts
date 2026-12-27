/**
 * submissions:orphans: liệt kê file bài nộp mồ côi / treo. Chỉ đọc: không xoá file, không ghi DB.
 */
import { MongoMemoryServer } from 'mongodb-memory-server';
import mongoose, { Connection, Types } from 'mongoose';
import { mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from 'fs';
import { tmpdir } from 'os';
import { join } from 'path';
import { findSubmissionOrphans } from '../src/scripts/submission-orphans';
import { AssignmentSchema } from '../src/assignments/schemas/assignment.schema';
import { UserSchema } from '../src/users/schemas/user.schema';
import { SubmissionSchema } from '../src/submissions/schemas/submission.schema';
import { SubmissionFileSchema } from '../src/submissions/schemas/submission-file.schema';

const DAY = 24 * 3600 * 1000;

describe('submissions:orphans (e2e, chỉ đọc)', () => {
  let mongo: MongoMemoryServer;
  let connection: Connection;
  let root: string;
  let dir: string;
  const now = new Date();
  const ids: Record<string, Types.ObjectId> = {};
  const names: Record<string, string> = {};

  beforeAll(async () => {
    mongo = await MongoMemoryServer.create();
    connection = await mongoose.createConnection(mongo.getUri()).asPromise();
    root = mkdtempSync(join(tmpdir(), 'sub-orphans-'));
    dir = join(root, 'submissions');
    mkdirSync(dir);
    mkdirSync(join(dir, 'subdir')); // thư mục con: bỏ qua

    // Lấy tên collection từ model thật để khớp với app (assignments, users...).
    const Assignment = connection.model('Assignment', AssignmentSchema);
    const User = connection.model('User', UserSchema);
    const Submission = connection.model('Submission', SubmissionSchema);
    const SubmissionFile = connection.model('SubmissionFile', SubmissionFileSchema);

    ids.student = new Types.ObjectId();
    ids.goneStudent = new Types.ObjectId();
    ids.assignment = new Types.ObjectId();
    ids.goneAssignment = new Types.ObjectId();
    await User.collection.insertOne({ _id: ids.student, name: 'HS', role: 'student' });
    await Assignment.collection.insertOne({ _id: ids.assignment, title: 'Bài 1' });

    const file = async (
      key: string,
      opts: {
        owner?: Types.ObjectId;
        assignment?: Types.ObjectId;
        submissionId?: Types.ObjectId;
        ageDays?: number;
        onDisk?: boolean;
      } = {},
    ) => {
      ids[key] = new Types.ObjectId();
      names[key] = `${ids[key].toHexString()}.pdf`;
      if (opts.onDisk !== false) writeFileSync(join(dir, names[key]), Buffer.alloc(10, 1));
      await SubmissionFile.collection.insertOne({
        _id: ids[key],
        ownerId: opts.owner ?? ids.student,
        assignmentId: opts.assignment ?? ids.assignment,
        ...(opts.submissionId ? { submissionId: opts.submissionId } : {}),
        storedName: names[key],
        originalName: 'Nguyễn Văn A - bài làm.pdf',
        mimeType: 'application/pdf',
        size: 10,
        createdAt: new Date(now.getTime() - (opts.ageDays ?? 1) * DAY),
      });
    };

    ids.submission = new Types.ObjectId();
    ids.halfSubmission = new Types.ObjectId();
    await file('submitted', { submissionId: ids.submission });
    await file('freshPending');
    await file('oldPending', { ageDays: 31 });
    await file('noAssignment', { assignment: ids.goneAssignment });
    await file('noOwner', { owner: ids.goneStudent });
    await file('half'); // bài nộp đã trỏ tới nhưng chưa gắn submissionId
    await file('missingOnDisk', { submissionId: ids.submission, onDisk: false });
    await file('submittedGoneOwner', { owner: ids.goneStudent, submissionId: new Types.ObjectId() });

    await Submission.collection.insertMany([
      {
        _id: ids.submission,
        studentId: ids.student,
        assignmentId: ids.assignment,
        fileUrls: [`/submissions/files/${ids.submitted.toHexString()}`],
      },
      {
        _id: ids.halfSubmission,
        studentId: new Types.ObjectId(), // mỗi HS 1 bài nộp mỗi bài tập (unique index)
        assignmentId: ids.assignment,
        fileUrl: `/submissions/files/${ids.half.toHexString()}`,
      },
    ]);
    writeFileSync(join(dir, 'lac-loai.pdf'), Buffer.alloc(300, 1));
  });

  afterAll(async () => {
    await connection?.close();
    await mongo?.stop();
    rmSync(root, { recursive: true, force: true });
  });

  const run = () => findSubmissionOrphans(connection, dir, 30, now);

  it('A: file trên đĩa không có bản ghi; bỏ qua thư mục con', async () => {
    const r = await run();
    expect(r.diskOrphans.items.map((f) => f.name)).toEqual(['lac-loai.pdf']);
    expect(r.diskOrphans.bytes).toBe(300);
  });

  it('B: bản ghi mất file trên đĩa', async () => {
    const r = await run();
    expect(r.missingFiles.items).toEqual([
      { fileId: ids.missingOnDisk.toHexString(), storedName: names.missingOnDisk, submitted: true },
    ]);
  });

  it('C: chỉ file chờ có lý do (quá 30 ngày, bài tập đã xoá, chủ đã xoá); file mới và đã nộp không báo', async () => {
    const r = await run();
    const byId = new Map(r.stalePending.items.map((i) => [i.fileId, i.reasons]));
    expect(byId.get(ids.oldPending.toHexString())).toEqual(['older-than-days']);
    expect(byId.get(ids.noAssignment.toHexString())).toEqual(['assignment-missing']);
    expect(byId.get(ids.noOwner.toHexString())).toEqual(['owner-missing']);
    expect(byId.has(ids.freshPending.toHexString())).toBe(false);
    expect(byId.has(ids.submitted.toHexString())).toBe(false);
    expect(r.stalePending.count).toBe(3);
  });

  it('D: bản ghi chưa có submissionId nhưng bài nộp đã trỏ tới: vào D, không vào C', async () => {
    const r = await run();
    expect(r.halfSubmitted.items).toEqual([
      {
        fileId: ids.half.toHexString(),
        storedName: names.half,
        submissionId: ids.halfSubmission.toHexString(),
      },
    ]);
    expect(r.stalePending.items.some((i) => i.fileId === ids.half.toHexString())).toBe(false);
    // Ngưỡng 0 ngày: file mới cũng thành treo, nhưng file nhóm D vẫn không.
    const zero = await findSubmissionOrphans(connection, dir, 0, now);
    expect(zero.stalePending.items.some((i) => i.fileId === ids.freshPending.toHexString())).toBe(true);
    expect(zero.stalePending.items.some((i) => i.fileId === ids.half.toHexString())).toBe(false);
  });

  it('chỉ đếm file đã nộp của tài khoản không còn; không có tên file gốc trong báo cáo', async () => {
    const r = await run();
    expect(r.submittedFilesOfDeletedOwners).toBe(1);
    expect(JSON.stringify(r)).not.toContain('Nguyễn');
    expect(r.totals).toEqual({ files: 8, bytes: 7 * 10 + 300, records: 8, pendingRecords: 5 });
  });

  it('thư mục không tồn tại: exists false, không lỗi; mọi bản ghi vào nhóm B', async () => {
    const r = await findSubmissionOrphans(connection, join(root, 'khong-co'), 30, now);
    expect(r.exists).toBe(false);
    expect(r.totals.files).toBe(0);
    expect(r.missingFiles.count).toBe(8);
  });

  it('chỉ đọc: số file trên đĩa và số document không đổi', async () => {
    const filesBefore = readdirSync(dir).sort();
    const counts = async () =>
      Promise.all(
        ['submissionfiles', 'submissions', 'users', 'assignments'].map((c) =>
          connection.collection(c).countDocuments(),
        ),
      );
    const before = await counts();
    await run();
    expect(readdirSync(dir).sort()).toEqual(filesBefore);
    expect(await counts()).toEqual(before);
  });
});
