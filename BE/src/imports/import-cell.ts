import type { Cell } from 'exceljs';

/** Ô không lấy được giá trị: ô lỗi (#N/A, #REF!) hoặc công thức chưa có kết quả. */
export const UNREADABLE = Symbol('unreadable');

const has = (value: object, key: string): boolean => key in value;

/**
 * ExcelJS trả chữ thường, số, ngày ở dạng đơn giản, còn liên kết, chữ nhiều định dạng, công thức
 * và ô lỗi là object, có thể lồng nhau (liên kết chứa chữ nhiều định dạng).
 */
function unwrap(value: unknown): unknown {
  if (value === null || value === undefined) return '';
  if (typeof value !== 'object') return value;
  if (value instanceof Date) {
    return Number.isNaN(value.getTime()) ? UNREADABLE : value;
  }
  const v = value as Record<string, unknown>;
  if (Array.isArray(v.richText)) {
    return (v.richText as { text?: string }[])
      .map((r) => r.text ?? '')
      .join('');
  }
  if (has(v, 'hyperlink')) {
    const text = unwrap(v.text);
    return typeof text === 'string'
      ? text.trim().replace(/^mailto:/i, '')
      : text;
  }
  // Công thức ra chữ rỗng cũng vào đây: ExcelJS không phân biệt với công thức chưa tính.
  if (has(v, 'formula') || has(v, 'sharedFormula')) {
    return v.result === undefined || v.result === null
      ? UNREADABLE
      : unwrap(v.result);
  }
  return UNREADABLE;
}

/**
 * Ô có định dạng phần trăm (0%, 0.00%): Excel lưu 0,5 và hiện 50%.
 * Bỏ phần chữ trong ngoặc kép vì ở đó % chỉ là chữ: ô lưu 50 và hiện 50%.
 * Kiểu viết 0\% thì ExcelJS bỏ mất dấu \ khi đọc nên không phân biệt được: ô lưu 50 bị báo lỗi dòng.
 */
const isPercentFormat = (numFmt?: string): boolean =>
  (numFmt ?? '').replace(/"[^"]*"/g, '').includes('%');

/**
 * Nơi duy nhất đọc giá trị ô khi nhập Excel: trả chữ, số, ngày, true/false như người dùng nhìn
 * thấy (số có định dạng % trả "50%"), hoặc UNREADABLE. Không bao giờ trả object của ExcelJS.
 */
export function readImportCell(cell: Cell): unknown {
  const value = unwrap(cell.value);
  if (typeof value !== 'number' || !isPercentFormat(cell.numFmt)) return value;
  // toPrecision: 0,55 x 100 ra 55,00000000000001 do cách máy lưu số lẻ.
  return `${Number((value * 100).toPrecision(12))}%`;
}
