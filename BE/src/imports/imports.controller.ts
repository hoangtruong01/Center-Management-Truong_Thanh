import {
  Controller,
  Post,
  Get,
  Query,
  Body,
  UseGuards,
  UseInterceptors,
  UploadedFile,
  Res,
  BadRequestException,
  Header,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import type { Response } from 'express';
import {
  ApiTags,
  ApiOperation,
  ApiConsumes,
  ApiBody,
  ApiBearerAuth,
} from '@nestjs/swagger';
import { ImportsService } from './imports.service';
import { IMPORTABLE_ROLES, ImportUsersDto } from './dto/import-users.dto';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { RolesGuard } from '../common/guards/roles.guard';
import { Roles } from '../common/decorators/roles.decorator';
import { CurrentActor, type Actor } from '../common/authz';
import { UserRole } from '../common/enums/role.enum';
import {
  FILE_HEAD_BYTES,
  matchesMimeSignature,
} from '../common/files/file-signature';
import { UploadedFileCleanupInterceptor } from '../common/files/uploaded-file-cleanup.interceptor';

const XLSX_MIME =
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
const XLS_MIME = 'application/vnd.ms-excel';
const CSV_MIMES = ['text/csv', 'application/csv'];
/** Loại file được nhận. XLS_MIME vì một số máy gửi MIME này cho file .xlsx. */
const ALLOWED_MIMES = [XLSX_MIME, XLS_MIME];

/** Mã lỗi cố định để app không dựa vào câu chữ. Đều là 400. */
export const IMPORT_ERROR = {
  /** Không gửi file. */
  FILE_REQUIRED: 'IMPORT_FILE_REQUIRED',
  /** Không phải file Excel (CSV có mã riêng bên dưới). */
  FILE_TYPE_UNSUPPORTED: 'IMPORT_FILE_TYPE_UNSUPPORTED',
  /**
   * Nội dung không khớp loại khai báo: Excel không phải khung ZIP của .xlsx
   * (gồm cả .xls đời cũ, trình đọc không hiểu), CSV không phải văn bản UTF-8.
   */
  FILE_CONTENT_MISMATCH: 'IMPORT_FILE_CONTENT_MISMATCH',
  /** CSV không được nhận: dấu ngăn cách và bảng mã mỗi máy một kiểu, dễ đọc sai. */
  FILE_CSV_UNSUPPORTED: 'IMPORT_FILE_CSV_UNSUPPORTED',
} as const;

const SAVE_AS_XLSX =
  'Vui lòng mở file bằng Excel, lưu lại dạng .xlsx rồi tải lên.';

@ApiTags('Imports')
@ApiBearerAuth()
@Controller('imports')
@UseGuards(JwtAuthGuard, RolesGuard)
export class ImportsController {
  constructor(private readonly importsService: ImportsService) { }

  @Post('users')
  @Roles(UserRole.Admin)
  // Báo cáo import có mật khẩu tạm (SEC-03 3.1): không cho cache.
  @Header('Cache-Control', 'no-store')
  @UseInterceptors(
    FileInterceptor('file', {
      limits: { fileSize: 5 * 1024 * 1024 }, // 5MB max
      fileFilter: (req, file, cb) => {
        // CSV đi tiếp để assertFileContent từ chối bằng câu hướng dẫn riêng.
        if ([...ALLOWED_MIMES, ...CSV_MIMES].includes(file.mimetype)) {
          cb(null, true);
        } else {
          cb(
            new BadRequestException({
              statusCode: 400,
              code: IMPORT_ERROR.FILE_TYPE_UNSUPPORTED,
              message: `Chỉ nhận file Excel .xlsx. ${SAVE_AS_XLSX}`,
            }),
            false,
          );
        }
      },
    }),
    // Hiện dùng bộ nhớ (không ghi đĩa); nếu đổi sang diskStorage thì file vẫn được dọn khi lỗi.
    UploadedFileCleanupInterceptor,
  )
  @ApiOperation({
    summary: 'Import users từ file Excel .xlsx (không nhận .xls, .csv)',
  })
  @ApiConsumes('multipart/form-data')
  @ApiBody({
    schema: {
      type: 'object',
      properties: {
        file: { type: 'string', format: 'binary' },
        role: { type: 'string', enum: ['student', 'teacher', 'parent'] },
        branchId: { type: 'string' },
        classId: { type: 'string' },
      },
      required: ['file', 'role', 'branchId'],
    },
  })
  async importUsers(
    @UploadedFile() file: Express.Multer.File,
    @Body() dto: ImportUsersDto,
    @CurrentActor() admin: Actor,
  ) {
    if (!file) {
      throw new BadRequestException({
        statusCode: 400,
        code: IMPORT_ERROR.FILE_REQUIRED,
        message: 'Vui lòng upload file',
      });
    }
    this.assertFileContent(file);
    return this.importsService.importUsers(
      file.buffer,
      file.mimetype,
      dto,
      admin.id,
    );
  }

  /**
   * SEC-05: kiểm nội dung trước khi giải nén/đọc, bất kể MIME client khai báo.
   * - Excel (xlsx, và xls vì một số máy gửi MIME này cho file .xlsx): phải là khung ZIP.
   * - CSV: văn bản UTF-8 (có/không BOM), không có byte 0. Hệ thống không nhận CSV,
   *   nên CSV hợp lệ trả mã riêng để app hướng dẫn lưu lại dạng .xlsx.
   */
  private assertFileContent(file: Express.Multer.File): void {
    const buffer = file.buffer ?? Buffer.alloc(0);
    const head = buffer.subarray(0, FILE_HEAD_BYTES);
    const truncated = buffer.length > FILE_HEAD_BYTES;
    const isCsv = CSV_MIMES.includes(file.mimetype);

    if (!matchesMimeSignature(isCsv ? 'text/csv' : XLSX_MIME, head, truncated)) {
      throw new BadRequestException({
        statusCode: 400,
        code: IMPORT_ERROR.FILE_CONTENT_MISMATCH,
        message: isCsv
          ? 'Nội dung file không phải CSV dạng văn bản UTF-8.'
          : `Nội dung file không phải Excel .xlsx. ${SAVE_AS_XLSX}`,
      });
    }
    if (isCsv) {
      throw new BadRequestException({
        statusCode: 400,
        code: IMPORT_ERROR.FILE_CSV_UNSUPPORTED,
        message: `Không nhận file CSV. ${SAVE_AS_XLSX}`,
      });
    }
  }

  @Get('template')
  @Roles(UserRole.Admin)
  @ApiOperation({ summary: 'Tải template Excel theo role' })
  async downloadTemplate(@Query('role') role: UserRole, @Res() res: Response) {
    if (!role || !(IMPORTABLE_ROLES as readonly string[]).includes(role)) {
      throw new BadRequestException('Role không hợp lệ');
    }

    const buffer = await this.importsService.generateTemplate(role);
    const filename = `template_${role}_${Date.now()}.xlsx`;

    res.setHeader(
      'Content-Type',
      'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    );
    res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
    res.send(buffer);
  }
}
