/**
 * Numbers shown to users when data may be missing: "—" instead of 0, NaN or
 * "12/ học sinh". Pure module (Intl only) so it can be unit-tested in Node.
 */
import { DASH } from "./date";

const isNum = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v);

/** The class has a size limit worth showing. */
export const hasClassLimit = (max: unknown): max is number => isNum(max) && max > 0;

/** "12/30" when the class has a limit, else "12". */
export function classSizeText(count: unknown, max: unknown): string {
  const n = isNum(count) && count > 0 ? Math.floor(count) : 0;
  return hasClassLimit(max) ? `${n}/${max}` : `${n}`;
}

/** Width of the fill bar, 0–100; 0 when the class has no limit. */
export function classFillPercent(count: unknown, max: unknown): number {
  if (!hasClassLimit(max)) return 0;
  const n = isNum(count) && count > 0 ? count : 0;
  return Math.min(100, Math.round((n / max) * 100));
}

/** "1.500.000 ₫"; missing / not a number → "—". */
export function moneyText(amount: unknown): string {
  if (!isNum(amount)) return DASH;
  return new Intl.NumberFormat("vi-VN", { style: "currency", currency: "VND", maximumFractionDigits: 0 }).format(amount);
}

/** Short amount for a tile: "13,5 tr", "15 tr", "1,2 tỷ", "500K"; the same on every screen. */
export function compactMoney(amount: unknown): string {
  if (!isNum(amount)) return DASH;
  const n = Math.abs(amount);
  const sign = amount < 0 ? "-" : "";
  const short = (unit: number) => decimalText(Math.round((n / unit) * 10) / 10);
  if (n >= 999_950_000) return `${sign}${short(1e9)} tỷ`;
  if (n >= 999_500) return `${sign}${short(1e6)} tr`;
  if (n >= 1000) return `${sign}${Math.round(n / 1000)}K`;
  return `${sign}${n}`;
}

/** "1.500.000"; missing / not a number → null (caller decides what to show). */
export function plainNumber(amount: unknown): string | null {
  return isNum(amount) ? new Intl.NumberFormat("vi-VN").format(amount) : null;
}

/** Decimal comma, as written in Vietnamese: 8.5 → "8,5". */
export const decimalText = (value: number, digits?: number): string =>
  (digits === undefined ? String(value) : value.toFixed(digits)).replace(".", ",");

/** Fixed decimals ("8,5"), or "—" when missing. */
export function fixedOrDash(value: unknown, digits: number): string {
  return isNum(value) ? decimalText(value, digits) : DASH;
}
