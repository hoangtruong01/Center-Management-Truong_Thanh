import { IsOptional, IsString } from 'class-validator';
import { CursorPageDto } from '../../common/pagination/cursor';

export class ListMessagesDto extends CursorPageDto {
  /** Người trò chuyện cùng. Thiếu thì 400 CHAT_WITH_REQUIRED (xem ChatService.list). */
  @IsOptional()
  @IsString()
  with?: string;
}
