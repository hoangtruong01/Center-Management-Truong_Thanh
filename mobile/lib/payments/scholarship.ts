/**
 * "Học bổng" line of a fee, for students and parents. Taken off either as a
 * percent or as an amount (then scholarshipPercent is 0): only the money tells.
 * The kind of scholarship is never shown to families.
 */
export function scholarshipLine(fee: { discountAmount?: number; scholarshipPercent?: number }) {
  const amount = fee.discountAmount ?? 0;
  if (!(amount > 0)) return null;
  const percent = fee.scholarshipPercent ?? 0;
  return { label: percent > 0 ? `Học bổng ${String(percent).replace(".", ",")}%` : "Học bổng", amount };
}
