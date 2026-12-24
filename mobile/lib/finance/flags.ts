/**
 * Admin payroll screen (app/(tabs)/admin/payroll.tsx) calls
 * GET /admin/finance/payroll, which the backend does not have yet, and the
 * split rule (BE-16) is not decided. Hidden until both exist. The teacher's
 * own payslips (/payroll, my-payouts) are not affected.
 */
export const ADMIN_PAYROLL_ENABLED = false;
