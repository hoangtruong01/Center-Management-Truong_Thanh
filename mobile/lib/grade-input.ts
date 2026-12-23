/**
 * Score input helpers for teacher grading.
 *
 * Vietnamese keyboards and habits use a comma as the decimal separator
 * ("8,5"), but parseFloat("8,5") === 8 — the half point was silently lost.
 */

export type ScoreCheck =
  | { ok: true; value: number | null } // null = left empty (not graded)
  | { ok: false; error: string };

const MAX_DECIMALS = 2;

/** Parse "8,5" / "8.5" / " 9 " into a number. Returns NaN when not a number. */
export function parseScoreText(text: string): number {
  const normalized = text.trim().replace(",", ".");
  if (!/^\d+(\.\d+)?$/.test(normalized)) return NaN;
  return Number(normalized);
}

/** Validate one student's score against the sheet's max score. */
export function checkScore(text: string, maxScore: number): ScoreCheck {
  if (text.trim() === "") return { ok: true, value: null };

  const value = parseScoreText(text);
  if (Number.isNaN(value)) {
    return { ok: false, error: "Điểm không hợp lệ" };
  }
  if (value < 0 || value > maxScore) {
    return { ok: false, error: `Điểm phải từ 0 đến ${maxScore}` };
  }
  const decimals = text.trim().replace(",", ".").split(".")[1]?.length ?? 0;
  if (decimals > MAX_DECIMALS) {
    return { ok: false, error: `Tối đa ${MAX_DECIMALS} chữ số thập phân` };
  }
  return { ok: true, value };
}

/** Validate the "max score" of a new grading sheet. */
export function checkMaxScore(text: string): ScoreCheck {
  const value = parseScoreText(text);
  if (Number.isNaN(value) || value <= 0) {
    return { ok: false, error: "Điểm tối đa phải là số lớn hơn 0" };
  }
  // Same limit as the API (CreateGradingSheetDto: @Max(100))
  if (value > 100) {
    return { ok: false, error: "Điểm tối đa không được vượt quá 100" };
  }
  return { ok: true, value };
}
