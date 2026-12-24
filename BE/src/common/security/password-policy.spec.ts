import { plainToInstance } from 'class-transformer';
import { validateSync } from 'class-validator';
import {
  IsNewPassword,
  isCommonPassword,
  isPersonalPassword,
  MSG_PASSWORD_COMMON,
  MSG_PASSWORD_TOO_SHORT,
} from './password-policy';

class Dto {
  @IsNewPassword()
  password: string;
}

const errorsOf = (password: unknown) =>
  validateSync(plainToInstance(Dto, { password })).flatMap((e) =>
    Object.values(e.constraints ?? {}),
  );

describe('password-policy (SEC-03 3.5)', () => {
  it('biên độ dài: 7 ký tự bị chặn, 8 ký tự qua', () => {
    expect(errorsOf('Ab3$xyz')).toContain(MSG_PASSWORD_TOO_SHORT);
    expect(errorsOf('Ab3$xyzw')).toEqual([]);
  });

  it('tối đa 128 ký tự', () => {
    expect(errorsOf('a'.repeat(128).replace(/^a{8}/, 'Xk9#mQ2v'))).toEqual([]);
    expect(errorsOf('Xk9#mQ2v' + 'a'.repeat(121))).not.toEqual([]);
  });

  it('không phải chuỗi → lỗi', () => {
    expect(errorsOf(12345678)).not.toEqual([]);
    expect(errorsOf(undefined)).not.toEqual([]);
  });

  it('mật khẩu phổ biến bị chặn, không phân biệt hoa thường / khoảng trắng 2 đầu', () => {
    for (const p of [
      '12345678',
      'Password',
      'MATKHAU123',
      ' iloveyou ',
      'TruongThanh123',
      '88888888',
    ]) {
      expect(isCommonPassword(p)).toBe(true);
      expect(errorsOf(p)).toContain(MSG_PASSWORD_COMMON);
    }
    expect(isCommonPassword('Ban-Mai-Xanh-7')).toBe(false);
  });

  it('không ép kiểu ký tự: chỉ chữ thường dài 8+ không phổ biến vẫn qua', () => {
    expect(errorsOf('hoabinhxanh')).toEqual([]);
  });

  it('isPersonalPassword: chứa phần trước @ (>= 4 ký tự), không phân biệt hoa thường', () => {
    const u = { email: 'Nguyen.An@gmail.com', phone: '0912 345 678' };
    expect(isPersonalPassword('nguyen.an2024', u)).toBe(true);
    expect(isPersonalPassword('XX-NGUYEN.AN-XX', u)).toBe(true);
    expect(isPersonalPassword('nguyenan2024', u)).toBe(false);
  });

  it('isPersonalPassword: phần trước @ ngắn (< 4) thì không chặn', () => {
    expect(isPersonalPassword('abc12345xyz', { email: 'abc@x.com' })).toBe(
      false,
    );
    expect(isPersonalPassword('anna2024!!', { email: 'anna@x.com' })).toBe(
      true,
    );
  });

  it('isPersonalPassword: trùng số điện thoại (chỉ so chữ số)', () => {
    const u = { email: 'a@x.com', phone: '0912-345-678' };
    expect(isPersonalPassword('0912345678', u)).toBe(true);
    expect(isPersonalPassword('0912 345 678', u)).toBe(true);
    expect(isPersonalPassword('0912345678abc', u)).toBe(false);
    expect(isPersonalPassword('09123456', { email: 'a@x.com' })).toBe(false);
  });
});
