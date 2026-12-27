const decimal = (value: number) =>
  value.toLocaleString("vi-VN", { maximumFractionDigits: 1 });

export const money = (amount: number) => `${amount.toLocaleString("vi-VN")} đ`;

/** "86,5 tr"; dưới một triệu thì ghi đủ "500.000 đ". */
export const shortMoney = (amount: number, unit = "tr") =>
  amount >= 1_000_000 ? `${decimal(amount / 1_000_000)} ${unit}` : money(amount);

/** Điểm trung bình thang 10, cùng cách tính với màn Tiến độ; null khi chưa có điểm. */
export function average10(grades: ReadonlyArray<{ score: number; maxScore: number }>): number | null {
  const max = grades.reduce((sum, g) => sum + g.maxScore, 0);
  return max > 0 ? (grades.reduce((sum, g) => sum + g.score, 0) / max) * 10 : null;
}

/** Điểm thang 10: "8,5"; chưa có điểm thì "—". */
export const scoreText = (score: number | null) => (score === null ? "—" : decimal(score));

/** Ghép các phần có chữ: "Hôm nay · P.305". */
export const joinText = (...parts: Array<string | false | null | undefined>) =>
  parts.filter(Boolean).join(" · ");
