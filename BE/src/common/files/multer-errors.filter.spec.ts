import { BadRequestException, PayloadTooLargeException } from '@nestjs/common';
import { MulterError } from 'multer';
import { multerErrorToHttp } from './multer-errors.filter';

describe('multerErrorToHttp', () => {
  it('sai tên trường (multer 2.3+: "Unexpected file field") => 400, không phải 500', () => {
    const e = multerErrorToHttp(new MulterError('LIMIT_UNEXPECTED_FILE', 'avatar'));
    expect(e).toBeInstanceOf(BadRequestException);
    expect(e.getStatus()).toBe(400);
  });

  it('quá dung lượng => 413', () => {
    expect(multerErrorToHttp(new MulterError('LIMIT_FILE_SIZE', 'file'))).toBeInstanceOf(
      PayloadTooLargeException,
    );
  });

  it.each(['LIMIT_FIELD_NESTING', 'LIMIT_FIELD_ARRAY_INDEX', 'LIMIT_FILE_COUNT', 'INVALID_FIELD_NAME'])(
    '%s => 400',
    (code) => {
      expect(multerErrorToHttp(new MulterError(code as never)).getStatus()).toBe(400);
    },
  );
});
