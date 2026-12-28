import {
  BadRequestException,
  Injectable,
  Logger,
  NotFoundException,
  StreamableFile,
} from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model, Types } from 'mongoose';
import { createReadStream, existsSync } from 'fs';
import { mkdir, unlink, writeFile } from 'fs/promises';
import { join } from 'path';
import {
  SubmissionFile,
  SubmissionFileDocument,
  submissionFileRef,
} from './schemas/submission-file.schema';
import {
  SUBMISSION_FILE_EXTENSIONS,
  SUBMISSION_FILE_KINDS,
  SUBMISSION_FILE_MAX_BYTES,
  SUBMISSION_FILE_MAX_MB,
  SUBMISSION_PENDING_FILES_MAX,
  cleanOriginalName,
  detectSubmissionFileKind,
} from './submission-file-types';
import { SUBMISSION_ERROR, SubmissionsService } from './submissions.service';
import { Actor, NOT_FOUND_MESSAGE, isObjectIdString, sameId } from '../common/authz';
import { UserRole } from '../common/enums/role.enum';

/** Thư mục lưu file bài nộp. Không nằm trong /uploads (thư mục đó được phục vụ công khai). */
export function submissionFilesDir(): string {
  return process.env.SUBMISSION_FILES_DIR || join(process.cwd(), 'storage', 'submissions');
}

export interface UploadedSubmissionFileView {
  _id: string;
  fileUrl: string;
  fileName: string;
  mimeType: string;
  size: number;
  createdAt?: Date;
}

@Injectable()
export class SubmissionFilesService {
  private readonly logger = new Logger(SubmissionFilesService.name);

  constructor(
    @InjectModel(SubmissionFile.name)
    private readonly fileModel: Model<SubmissionFileDocument>,
    private readonly submissions: SubmissionsService,
  ) {}

  private notFound(): never {
    throw new NotFoundException(NOT_FOUND_MESSAGE);
  }

  private view(doc: SubmissionFile & { _id: Types.ObjectId }): UploadedSubmissionFileView {
    return {
      _id: doc._id.toString(),
      fileUrl: submissionFileRef(doc._id),
      fileName: doc.originalName,
      mimeType: doc.mimeType,
      size: doc.size,
      createdAt: doc.createdAt,
    };
  }

  /** Học sinh tải 1 file lên cho bài tập của lớp mình (chưa nộp). */
  async upload(
    actor: Actor,
    assignmentId: string,
    file: Express.Multer.File | undefined,
  ): Promise<UploadedSubmissionFileView> {
    const assignment = await this.submissions.loadSubmittableAssignment(actor, assignmentId);

    if (!file || !file.buffer || file.size === 0) {
      throw new BadRequestException('Vui lòng chọn file để tải lên');
    }
    if (file.size > SUBMISSION_FILE_MAX_BYTES) {
      throw new BadRequestException(`File quá lớn. Tối đa ${SUBMISSION_FILE_MAX_MB} MB`);
    }
    if (await this.submissions.hasSubmitted(actor.id, assignment._id)) {
      throw new BadRequestException({
        statusCode: 400,
        code: SUBMISSION_ERROR.ALREADY_SUBMITTED,
        message: 'Bạn đã nộp bài tập này, không tải thêm file được',
      });
    }

    const originalName = cleanOriginalName(file.originalname);
    const ext = detectSubmissionFileKind(originalName, file.mimetype, file.buffer);
    if (!ext) {
      throw new BadRequestException(
        `Loại file không được hỗ trợ. Chỉ nhận: ${SUBMISSION_FILE_EXTENSIONS.join(', ')}`,
      );
    }

    const ownerId = new Types.ObjectId(actor.id);
    const pending = await this.fileModel
      .countDocuments({ ownerId, assignmentId: assignment._id, submissionId: { $exists: false } })
      .exec();
    if (pending >= SUBMISSION_PENDING_FILES_MAX) {
      throw new BadRequestException(
        `Bạn đã tải lên ${SUBMISSION_PENDING_FILES_MAX} file chưa nộp cho bài tập này. Hãy xoá bớt file hoặc nộp bài`,
      );
    }

    const _id = new Types.ObjectId();
    const storedName = `${_id.toString()}.${ext}`;
    const dir = submissionFilesDir();
    const path = join(dir, storedName);
    await mkdir(dir, { recursive: true });
    await writeFile(path, file.buffer, { flag: 'wx' });

    try {
      const doc = await this.fileModel.create({
        _id,
        ownerId,
        assignmentId: assignment._id,
        storedName,
        originalName,
        mimeType: SUBMISSION_FILE_KINDS[ext].contentType,
        size: file.size,
      });
      return this.view(doc.toObject());
    } catch (err) {
      await unlink(path).catch(() => undefined);
      throw err;
    }
  }

  private async loadFile(fileId: string) {
    if (!isObjectIdString(fileId)) this.notFound();
    const doc = await this.fileModel
      .findById(fileId)
      .lean<SubmissionFile & { _id: Types.ObjectId }>()
      .exec();
    if (!doc) this.notFound();
    return doc;
  }

  /**
   * Quyền tải file:
   * - File chưa gắn bài nộp: chỉ học sinh tải lên và admin.
   * - File đã nộp: như quyền xem bài nộp (HS của mình, PH của con, GV lớp đó, admin).
   * Không có quyền => 404.
   */
  async download(actor: Actor, fileId: string): Promise<StreamableFile> {
    const doc = await this.loadFile(fileId);
    const allowed = doc.submissionId
      ? await this.submissions.canViewSubmission(actor, {
          studentId: doc.ownerId,
          assignmentId: doc.assignmentId,
        })
      : sameId(doc.ownerId, actor.id) || this.isAdmin(actor);
    if (!allowed) this.notFound();

    const path = join(submissionFilesDir(), doc.storedName);
    if (!existsSync(path)) {
      this.logger.warn(`Thiếu file bài nộp trên đĩa: ${doc._id.toString()}`);
      throw new NotFoundException('File không còn trên máy chủ');
    }

    const ext = doc.storedName.split('.').pop() ?? '';
    const kind = SUBMISSION_FILE_KINDS[ext];
    const disposition = kind?.inline ? 'inline' : 'attachment';
    return new StreamableFile(createReadStream(path), {
      type: kind?.contentType ?? 'application/octet-stream',
      length: doc.size,
      disposition: `${disposition}; ${contentDispositionFilename(doc.originalName)}`,
    });
  }

  /** Học sinh xoá file đã tải lên nhưng chưa nộp. */
  async remove(actor: Actor, fileId: string): Promise<{ deleted: true }> {
    const doc = await this.loadFile(fileId);
    if (!sameId(doc.ownerId, actor.id)) this.notFound();
    if (doc.submissionId) {
      throw new BadRequestException('File đã nằm trong bài nộp, không xoá được');
    }
    const res = await this.fileModel
      .deleteOne({ _id: doc._id, submissionId: { $exists: false } })
      .exec();
    if (res.deletedCount === 0) {
      throw new BadRequestException('File đã nằm trong bài nộp, không xoá được');
    }
    await unlink(join(submissionFilesDir(), doc.storedName)).catch(() => undefined);
    return { deleted: true };
  }

  private isAdmin(actor: Actor): boolean {
    return actor.role === UserRole.Admin;
  }
}

/** filename (ASCII dự phòng) + filename* (UTF-8) để giữ tên tiếng Việt. */
export function contentDispositionFilename(name: string): string {
  const fallback = name
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd')
    .replace(/Đ/g, 'D')
    .replace(/[^\x20-\x7e]/g, '_')
    .replace(/["\\]/g, '_');
  return `filename="${fallback}"; filename*=UTF-8''${encodeURIComponent(name)}`;
}
