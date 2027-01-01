/**
 * GET /admin/finance/class-health returns paidRate as a ratio 0..1
 * (finance.service.ts: paidCount / students who have to pay), not a percentage.
 */
export function paidRateText(rate: number | null | undefined): string {
  const n = Number(rate);
  if (!Number.isFinite(n) || n <= 0) return "0%";
  return `${Math.round(Math.min(n, 1) * 100)}%`;
}

/** "3/5 HS": paid, of those who have to pay (a waived fee is not counted). */
export const paidOfText = (c: { paidCount: number; totalStudents: number; waivedCount?: number }): string =>
  `${c.paidCount}/${c.totalStudents - (c.waivedCount ?? 0)} HS`;
