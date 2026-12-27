import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { IsOptional, IsString, MaxLength } from 'class-validator';

export class LogoutDto {
  @ApiProperty({ description: 'Refresh token của máy đang đăng xuất' })
  @IsString({ message: 'Thiếu refresh token' })
  refreshToken: string;

  @ApiPropertyOptional({
    description: 'Expo push token của máy, để máy này không nhận thông báo nữa',
  })
  @IsOptional()
  @IsString({ message: 'Token thông báo không hợp lệ' })
  @MaxLength(200, { message: 'Token thông báo không hợp lệ' })
  pushToken?: string;
}
