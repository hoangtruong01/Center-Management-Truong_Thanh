/**
 * SEC-03 (3.5): chính sách cho mật khẩu MỚI (đổi mật khẩu, admin tạo/đặt, đăng ký).
 * - Ít nhất 8 ký tự, tối đa 128; không ép kiểu ký tự (theo NIST SP 800-63B).
 * - Không nằm trong danh sách mật khẩu phổ biến (so sau khi trim + lowercase).
 * Đăng nhập KHÔNG áp (LoginDto giữ MinLength 6): mật khẩu cũ vẫn dùng được.
 */
import { applyDecorators } from '@nestjs/common';
import { IsString, MaxLength, MinLength, ValidateBy } from 'class-validator';

export const PASSWORD_MIN_LENGTH = 8;
export const PASSWORD_MAX_LENGTH = 128;

export const MSG_PASSWORD_TOO_SHORT = `Mật khẩu mới phải có ít nhất ${PASSWORD_MIN_LENGTH} ký tự`;
export const MSG_PASSWORD_TOO_LONG = `Mật khẩu mới tối đa ${PASSWORD_MAX_LENGTH} ký tự`;
export const MSG_PASSWORD_COMMON =
  'Mật khẩu này quá phổ biến, dễ bị đoán. Vui lòng chọn mật khẩu khác';
export const MSG_PASSWORD_PERSONAL =
  'Mật khẩu không được giống email hoặc số điện thoại';

/** Chỉ cần các mục dài từ 8 ký tự (ngắn hơn đã bị chặn bởi độ dài). */
const COMMON_PASSWORDS: ReadonlySet<string> = new Set([
  // Dãy số / lặp
  '12345678',
  '123456789',
  '1234567890',
  '0123456789',
  '9876543210',
  '87654321',
  '98765432',
  '11111111',
  '00000000',
  '22222222',
  '33333333',
  '44444444',
  '55555555',
  '66666666',
  '77777777',
  '88888888',
  '99999999',
  '12121212',
  '11223344',
  '12341234',
  '12344321',
  '11112222',
  '1234qwer',
  '123123123',
  '123321123',
  '111222333',
  '147258369',
  '159753258',
  '66668888',
  '68686868',
  '86868686',
  '88886666',
  '16888888',
  '99998888',
  '12345678910',
  '123456789a',
  'a123456789',
  '1q2w3e4r',
  '1q2w3e4r5t',
  '1qaz2wsx',
  'zaq12wsx',
  '123qweasd',
  'qweasdzxc',
  '01234567',
  // Bàn phím
  'qwertyui',
  'qwertyuiop',
  'qwerty12',
  'qwerty123',
  'qwerty1234',
  'asdfghjk',
  'asdfghjkl',
  'zxcvbnm1',
  'zxcvbnm123',
  'asdf1234',
  'qazwsxedc',
  'abcd1234',
  'abc12345',
  'abc123456',
  'abcdefgh',
  'aaaaaaaa',
  'abcabcabc',
  'a1b2c3d4',
  'aa123456',
  'a1234567',
  // Từ thông dụng (EN)
  'password',
  'password1',
  'password12',
  'password123',
  'passw0rd',
  'p@ssw0rd',
  'p@ssword',
  'iloveyou',
  'iloveyou1',
  'iloveyou123',
  'sunshine',
  'princess',
  'football',
  'baseball',
  'welcome1',
  'welcome123',
  'superman',
  'starwars',
  'whatever',
  'trustno1',
  'letmein1',
  'master123',
  'admin123',
  'admin1234',
  'administrator',
  'changeme',
  'default1',
  'computer',
  'internet',
  'michael1',
  'jennifer',
  'charlie1',
  'football1',
  'monkey123',
  'dragon123',
  'login123',
  'test1234',
  'testtest',
  'user1234',
  'guest123',
  // Tiếng Việt / bối cảnh trung tâm
  'matkhau',
  'matkhau1',
  'matkhau12',
  'matkhau123',
  'matkhau1234',
  'matkhaumoi',
  'anhyeuem',
  'anhyeuem1',
  'anhyeuem123',
  'emyeuanh',
  'emyeuanh1',
  'emyeuanh123',
  'yeuemnhieu',
  'iloveu123',
  'vietnam1',
  'vietnam123',
  'vietnam2024',
  'vietnam2025',
  'vietnam2026',
  'hanoi123',
  'saigon123',
  'hochiminh',
  'hocsinh1',
  'hocsinh123',
  'giaovien',
  'giaovien1',
  'giaovien123',
  'phuhuynh',
  'phuhuynh1',
  'phuhuynh123',
  'truongthanh',
  'truongthanh1',
  'truongthanh123',
  'trungtam1',
  'trungtam123',
  'xinchao1',
  'xinchao123',
  'conyeume',
  'yeume123',
  'nguyen123',
  'nguyenvan',
  'tranvan123',
  'levan123',
  'thanhcong',
  'thanhcong1',
  'thanhcong123',
  'binhminh',
  'hoanghon',
  'hanhphuc',
  'hanhphuc1',
  'hanhphuc123',
  'muahe2024',
  'muahe2025',
]);

/** Mật khẩu có nằm trong danh sách phổ biến không (trim + không phân biệt hoa thường). */
export function isCommonPassword(value: unknown): boolean {
  if (typeof value !== 'string') return false;
  return COMMON_PASSWORDS.has(value.trim().toLowerCase());
}

/**
 * Mật khẩu trùng/chứa phần trước @ của email (khi phần đó dài >= 4 ký tự), hoặc
 * trùng số điện thoại (chỉ so chữ số). Không phân biệt hoa thường.
 */
export function isPersonalPassword(
  password: string,
  user: { email?: string | null; phone?: string | null },
): boolean {
  const p = password.trim().toLowerCase();
  if (!p) return false;
  const local = String(user.email ?? '')
    .trim()
    .toLowerCase()
    .split('@')[0];
  if (local.length >= 4 && p.includes(local)) return true;
  const phoneDigits = String(user.phone ?? '').replace(/\D/g, '');
  const pDigits = p.replace(/\D/g, '');
  if (
    phoneDigits.length >= 8 &&
    pDigits === phoneDigits &&
    p.replace(/[\d\s+().-]/g, '') === ''
  ) {
    return true;
  }
  return false;
}

/** Mật khẩu MỚI: chuỗi, 8–128 ký tự, không phổ biến. */
export function IsNewPassword() {
  return applyDecorators(
    IsString(),
    MinLength(PASSWORD_MIN_LENGTH, { message: MSG_PASSWORD_TOO_SHORT }),
    MaxLength(PASSWORD_MAX_LENGTH, { message: MSG_PASSWORD_TOO_LONG }),
    ValidateBy({
      name: 'isNotCommonPassword',
      validator: {
        validate: (value: unknown) => !isCommonPassword(value),
        defaultMessage: () => MSG_PASSWORD_COMMON,
      },
    }),
  );
}
