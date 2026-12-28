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
