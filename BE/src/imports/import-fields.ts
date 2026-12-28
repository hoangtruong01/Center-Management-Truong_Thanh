import { SUBJECT_LIST } from '../common/enums/subject.enum';
import { subjectNames } from '../common/subject-codes';
import { vnDateKey } from '../utils/vn-time';

const DATE_HOW_TO = 'Ghi theo ngày/tháng/năm, ví dụ 15/01/2010.';

/**
 * Ngày sinh trong file nhập. Chữ hiểu là ngày/tháng/năm (kiểu Việt Nam) hoặc 2010-01-15; không đưa
 * thẳng vào `new Date` vì 05/01/2010 sẽ thành ngày 1 tháng 5. Kết quả là 0 giờ UTC của ngày đó,
 * giống ngày web gửi lên, nên đọc theo giờ Việt Nam vẫn đúng ngày.
 */
export function readBirthDate(raw: unknown): { value?: Date; error?: string } {
  let parts: number[];
  let shown: string;
  if (raw instanceof Date) {
    // Ô ngày: ExcelJS trả giờ trong ô theo UTC, làm tròn giây vì Excel lưu giờ dạng số lẻ.
    const at = new Date(Math.round(raw.getTime() / 1000) * 1000);
    parts = [at.getUTCFullYear(), at.getUTCMonth() + 1, at.getUTCDate()];
    shown = [parts[2], parts[1], parts[0]].join('/');
  } else {
    shown = String(raw ?? '').trim();
    if (!shown) return {};
    const vn = /^(\d{1,2})([/.-])(\d{1,2})\2(\d{4})$/.exec(shown);
    const iso = /^(\d{4})-(\d{1,2})-(\d{1,2})$/.exec(shown);
    if (vn) parts = [Number(vn[4]), Number(vn[3]), Number(vn[1])];
    else if (iso) parts = iso.slice(1).map(Number);
    else {
      return {
        error: `Ngày sinh "${shown}" không đọc được. ${DATE_HOW_TO}`,
      };
    }
  }

  const [year, month, day] = parts;
  const value = new Date(Date.UTC(year, month - 1, day));
  // Date tự đẩy 31/02 sang tháng 3, nên phải so lại từng phần.
  if (value.getUTCMonth() !== month - 1 || value.getUTCDate() !== day) {
    return { error: `Ngày sinh "${shown}" không có thật. ${DATE_HOW_TO}` };
  }
  if (year < 1900) {
    return { error: `Ngày sinh "${shown}" trước năm 1900. ${DATE_HOW_TO}` };
  }
  if (value.toISOString().slice(0, 10) > vnDateKey(new Date())) {
    return { error: `Ngày sinh "${shown}" ở tương lai. ${DATE_HOW_TO}` };
  }
  return { value };
}

/**
 * Ô kiểu số làm mất số 0 đầu của số di động (912345678). Chỉ thêm lại khi đúng 9 chữ số và đúng
 * đầu số di động Việt Nam; ô chữ và số khác giữ nguyên.
 */
export function readPhone(raw: unknown): string | undefined {
  if (!raw) return undefined;
  const text = String(raw).trim();
  return typeof raw === 'number' && /^[35789]\d{8}$/.test(text)
    ? `0${text}`
    : text;
}

const SUBJECT_BY_LOWER_NAME = new Map(
  SUBJECT_LIST.map((name) => [name.normalize('NFC').toLowerCase(), name]),
);

/** Các môn trong một ô, ngăn bằng dấu phẩy, chấm phẩy hoặc xuống dòng. Môn tự đặt giữ nguyên. */
export function readSubjects(raw: unknown): string[] {
  const names = String(raw ?? '')
    .normalize('NFC')
    .split(/[,;\n]/)
    .map((name) => name.trim())
    .filter(Boolean)
    .map((name) => SUBJECT_BY_LOWER_NAME.get(name.toLowerCase()) ?? name);
  return subjectNames(names);
}

const nameKey = (name: string): string =>
  name.normalize('NFC').trim().replace(/\s+/g, ' ').toLowerCase();

/**
 * Tài khoản luôn vào cơ sở đang chọn trên màn hình. Cột "Cơ sở" trong file chỉ để đối chiếu:
 * khác tên thì trả câu báo lỗi, để trống thì bỏ qua.
 */
export function branchMismatch(
  raw: unknown,
  selected: string,
): string | undefined {
  const inFile = String(raw ?? '').trim();
  if (!inFile || nameKey(inFile) === nameKey(selected)) return undefined;
  return `Cơ sở trong file là "${inFile}" nhưng đang chọn nhập vào "${selected}". Chọn lại cơ sở hoặc sửa cột Cơ sở.`;
}
