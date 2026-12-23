// Score typed by the teacher when grading a submission (POST /grades/assignment).
// Server rules (GradeAssignmentDto + grades.service): a number, at most
// 2 decimal places, not negative, not above the assignment's maxScore.
// "8,5" and "8.5" are both accepted.

export const MSG_SCORE_REQUIRED = "Vui lòng nhập điểm.";
export const MSG_SCORE_NOT_NUMBER = "Điểm phải là số, ví dụ 8 hoặc 8,5.";
export const MSG_SCORE_DECIMALS = "Điểm chỉ được tối đa 2 chữ số thập phân, ví dụ 8,25.";

const show = (value: number) =>
  Number.isInteger(value) ? String(value) : String(value).replace(".", ",");

export const scoreTooHigh = (max: number) => `Điểm không được lớn hơn ${show(max)}.`;

/** Number, or NaN when the text is not a plain non-negative number. */
export function parseScore(text: string): number {
  const normalized = String(text ?? "").trim().replace(",", ".");
  if (!/^\d+(\.\d+)?$/.test(normalized)) return NaN;
  return Number(normalized);
}

/** Error to show under the field, or null. Empty text is not an error yet. */
export function scoreError(text: string, max: number): string | null {
  const raw = String(text ?? "").trim();
  if (raw === "") return null;
  const score = parseScore(raw);
  if (Number.isNaN(score)) return MSG_SCORE_NOT_NUMBER;
  const decimals = raw.replace(",", ".").split(".")[1] ?? "";
  if (decimals.length > 2) return MSG_SCORE_DECIMALS;
  if (typeof max === "number" && Number.isFinite(max) && max > 0 && score > max) return scoreTooHigh(max);
  return null;
}
