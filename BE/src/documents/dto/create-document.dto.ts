import {
  IsEnum,
  IsMongoId,
  IsNotEmpty,
  IsOptional,
  IsString,
  IsUrl,
  MaxLength,
} from 'class-validator';
import { DocumentVisibility } from '../schemas/document.schema';
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';

export class CreateDocumentDto {
  @ApiProperty({ description: 'Tiêu đề tài liệu' })
  @IsString()
  @IsNotEmpty()
  @MaxLength(200)
  title: string;

  @ApiPropertyOptional({ description: 'Mô tả tài liệu' })
  @IsString()
  @IsOptional()
  @MaxLength(2000)
  description?: string;

  /**
   * Chỉ dùng cho POST /documents (tài liệu dạng link ngoài). Phải là URL http(s).
   * Không nhận đường dẫn nội bộ "/uploads/..." để tránh trỏ vào file của người khác (G5a-8).
   */
  @ApiPropertyOptional({ description: 'Link tài liệu bên ngoài (http/https)' })
  @IsOptional()
  @IsUrl({ protocols: ['http', 'https'], require_protocol: true })
  @MaxLength(2000)
  fileUrl?: string;

  /**
   * Mảng id lớp. Với multipart có thể là chuỗi JSON ("[...]"), một id, hoặc nhiều field cùng tên.
   * Service kiểm tra định dạng (400 DOCUMENT_INVALID_CLASS_IDS) và quyền dạy từng lớp (404).
   */
  @ApiPropertyOptional({
    description: 'Danh sách ID lớp học được chia sẻ',
    type: [String],
  })
  @IsOptional()
  classIds?: unknown;

  @ApiPropertyOptional({
    enum: DocumentVisibility,
    description: 'Phạm vi chia sẻ: class (chỉ lớp) hoặc community (cộng đồng)',
    default: DocumentVisibility.Class,
  })
  @IsEnum(DocumentVisibility)
  @IsOptional()
  visibility?: DocumentVisibility;

  /** Chỉ admin được chọn. GV: luôn là chi nhánh của mình, gửi chi nhánh khác => 403. */
  @ApiPropertyOptional({ description: 'ID chi nhánh' })
  @IsMongoId()
  @IsOptional()
  branchId?: string;
}
