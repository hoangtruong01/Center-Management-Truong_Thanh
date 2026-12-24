/**
 * GET /admin/finance/class-health returns paidRate as a ratio 0..1
 * (finance.service.ts: paidCount / totalStudents), not a percentage.
 */
export function paidRateText(rate: number | null | undefined): string {
  const n = Number(rate);
  if (!Number.isFinite(n) || n <= 0) return "0%";
  return `${Math.round(Math.min(n, 1) * 100)}%`;
}
