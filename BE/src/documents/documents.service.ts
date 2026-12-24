import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model, Types } from 'mongoose';
import { existsSync } from 'fs';
import { unlink } from 'fs/promises';
import { dirname, join, resolve } from 'path';
import {
  DocumentEntity,
  DocumentEntityDocument,
  DocumentVisibility,
} from './schemas/document.schema';
import { CreateDocumentDto } from './dto/create-document.dto';
import { UpdateDocumentDto } from './dto/update-document.dto';
import {
  AccessPolicyService,
  Actor,
  NOT_FOUND_MESSAGE,
  isObjectIdString,
  sameId,
} from '../common/authz';

/** Mã lỗi cố định để app không dựa vào câu chữ. */
export const DOCUMENT_ERROR = {
  /** classIds sai định dạng. 400 */
  INVALID_CLASS_IDS: 'DOCUMENT_INVALID_CLASS_IDS',
  /** POST /documents thiếu link. 400 */
  URL_REQUIRED: 'DOCUMENT_URL_REQUIRED',
  /** POST /documents/upload không có file. 400 */
  FILE_REQUIRED: 'DOCUMENT_FILE_REQUIRED',
  /** MIME không nằm trong danh sách cho phép. 400 */
  FILE_TYPE_UNSUPPORTED: 'DOCUMENT_FILE_TYPE_UNSUPPORTED',
  /** Nội dung file không khớp loại file khai báo (vd. HTML đổi MIME thành PDF). 400 */
  FILE_CONTENT_MISMATCH: 'DOCUMENT_FILE_CONTENT_MISMATCH',
} as const;

const MAX_CLASS_IDS = 100;
/** Chỉ populate tên người tạo, không lộ email GV (G5a-9). */
const OWNER_FIELDS = 'name';
const CLASS_FIELDS = 'name subject';
const POPULATE = [
  { path: 'ownerTeacherId', select: OWNER_FIELDS },
  { path: 'classIds', select: CLASS_FIELDS },
  { path: 'branchId', select: 'name' },
];
const FILE_URL_PREFIX = '/uploads/documents/';

/**
 * Thư mục chứa file tài liệu tải lên. Mặc định giữ chỗ cũ (uploads/documents) để file đã có vẫn tải được;
 * thư mục này không còn được phục vụ công khai.
 */
export function documentsDir(): string {
  return process.env.DOCUMENT_FILES_DIR || join(process.cwd(), 'uploads', 'documents');
}

/** Đường dẫn trong DB của file vừa tải lên. */
export function documentFileUrl(filename: string): string {
  return `${FILE_URL_PREFIX}${filename}`;
}

/**
 * Đường dẫn trên đĩa của tài liệu tải lên, hoặc null nếu là link ngoài / tên file không an toàn.
 * Chặn "..", "/" và "\" để không đọc được file ngoài thư mục tài liệu (G5a-8, cả trên Windows).
 */
export function localDocumentPath(fileUrl?: string | null): string | null {
  if (!fileUrl || !fileUrl.startsWith(FILE_URL_PREFIX)) return null;
  const name = fileUrl.slice(FILE_URL_PREFIX.length);
  if (!name || name === '.' || name === '..' || /[/\\:\0]/.test(name))
    return null;
  const dir = resolve(documentsDir());
  const full = resolve(dir, name);
  return dirname(full) === dir ? full : null;
}

type DocLite = {
  _id: Types.ObjectId;
  ownerTeacherId?: unknown;
  classIds?: unknown[];
  visibility?: DocumentVisibility;
  fileUrl?: string;
  originalFileName?: string;
};

@Injectable()
export class DocumentsService {
  private readonly logger = new Logger(DocumentsService.name);

  constructor(
    @InjectModel(DocumentEntity.name)
    private readonly documentModel: Model<DocumentEntityDocument>,
    private readonly authz: AccessPolicyService,
  ) {}

  private notFound(): never {
    throw new NotFoundException(NOT_FOUND_MESSAGE);
  }

  // ---------- Kiểm tra dữ liệu và quyền ----------

  private parseClassIds(raw: unknown): string[] | undefined {
    if (raw === undefined || raw === null || raw === '') return undefined;
    const bad = (): never => {
      throw new BadRequestException({
        statusCode: 400,
        code: DOCUMENT_ERROR.INVALID_CLASS_IDS,
        message: 'Danh sách lớp không hợp lệ',
      });
    };
    let list: unknown = raw;
    if (typeof raw === 'string') {
      const s = raw.trim();
      if (s.startsWith('[')) {
        try {
          list = JSON.parse(s);
        } catch {
          bad();
        }
      } else {
        list = s
          .split(',')
          .map((x) => x.trim())
          .filter(Boolean);
      }
    }
    if (
      !Array.isArray(list) ||
      list.length > MAX_CLASS_IDS ||
      !list.every((x) => isObjectIdString(x))
    ) {
      bad();
    }
    return [...new Set(list as string[])];
  }

  /**
   * G5a-6: mọi lớp được gắn phải do người gửi dạy (admin: lớp phải tồn tại). Sai => 404.
   * Khi tạo mà không gửi lớp: GV gắn mọi lớp mình dạy (như cũ), admin để trống.
   */
  private async resolveClassIds(
    actor: Actor,
    raw: unknown,
    fallbackToTaught: boolean,
  ): Promise<Types.ObjectId[] | undefined> {
    const ids = this.parseClassIds(raw);
    if (ids === undefined || (ids.length === 0 && fallbackToTaught)) {
      if (!fallbackToTaught) return undefined;
      if (this.authz.isAdmin(actor)) return [];
      const taught = await this.authz.getTaughtClassIds(actor);
      return [...taught].map((id) => new Types.ObjectId(id));
    }
    for (const id of ids) await this.authz.assertCanTeachClass(actor, id);
    return ids.map((id) => new Types.ObjectId(id));
  }

  /** Server tự suy ra chi nhánh. Chỉ admin được chọn; GV gửi chi nhánh khác => 403. */
  private resolveBranchId(
    actor: Actor,
    requested?: string,
  ): Types.ObjectId | undefined {
    if (this.authz.isAdmin(actor)) {
      return requested ? new Types.ObjectId(requested) : undefined;
    }
    if (requested && !sameId(requested, actor.branchId)) {
      throw new ForbiddenException('Không có quyền với chi nhánh này');
    }
    return actor.branchId && isObjectIdString(actor.branchId)
      ? new Types.ObjectId(actor.branchId)
      : undefined;
  }

  private isOwnerOrAdmin(actor: Actor, doc: DocLite): boolean {
    return this.authz.isAdmin(actor) || sameId(doc.ownerTeacherId, actor.id);
  }

  /** Xem được: admin, người tạo, tài liệu cộng đồng, hoặc thành viên của một lớp được gắn. */
  private async canView(actor: Actor, doc: DocLite): Promise<boolean> {
    if (this.isOwnerOrAdmin(actor, doc)) return true;
    if (doc.visibility === DocumentVisibility.Community) return true;
    for (const cls of doc.classIds ?? []) {
      if (await this.authz.isClassMember(actor, cls as Types.ObjectId)) {
        return true;
      }
    }
    return false;
  }

  private async loadLite(id: string): Promise<DocLite> {
    if (!isObjectIdString(id)) this.notFound();
    const doc = await this.documentModel
      .findById(id, {
        ownerTeacherId: 1,
        classIds: 1,
        visibility: 1,
        fileUrl: 1,
        originalFileName: 1,
      })
      .lean<DocLite>()
      .exec();
    if (!doc) this.notFound();
    return doc;
  }

  /** G5a-2: không xem được => 404. */
  private async loadForView(actor: Actor, id: string): Promise<DocLite> {
    const doc = await this.loadLite(id);
    if (!(await this.canView(actor, doc))) this.notFound();
    return doc;
  }

  /** Chỉ người tạo hoặc admin được sửa/xoá. Người khác => 404. */
  private async loadForEdit(actor: Actor, id: string): Promise<DocLite> {
    const doc = await this.loadLite(id);
    if (!this.isOwnerOrAdmin(actor, doc)) this.notFound();
    return doc;
  }

  private async findPopulated(id: unknown) {
    const doc = await this.documentModel.findById(id).populate(POPULATE).exec();
    if (!doc) this.notFound();
    return doc;
  }

  // ---------- Ghi ----------

  /**
   * Tạo tài liệu (file đã tải lên hoặc link ngoài).
   * fileUrl của file tải lên do controller sinh, không lấy từ client.
   */
  async create(
    actor: Actor,
    dto: CreateDocumentDto,
    upload?: { fileUrl: string; originalFileName: string },
  ) {
    const fileUrl = upload?.fileUrl ?? dto.fileUrl;
    if (!fileUrl) {
      throw new BadRequestException({
        statusCode: 400,
        code: DOCUMENT_ERROR.URL_REQUIRED,
        message: 'Vui lòng cung cấp URL file',
      });
    }
    const classIds = await this.resolveClassIds(actor, dto.classIds, true);
    const branchId = this.resolveBranchId(actor, dto.branchId);

    const document = await this.documentModel.create({
      title: dto.title,
      description: dto.description,
      fileUrl,
      originalFileName: upload?.originalFileName,
      ownerTeacherId: new Types.ObjectId(actor.id),
      classIds,
      visibility: dto.visibility || DocumentVisibility.Class,
      branchId,
    });
    return this.findPopulated(document._id);
  }

  async update(actor: Actor, id: string, dto: UpdateDocumentDto) {
    await this.loadForEdit(actor, id);

    const updateData: Record<string, unknown> = {};
    if (dto.title !== undefined) updateData.title = dto.title;
    if (dto.description !== undefined) updateData.description = dto.description;
    if (dto.visibility !== undefined) updateData.visibility = dto.visibility;
    const classIds = await this.resolveClassIds(actor, dto.classIds, false);
    if (classIds !== undefined) updateData.classIds = classIds;
    if (dto.branchId !== undefined) {
      updateData.branchId = this.resolveBranchId(actor, dto.branchId);
    }

    await this.documentModel
      .updateOne({ _id: id }, { $set: updateData })
      .exec();
    return this.findPopulated(id);
  }

  shareToCommunity(actor: Actor, id: string) {
    return this.update(actor, id, { visibility: DocumentVisibility.Community });
  }

  restrictToClass(actor: Actor, id: string) {
    return this.update(actor, id, { visibility: DocumentVisibility.Class });
  }

  /** Xoá bản ghi và file trên đĩa (G5a-8). */
  async remove(actor: Actor, id: string) {
    const doc = await this.loadForEdit(actor, id);
    await this.documentModel.deleteOne({ _id: doc._id }).exec();
    const path = localDocumentPath(doc.fileUrl);
    if (path && existsSync(path)) {
      await unlink(path).catch((err: unknown) =>
        this.logger.warn(
          `Không xoá được file tài liệu ${id}: ${(err as Error)?.message ?? err}`,
        ),
      );
    }
    return { message: 'Document deleted successfully', id };
  }

  /** Đếm lượt tải. Chỉ người xem được tài liệu mới tăng được. */
  async incrementDownload(actor: Actor, id: string) {
    await this.loadForView(actor, id);
    return this.documentModel
      .findByIdAndUpdate(id, { $inc: { downloadCount: 1 } }, { new: true })
      .populate(POPULATE)
      .exec();
  }

  /** G5a-2/G5a-8: kiểm quyền xem rồi trả đường dẫn file an toàn để controller gửi. */
  async openFile(
    actor: Actor,
    id: string,
  ): Promise<{ path: string; downloadName: string }> {
    const doc = await this.loadForView(actor, id);
    const path = localDocumentPath(doc.fileUrl);
    if (!path || !existsSync(path)) {
      throw new NotFoundException('File không tồn tại trên hệ thống');
    }
    await this.documentModel
      .updateOne({ _id: doc._id }, { $inc: { downloadCount: 1 } })
      .exec();
    return { path, downloadName: doc.originalFileName || 'document' };
  }

  // ---------- Đọc ----------

  findMine(actor: Actor) {
    return this.findByOwner(actor.id);
  }

  /** Admin xem tài liệu của 1 GV. Id sai => 404. */
  findByTeacher(teacherId: string) {
    if (!isObjectIdString(teacherId)) this.notFound();
    return this.findByOwner(teacherId);
  }

  private findByOwner(ownerId: string) {
    return this.documentModel
      .find({ ownerTeacherId: new Types.ObjectId(ownerId) })
      .populate(POPULATE)
      .sort({ createdAt: -1 })
      .exec();
  }

  /** Tài liệu cộng đồng + tài liệu lớp học sinh đang học. */
  async findForStudent(actor: Actor) {
    const classIds = [...(await this.authz.getEnrolledClassIds(actor.id))];
    return this.documentModel
      .find({
        $or: [
          { visibility: DocumentVisibility.Community },
          {
            visibility: DocumentVisibility.Class,
            classIds: { $in: classIds.map((id) => new Types.ObjectId(id)) },
          },
        ],
      })
      .populate(POPULATE)
      .sort({ createdAt: -1 })
      .exec();
  }

  findCommunity() {
    return this.documentModel
      .find({ visibility: DocumentVisibility.Community })
      .populate(POPULATE)
      .sort({ createdAt: -1 })
      .exec();
  }

  /** G5a-3: chỉ admin hoặc GV dạy lớp. Sai => 404. */
  async findByClass(actor: Actor, classId: string) {
    if (!isObjectIdString(classId)) this.notFound();
    await this.authz.assertCanTeachClass(actor, classId);
    return this.documentModel
      .find({ classIds: new Types.ObjectId(classId) })
      .populate(POPULATE)
      .sort({ createdAt: -1 })
      .exec();
  }

  async findOne(actor: Actor, id: string) {
    const doc = await this.loadForView(actor, id);
    return this.findPopulated(doc._id);
  }
}
