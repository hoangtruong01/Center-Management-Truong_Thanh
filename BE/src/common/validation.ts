import {
  BadRequestException,
  ValidationPipe,
  ValidationPipeOptions,
} from '@nestjs/common';

/** Mã chung cho lỗi dữ liệu gửi lên sai dạng (id, enum, độ dài...). */
export const VALIDATION_FAILED = 'VALIDATION_FAILED';

/** ValidationPipe của Nest, thêm `code` vào body 400. `message` vẫn là mảng câu lỗi như cũ. */
export class AppValidationPipe extends ValidationPipe {
  constructor(options: ValidationPipeOptions = {}) {
    super({
      whitelist: true,
      forbidNonWhitelisted: true,
      transform: true,
      ...options,
    });
    const build = this.exceptionFactory;
    this.exceptionFactory = (errors) => {
      const err: unknown = build(errors);
      if (!(err instanceof BadRequestException)) return err;
      return new BadRequestException({
        ...(err.getResponse() as object),
        code: VALIDATION_FAILED,
      });
    };
  }
}

/** Ô chọn để trống thường được gửi thành "": coi như không gửi. */
export const emptyToUndefined = ({ value }: { value: unknown }) =>
  value === '' ? undefined : value;
