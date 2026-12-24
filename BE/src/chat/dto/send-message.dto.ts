import { Transform } from 'class-transformer';
import {
  IsBoolean,
  IsMongoId,
  IsNotEmpty,
  IsString,
  MaxLength,
} from 'class-validator';

export const CHAT_MESSAGE_MAX_LENGTH = 2000;

const trim = ({ value }: { value: unknown }) =>
  typeof value === 'string' ? value.trim() : value;

export class SendMessageDto {
  @IsMongoId()
  receiverId: string;

  @Transform(trim)
  @IsString()
  @IsNotEmpty()
  @MaxLength(CHAT_MESSAGE_MAX_LENGTH)
  content: string;
}

export class MarkAsReadDto {
  @IsMongoId()
  otherUserId: string;
}

export class TypingDto {
  @IsMongoId()
  receiverId: string;

  @IsBoolean()
  isTyping: boolean;
}

export class ConversationDto {
  @IsMongoId()
  otherUserId: string;
}
