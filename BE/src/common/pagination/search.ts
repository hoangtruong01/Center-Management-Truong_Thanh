import type { FilterQuery } from 'mongoose';
import { escapeRegex } from '../email-match';
import { storedCodesMatching } from '../subject-codes';

const ACCENTED = [
  'aàáảãạăằắẳẵặâầấẩẫậ',
  'dđ',
  'eèéẻẽẹêềếểễệ',
  'iìíỉĩị',
  'oòóỏõọôồốổỗộơờớởỡợ',
  'uùúủũụưừứửữự',
  'yỳýỷỹỵ',
];
const ANY_ACCENT = new Map(ACCENTED.map((group) => [group[0], `[${group}]`]));

/**
 * Mẫu tìm "có chứa", không phân biệt hoa thường. Chữ gõ không dấu khớp cả chữ có dấu
 * ("nguyen" ra "Nguyễn"); chữ gõ có dấu chỉ khớp đúng dấu đó. Trống thì `null`.
 */
export function searchPattern(q?: string): RegExp | null {
  const text = q?.normalize('NFC').trim().toLowerCase();
  if (!text) return null;
  const words = text
    .split(/\s+/)
    .map((word) =>
      [...escapeRegex(word)].map((c) => ANY_ACCENT.get(c) ?? c).join(''),
    );
  return new RegExp(words.join('\\s+'), 'i');
}

/** Trường lưu tên môn. Bản ghi cũ có thể còn lưu mã của app ("math") thay cho tên. */
const SUBJECT_FIELDS = ['subject', 'classSubject', 'subjectName'];

/** Điều kiện một trong các trường khớp `q`; `{}` nếu không tìm gì. */
export function searchIn(
  q: string | undefined,
  fields: readonly string[],
): FilterQuery<unknown> {
  const pattern = searchPattern(q);
  if (!pattern) return {};
  const codes = storedCodesMatching(pattern);
  return {
    $or: [
      ...fields.map((f) => ({ [f]: pattern })),
      ...(codes ? fields : [])
        .filter((f) => SUBJECT_FIELDS.includes(f))
        .map((f) => ({ [f]: codes })),
    ],
  };
}
