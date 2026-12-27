import { IsOptional, IsString, MaxLength } from 'class-validator';

export class ArchiveDto {
  @IsOptional()
  @IsString()
  @MaxLength(500)
  reason?: string;
}
