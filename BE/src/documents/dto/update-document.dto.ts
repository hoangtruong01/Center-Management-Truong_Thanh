import { OmitType, PartialType } from '@nestjs/swagger';
import { CreateDocumentDto } from './create-document.dto';

/** Không đổi được file/link của tài liệu đã tạo (G5a-8). Gửi fileUrl => 400. */
export class UpdateDocumentDto extends PartialType(
  OmitType(CreateDocumentDto, ['fileUrl'] as const),
) {}
