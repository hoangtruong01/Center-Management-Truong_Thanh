import { Injectable, Logger, OnApplicationBootstrap } from '@nestjs/common';
import { ValidateBy, ValidationOptions } from 'class-validator';

/**
 * Ảnh đại diện chỉ nhận ảnh trên Cloudinary của trung tâm:
 *   https://res.cloudinary.com/<CLOUDINARY_CLOUD_NAME>/image/upload/...
 * Chưa đặt env CLOUDINARY_CLOUD_NAME: vẫn nhận mọi https://res.cloudinary.com/<cloud>/image/upload/
 * (cảnh báo 1 lần lúc khởi động) để đổi ảnh không bị vỡ khi quên đặt env.
 * Chỉ kiểm khi GHI; dữ liệu cũ giữ nguyên.
 */
export const AVATAR_URL_MAX_LENGTH = 500;
export const AVATAR_URL_MESSAGE =
  'Ảnh đại diện phải là ảnh tải lên Cloudinary của trung tâm (https://res.cloudinary.com/...)';

const CLOUD_NAME_RE = /^[A-Za-z0-9_-]+$/;

/** Tên cloud từ env (đọc mỗi lần để test/đổi env không phải khởi động lại). Sai định dạng => coi như chưa đặt. */
export function configuredCloudName(): string | undefined {
  const raw = process.env.CLOUDINARY_CLOUD_NAME?.trim();
  return raw && CLOUD_NAME_RE.test(raw) ? raw : undefined;
}

export function isAllowedAvatarUrl(value: unknown): boolean {
  if (typeof value !== 'string' || value.length > AVATAR_URL_MAX_LENGTH) {
    return false;
  }
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    return false;
  }
  if (
    url.protocol !== 'https:' ||
    url.hostname !== 'res.cloudinary.com' ||
    url.port !== '' ||
    url.username !== '' ||
    url.password !== ''
  ) {
    return false;
  }
  const [, cloud, kind, action] = url.pathname.split('/');
  if (!cloud || !CLOUD_NAME_RE.test(cloud)) return false;
  if (kind !== 'image' || action !== 'upload') return false;
  const expected = configuredCloudName();
  return expected ? cloud === expected : true;
}

/** Decorator class-validator cho các trường avatarUrl. */
export function IsAllowedAvatarUrl(options?: ValidationOptions) {
  return ValidateBy(
    {
      name: 'isAllowedAvatarUrl',
      validator: {
        validate: (value: unknown) => isAllowedAvatarUrl(value),
        defaultMessage: () => AVATAR_URL_MESSAGE,
      },
    },
    options,
  );
}

/** Cảnh báo 1 lần lúc khởi động nếu chưa đặt CLOUDINARY_CLOUD_NAME. */
@Injectable()
export class AvatarUrlConfigCheck implements OnApplicationBootstrap {
  private readonly logger = new Logger('AvatarUrl');

  onApplicationBootstrap(): void {
    if (!configuredCloudName()) {
      this.logger.warn(
        'CLOUDINARY_CLOUD_NAME chưa đặt (hoặc sai định dạng): avatarUrl đang nhận mọi cloud trên res.cloudinary.com. Hãy đặt env này.',
      );
    }
  }
}
