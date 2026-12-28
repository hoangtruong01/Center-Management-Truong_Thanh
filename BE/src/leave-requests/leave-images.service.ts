import {
  Injectable,
  Logger,
  NotFoundException,
  StreamableFile,
} from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Cron } from '@nestjs/schedule';
import { createReadStream, existsSync } from 'fs';
import { mkdir, unlink, writeFile } from 'fs/promises';
import { Model, Types } from 'mongoose';
import { join, parse } from 'path';
import {
  AccessPolicyService,
  Actor,
  NOT_FOUND_MESSAGE,
  isObjectIdString,
  sameId,
} from '../common/authz';
import { matchesMimeSignature } from '../common/files/file-signature';
import { recordJobRun } from '../job-runs/job-runs';
import { contentDispositionFilename } from '../submissions/submission-files.service';
import { cleanOriginalName } from '../submissions/submission-file-types';
import { LEAVE_ERROR, badLeave, leaveImageMissing } from './leave-errors';
import { LeaveImage, LeaveImageDocument } from './schemas/leave-image.schema';
import {
  LeaveRequest,
  LeaveRequestDocument,
} from './schemas/leave-request.schema';

export const LEAVE_IMAGE_MAX_MB = 5;
export const LEAVE_IMAGE_MAX_BYTES = LEAVE_IMAGE_MAX_MB * 1024 * 1024;
/** Số ảnh trong một lần gửi đơn. */
export const LEAVE_IMAGES_PER_REQUEST = 3;
/** Số ảnh đã tải lên mà chưa gửi đơn, tối đa cho mỗi người. */
const UNUSED_IMAGES_MAX = 10;
const UNUSED_IMAGE_TTL_MS = 24 * 3600 * 1000;

const EXTENSION: Record<string, string> = {
  'image/jpeg': 'jpg',
  'image/png': 'png',
  'image/webp': 'webp',
};

export type LeaveImageRow = LeaveImage & { _id: Types.ObjectId };

export const leaveImageView = (doc: LeaveImageRow) => ({
  _id: String(doc._id),
  fileName: doc.originalName,
  mimeType: doc.mimeType,
  size: doc.size,
});

/** Không nằm trong /uploads: thư mục đó được phục vụ công khai. */
export const leaveFilesDir = (): string =>
  process.env.LEAVE_FILES_DIR || join(process.cwd(), 'storage', 'leave');

@Injectable()
export class LeaveImagesService {
  private readonly logger = new Logger(LeaveImagesService.name);

  constructor(
    @InjectModel(LeaveImage.name)
    private readonly model: Model<LeaveImageDocument>,
    @InjectModel(LeaveRequest.name)
    private readonly requestModel: Model<LeaveRequestDocument>,
    private readonly authz: AccessPolicyService,
  ) {}

  async upload(actor: Actor, file?: Express.Multer.File) {
    // Loại ảnh lấy theo nội dung file, không theo đuôi hay MIME client gửi.
    const mimeType = Object.keys(EXTENSION).find(
      (mime) => !!file?.buffer && matchesMimeSignature(mime, file.buffer),
    );
    if (!file || !mimeType) {
      throw badLeave(
        LEAVE_ERROR.IMAGE_INVALID,
        'Chỉ nhận ảnh JPG, PNG hoặc WEBP',
      );
    }
    const ownerId = new Types.ObjectId(actor.id);
    const unused = await this.model
      .countDocuments({ ownerId, submissionId: null })
      .exec();
    if (unused >= UNUSED_IMAGES_MAX) {
      throw badLeave(
        LEAVE_ERROR.TOO_MANY_IMAGES,
        'Bạn đã tải lên nhiều ảnh mà chưa gửi đơn. Hãy xoá bớt ảnh',
      );
    }

    const _id = new Types.ObjectId();
    const storedName = `${String(_id)}.${EXTENSION[mimeType]}`;
    await mkdir(leaveFilesDir(), { recursive: true });
    await writeFile(this.pathOf(storedName), file.buffer, { flag: 'wx' });
    try {
      const doc = await this.model.create({
        _id,
        ownerId,
        storedName,
        originalName: `${parse(cleanOriginalName(file.originalname)).name || 'anh'}.${EXTENSION[mimeType]}`,
        mimeType,
        size: file.size,
      });
      return leaveImageView(doc.toObject());
    } catch (error) {
      await this.removeFile(storedName);
      throw error;
    }
  }

  /** Người gửi, GV của lớp trong đơn dùng ảnh này, admin. Còn lại 404. */
  async download(actor: Actor, id: string): Promise<StreamableFile> {
    const doc = await this.load(id);
    if (!(await this.canView(actor, doc))) this.notFound();
    const path = this.pathOf(doc.storedName);
    if (!existsSync(path)) {
      this.logger.warn(`Thiếu file ảnh đơn xin nghỉ trên đĩa: ${id}`);
      throw leaveImageMissing();
    }
    return new StreamableFile(createReadStream(path), {
      type: doc.mimeType,
      length: doc.size,
      disposition: `inline; ${contentDispositionFilename(doc.originalName)}`,
    });
  }

  /** Người gửi xoá ảnh chưa gắn vào đơn nào. */
  async remove(actor: Actor, id: string): Promise<{ deleted: true }> {
    const doc = await this.load(id);
    if (!sameId(doc.ownerId, actor.id)) this.notFound();
    if (!(await this.removeUnused(doc))) {
      throw badLeave(
        LEAVE_ERROR.IMAGE_INVALID,
        'Ảnh đã nằm trong đơn, không xoá được',
      );
    }
    return { deleted: true };
  }

  /**
   * Giữ ảnh cho một lần gửi đơn. Ảnh phải do chính người gửi tải lên và chưa dùng cho đơn khác;
   * thiếu một ảnh thì không giữ ảnh nào.
   */
  async claim(
    actor: Actor,
    ids: string[],
    submissionId: Types.ObjectId,
  ): Promise<Types.ObjectId[]> {
    const wanted = [...new Set(ids.map((id) => id.toLowerCase()))].map(
      (id) => new Types.ObjectId(id),
    );
    if (wanted.length > LEAVE_IMAGES_PER_REQUEST) {
      throw badLeave(
        LEAVE_ERROR.TOO_MANY_IMAGES,
        `Mỗi đơn chỉ kèm tối đa ${LEAVE_IMAGES_PER_REQUEST} ảnh`,
      );
    }
    if (wanted.length === 0) return [];
    const claimed = await this.model
      .updateMany(
        {
          _id: { $in: wanted },
          ownerId: new Types.ObjectId(actor.id),
          submissionId: null,
        },
        { $set: { submissionId } },
      )
      .exec();
    if (claimed.modifiedCount !== wanted.length) {
      await this.release(submissionId);
      throw badLeave(
        LEAVE_ERROR.IMAGE_INVALID,
        'Ảnh không còn dùng được, hãy tải lại ảnh',
      );
    }
    return wanted;
  }

  /** Trả ảnh về trạng thái chưa dùng khi gửi đơn không thành công. */
  async release(submissionId: Types.ObjectId): Promise<void> {
    await this.model
      .updateMany({ submissionId }, { $set: { submissionId: null } })
      .exec();
  }

  async viewsOf(ids: Types.ObjectId[]) {
    const docs = ids.length
      ? await this.model
          .find({ _id: { $in: ids } })
          .lean<LeaveImageRow[]>()
          .exec()
      : [];
    return new Map(docs.map((d) => [String(d._id), leaveImageView(d)]));
  }

  @Cron('0 20 * * * *', { name: 'leave-image-cleanup' })
  async handleCleanup(): Promise<void> {
    if (process.env.DISABLE_CRON === 'true') return;
    await recordJobRun(this.model.db, 'leave-image-cleanup', async () => {
      await this.cleanUnused();
    });
  }

  /** Xoá ảnh tải lên quá 24 giờ mà không gửi đơn. */
  async cleanUnused(now: Date = new Date()): Promise<number> {
    const docs = await this.model
      .find({
        submissionId: null,
        createdAt: { $lt: new Date(now.getTime() - UNUSED_IMAGE_TTL_MS) },
      })
      .lean<LeaveImageRow[]>()
      .exec();
    let removed = 0;
    for (const doc of docs) if (await this.removeUnused(doc)) removed++;
    return removed;
  }

  /** false nếu ảnh vừa được gắn vào đơn. */
  private async removeUnused(doc: LeaveImageRow): Promise<boolean> {
    const { deletedCount } = await this.model
      .deleteOne({ _id: doc._id, submissionId: null })
      .exec();
    if (deletedCount > 0) await this.removeFile(doc.storedName);
    return deletedCount > 0;
  }

  private async canView(actor: Actor, doc: LeaveImageRow): Promise<boolean> {
    if (this.authz.isAdmin(actor) || sameId(doc.ownerId, actor.id)) return true;
    const taught = await this.authz.getTaughtClassIds(actor);
    if (taught.size === 0) return false;
    return !!(await this.requestModel
      .exists({
        imageIds: doc._id,
        classId: { $in: [...taught].map((id) => new Types.ObjectId(id)) },
      })
      .exec());
  }

  private async load(id: string): Promise<LeaveImageRow> {
    const doc = isObjectIdString(id)
      ? await this.model.findById(id).lean<LeaveImageRow>().exec()
      : null;
    if (!doc) this.notFound();
    return doc;
  }

  private pathOf(storedName: string): string {
    return join(leaveFilesDir(), storedName);
  }

  private async removeFile(storedName: string): Promise<void> {
    await unlink(this.pathOf(storedName)).catch(
      (error: NodeJS.ErrnoException) => {
        if (error.code !== 'ENOENT') {
          this.logger.warn(`Không xoá được ảnh đơn xin nghỉ: ${storedName}`);
        }
      },
    );
  }

  private notFound(): never {
    throw new NotFoundException(NOT_FOUND_MESSAGE);
  }
}
