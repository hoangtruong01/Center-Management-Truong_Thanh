import { IsIn, IsNotEmpty, IsOptional, IsString, Matches, MaxLength } from 'class-validator';
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { PUSH_PLATFORMS, type PushPlatform } from '../schemas/push-token.schema';

/** ExponentPushToken[xxx] hoặc ExpoPushToken[xxx]. */
export const EXPO_PUSH_TOKEN_REGEX = /^Expo(nent)?PushToken\[[A-Za-z0-9_-]+\]$/;

export class DeletePushTokenDto {
  @ApiProperty({ example: 'ExponentPushToken[xxxxxxxxxxxxxxxxxxxxxx]' })
  @IsString({ message: 'Token thông báo không hợp lệ' })
  @IsNotEmpty({ message: 'Thiếu token thông báo' })
  @MaxLength(200, { message: 'Token thông báo không hợp lệ' })
  @Matches(EXPO_PUSH_TOKEN_REGEX, { message: 'Token thông báo không hợp lệ' })
  token: string;
}

export class RegisterPushTokenDto extends DeletePushTokenDto {
  @ApiProperty({ enum: PUSH_PLATFORMS })
  @IsIn(PUSH_PLATFORMS, { message: 'Nền tảng chỉ nhận ios hoặc android' })
  platform: PushPlatform;

  @ApiPropertyOptional({ description: 'Mã thiết bị do app tự sinh, để quản lý thiết bị' })
  @IsOptional()
  @IsString({ message: 'Mã thiết bị không hợp lệ' })
  @MaxLength(200, { message: 'Mã thiết bị quá dài' })
  deviceId?: string;
}
