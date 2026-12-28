import type { Cell } from 'exceljs';

/**
 * Ô có định dạng phần trăm (0%, 0.00%): Excel lưu 0,5 và hiện 50%.
 * Bỏ phần chữ trong ngoặc kép vì ở đó % chỉ là chữ: ô lưu 50 và hiện 50%.
 * Kiểu viết 0\% thì ExcelJS bỏ mất dấu \ khi đọc nên không phân biệt được: ô lưu 50 bị báo lỗi dòng.
 */
const isPercentFormat = (numFmt?: string): boolean =>
  (numFmt ?? '').replace(/"[^"]*"/g, '').includes('%');

/** Giá trị một ô: số có định dạng % trả đúng như người dùng nhìn thấy ("50%"). */
export function readImportCell(cell: Cell): unknown {
  // Ô công thức: lấy kết quả Excel đã tính sẵn trong file.
  const raw: unknown = cell.result ?? cell.value;
  if (typeof raw !== 'number') return cell.value ?? '';
  // toPrecision: 0,55 x 100 ra 55,00000000000001 do cách máy lưu số lẻ.
  return isPercentFormat(cell.numFmt)
    ? `${Number((raw * 100).toPrecision(12))}%`
    : raw;
}

const HOW_TO = 'Ghi số nguyên từ 1 đến 100 kèm dấu %, ví dụ 50%.';

/**
 * Phần trăm học bổng trong file nhập. Ô trống thì không có mức.
 * Số từ 0 đến 1 mà không có dấu % thì báo lỗi, không đoán: 0,5 có thể là 50% hoặc 0,5%,
 * 1 có thể là 1% hoặc 100%.
 */
export function readScholarshipPercent(raw: unknown): {
  value?: number;
  error?: string;
} {
  const text =
    typeof raw === 'string' || typeof raw === 'number'
      ? String(raw).trim()
      : raw
        ? '?'
        : '';
  if (!text) return {};

  const match = /^(\d+(?:[.,]\d+)?)\s*(%?)$/.exec(text);
  if (!match) {
    return { error: `Phần trăm học bổng không đọc được. ${HOW_TO}` };
  }
  const value = Number(match[1].replace(',', '.'));
  if (!match[2] && value <= 1) {
    return {
      error: `Phần trăm học bổng "${text}" không rõ là bao nhiêu phần trăm. ${HOW_TO}`,
    };
  }
  if (!Number.isInteger(value) || value > 100) {
    return { error: `Phần trăm học bổng "${text}" không hợp lệ. ${HOW_TO}` };
  }
  return { value };
}
