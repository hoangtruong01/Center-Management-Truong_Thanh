import {
  BadRequestException,
  Body,
  Controller,
  Delete,
  Get,
  Logger,
  Param,
  Patch,
  Post,
  Res,
  UploadedFile,
  UseGuards,
  UseInterceptors,
} from '@nestjs/common';
import type { Response } from 'express';
import { FileInterceptor } from '@nestjs/platform-express';
import {
  ApiBearerAuth,
  ApiBody,
  ApiConsumes,
  ApiOperation,
  ApiParam,
  ApiTags,
} from '@nestjs/swagger';
import { diskStorage } from 'multer';
import { randomBytes } from 'crypto';
import { existsSync, mkdirSync } from 'fs';
import {
  DOCUMENT_ERROR,
  DocumentsService,
  documentFileUrl,
  documentsDir,
} from './documents.service';
import {
  matchesMimeSignature,
  readFileHead,
} from '../common/files/file-signature';
import { UploadedFileCleanupInterceptor } from '../common/files/uploaded-file-cleanup.interceptor';
import { CreateDocumentDto } from './dto/create-document.dto';
import { UpdateDocumentDto } from './dto/update-document.dto';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { RolesGuard } from '../common/guards/roles.guard';
import { Roles } from '../common/decorators/roles.decorator';
import { UserRole } from '../common/enums/role.enum';
import { CurrentActor, type Actor } from '../common/authz';

const ALL_ROLES = [
  UserRole.Admin,
  UserRole.Teacher,
  UserRole.Student,
  UserRole.Parent,
];

/** Loại file được nhận và đuôi file lưu trên đĩa (đuôi theo MIME, không lấy từ tên client gửi). */
export const DOCUMENT_MIME_EXT: Record<string, string> = {
  'application/pdf': '.pdf',
  'application/msword': '.doc',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document':
    '.docx',
  'application/vnd.ms-excel': '.xls',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet': '.xlsx',
  'application/vnd.ms-powerpoint': '.ppt',
  'application/vnd.openxmlformats-officedocument.presentationml.presentation':
    '.pptx',
  'image/jpeg': '.jpg',
  'image/png': '.png',
  'image/gif': '.gif',
  'image/webp': '.webp',
  'video/mp4': '.mp4',
  'video/webm': '.webm',
  'audio/mpeg': '.mp3',
  'audio/wav': '.wav',
  'text/plain': '.txt',
  'application/zip': '.zip',
  'application/x-rar-compressed': '.rar',
};

/** Tên gốc chỉ để hiển thị và đặt tên khi tải về: bỏ phần thư mục, cắt độ dài. */
function cleanOriginalName(name: string | undefined): string {
  const base = (name ?? '').split(/[/\\]/).pop()?.trim() ?? '';
  return base.slice(0, 255) || 'document';
}

@ApiTags('Documents')
@ApiBearerAuth()
@Controller('documents')
@UseGuards(JwtAuthGuard, RolesGuard)
export class DocumentsController {
  private readonly logger = new Logger(DocumentsController.name);

  constructor(private readonly documentsService: DocumentsService) {}

  @Post('upload')
  @Roles(UserRole.Admin, UserRole.Teacher)
  @UseInterceptors(
    FileInterceptor('file', {
      storage: diskStorage({
        destination: (_req, _file, cb) => {
          const dir = documentsDir();
          if (!existsSync(dir)) mkdirSync(dir, { recursive: true });
          cb(null, dir);
        },
        filename: (_req, file, cb) => {
          const ext = DOCUMENT_MIME_EXT[file.mimetype] ?? '';
          cb(null, `doc-${Date.now()}-${randomBytes(8).toString('hex')}${ext}`);
        },
      }),
      limits: {
        fileSize: 50 * 1024 * 1024, // 50MB
      },
      fileFilter: (_req, file, cb) => {
        if (DOCUMENT_MIME_EXT[file.mimetype]) {
          cb(null, true);
        } else {
          cb(
            new BadRequestException({
              statusCode: 400,
              code: DOCUMENT_ERROR.FILE_TYPE_UNSUPPORTED,
              message: 'Loại file không được hỗ trợ',
            }),
            false,
          );
        }
      },
    }),
    // Sau FileInterceptor: body sai (ValidationPipe), nội dung sai hay service từ
    // chối đều xoá file vừa ghi (SEC-05).
    UploadedFileCleanupInterceptor,
  )
  @ApiOperation({ summary: 'Upload file tài liệu (Giáo viên/Admin)' })
  @ApiConsumes('multipart/form-data')
  @ApiBody({
    schema: {
      type: 'object',
      properties: {
        file: { type: 'string', format: 'binary' },
        title: { type: 'string' },
        description: { type: 'string' },
        classIds: { type: 'array', items: { type: 'string' } },
        visibility: { type: 'string', enum: ['class', 'community'] },
      },
      required: ['file', 'title'],
    },
  })
  async uploadDocument(
    @CurrentActor() actor: Actor,
    @UploadedFile() file: Express.Multer.File,
    @Body() dto: CreateDocumentDto,
  ) {
    if (!file) {
      throw new BadRequestException({
        statusCode: 400,
        code: DOCUMENT_ERROR.FILE_REQUIRED,
        message: 'Vui lòng chọn file để upload',
      });
    }
    // MIME do client khai báo; đầu file phải khớp (chặn HTML/script đổi MIME).
    const { head, truncated } = await readFileHead(file.path);
    if (!matchesMimeSignature(file.mimetype, head, truncated)) {
      throw new BadRequestException({
        statusCode: 400,
        code: DOCUMENT_ERROR.FILE_CONTENT_MISMATCH,
        message: 'Nội dung file không khớp với loại file',
      });
    }
    // Link do server sinh; bỏ qua fileUrl client gửi kèm.
    // Bị từ chối (sai lớp, sai chi nhánh...) thì interceptor xoá file.
    return this.documentsService.create(
      actor,
      { ...dto, fileUrl: undefined },
      {
        fileUrl: documentFileUrl(file.filename),
        originalFileName: cleanOriginalName(file.originalname),
      },
    );
  }

  @Post()
  @Roles(UserRole.Admin, UserRole.Teacher)
  @ApiOperation({
    summary: 'Tạo tài liệu dạng link ngoài http/https (Giáo viên/Admin)',
  })
  create(@CurrentActor() actor: Actor, @Body() dto: CreateDocumentDto) {
    return this.documentsService.create(actor, dto);
  }

  @Get('my')
  @Roles(UserRole.Admin, UserRole.Teacher)
  @ApiOperation({ summary: 'Lấy tài liệu của giáo viên đang đăng nhập' })
  findMyDocuments(@CurrentActor() actor: Actor) {
    return this.documentsService.findMine(actor);
  }

  @Get('for-student')
  @Roles(UserRole.Student)
  @ApiOperation({
    summary: 'Lấy tài liệu cho học sinh (community + class của học sinh)',
  })
  findForStudent(@CurrentActor() actor: Actor) {
    return this.documentsService.findForStudent(actor);
  }

  @Get('community')
  @Roles(...ALL_ROLES)
  @ApiOperation({ summary: 'Lấy tất cả tài liệu cộng đồng' })
  findCommunity() {
    return this.documentsService.findCommunity();
  }

  @Get('class/:classId')
  @Roles(UserRole.Admin, UserRole.Teacher)
  @ApiOperation({ summary: 'Lấy tài liệu theo lớp (admin hoặc GV dạy lớp)' })
  @ApiParam({ name: 'classId', description: 'ID của lớp học' })
  findByClass(@CurrentActor() actor: Actor, @Param('classId') classId: string) {
    return this.documentsService.findByClass(actor, classId);
  }

  @Get('teacher/:teacherId')
  @Roles(UserRole.Admin)
  @ApiOperation({ summary: 'Lấy tài liệu theo giáo viên (Admin only)' })
  @ApiParam({ name: 'teacherId', description: 'ID của giáo viên' })
  findByTeacher(@Param('teacherId') teacherId: string) {
    return this.documentsService.findByTeacher(teacherId);
  }

  @Get(':id')
  @Roles(...ALL_ROLES)
  @ApiOperation({ summary: 'Lấy chi tiết tài liệu' })
  @ApiParam({ name: 'id', description: 'ID của tài liệu' })
  findOne(@CurrentActor() actor: Actor, @Param('id') id: string) {
    return this.documentsService.findOne(actor, id);
  }

  @Patch(':id')
  @Roles(UserRole.Admin, UserRole.Teacher)
  @ApiOperation({ summary: 'Cập nhật tài liệu' })
  @ApiParam({ name: 'id', description: 'ID của tài liệu' })
  update(
    @CurrentActor() actor: Actor,
    @Param('id') id: string,
    @Body() dto: UpdateDocumentDto,
  ) {
    return this.documentsService.update(actor, id, dto);
  }

  @Patch(':id/share-community')
  @Roles(UserRole.Admin, UserRole.Teacher)
  @ApiOperation({ summary: 'Chia sẻ tài liệu ra cộng đồng' })
  @ApiParam({ name: 'id', description: 'ID của tài liệu' })
  shareToCommunity(@CurrentActor() actor: Actor, @Param('id') id: string) {
    return this.documentsService.shareToCommunity(actor, id);
  }

  @Patch(':id/restrict-class')
  @Roles(UserRole.Admin, UserRole.Teacher)
  @ApiOperation({ summary: 'Giới hạn tài liệu chỉ cho lớp học' })
  @ApiParam({ name: 'id', description: 'ID của tài liệu' })
  restrictToClass(@CurrentActor() actor: Actor, @Param('id') id: string) {
    return this.documentsService.restrictToClass(actor, id);
  }

  @Patch(':id/download')
  @Roles(...ALL_ROLES)
  @ApiOperation({ summary: 'Tăng số lượt tải xuống' })
  @ApiParam({ name: 'id', description: 'ID của tài liệu' })
  incrementDownload(@CurrentActor() actor: Actor, @Param('id') id: string) {
    return this.documentsService.incrementDownload(actor, id);
  }

  /** Tải file qua header Authorization (không nhận token trên URL). */
  @Get(':id/file')
  @Roles(...ALL_ROLES)
  @ApiOperation({ summary: 'Tải xuống file tài liệu' })
  @ApiParam({ name: 'id', description: 'ID của tài liệu' })
  async downloadFile(
    @CurrentActor() actor: Actor,
    @Param('id') id: string,
    @Res() res: Response,
  ) {
    const { path, downloadName } = await this.documentsService.openFile(
      actor,
      id,
    );
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.download(path, downloadName, (err) => {
      if (err) this.logger.warn(`Lỗi gửi file tài liệu ${id}: ${err.message}`);
    });
  }

  @Delete(':id')
  @Roles(UserRole.Admin, UserRole.Teacher)
  @ApiOperation({ summary: 'Xóa tài liệu' })
  @ApiParam({ name: 'id', description: 'ID của tài liệu' })
  remove(@CurrentActor() actor: Actor, @Param('id') id: string) {
    return this.documentsService.remove(actor, id);
  }
}
