import { Subject } from './enums/subject.enum';

/**
 * Mã môn app mobile gửi thay cho tên. Tên trong `Subject` là chuẩn duy nhất; bản app đang cài
 * vẫn gửi mã nên phần đổi khi ghi phải giữ lâu dài.
 */
const SUBJECT_BY_CODE = new Map<string, Subject>([
  ['math', Subject.Math],
  ['literature', Subject.Literature],
  ['english', Subject.English],
  ['physics', Subject.Physics],
  ['chemistry', Subject.Chemistry],
  ['biology', Subject.Biology],
  ['history', Subject.History],
  ['geography', Subject.Geography],
  ['informatics', Subject.IT],
  ['other', Subject.Other],
]);

/** Tên chuẩn nếu là mã cũ; giá trị khác (kể cả môn trung tâm tự đặt) giữ nguyên. */
export const subjectName = (value: string): string =>
  SUBJECT_BY_CODE.get(value) ?? value;

/** Đổi nhiều môn, bỏ môn lặp ("math" và "Toán" là một). */
export const subjectNames = (values: string[]): string[] => [
  ...new Set(values.map(subjectName)),
];

/** `@Transform` cho trường môn học trong DTO, một môn hoặc danh sách môn. */
export const toSubjectName = ({ value }: { value: unknown }): unknown =>
  Array.isArray(value) ? subjectNames(value) : subjectName(value as string);

const codesOf = (matches: (name: string) => boolean): string[] =>
  [...SUBJECT_BY_CODE].filter(([, name]) => matches(name)).map(([c]) => c);

/** Mọi cách một môn đang được lưu: tên chuẩn và mã cũ chưa dọn. */
export function subjectVariants(subject: string): string[] {
  const name = subjectName(subject);
  return [name, ...codesOf((n) => n === name)];
}

/** Khớp trường đang lưu mã, một mã hoặc nhiều môn nối bằng ", " như `Payment.subjectName`. */
const storedCodes = (codes: string[]) =>
  new RegExp(`(^|, )(${codes.join('|')})(, |$)`);

export const ANY_STORED_CODE = storedCodes([...SUBJECT_BY_CODE.keys()]);

/** Mẫu tìm mã của những môn có tên khớp `pattern`: gõ "toán" vẫn ra bản ghi còn lưu "math". */
export function storedCodesMatching(pattern: RegExp): RegExp | null {
  const codes = codesOf((name) => pattern.test(name));
  return codes.length > 0 ? storedCodes(codes) : null;
}
