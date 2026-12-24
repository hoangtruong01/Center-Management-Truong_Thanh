/**
 * Teacher payout as GET /admin/finance/payroll/my-payouts returns it
 * (teacher-payout.schema.ts, timestamps on): the notify date is `paymentDate`,
 * the confirm date is `confirmationDate`, the note is `note`.
 */
export function payoutNotifiedAt(p: { paymentDate?: string; createdAt?: string }): string | undefined {
  return p.paymentDate || p.createdAt || undefined;
}

export function payoutConfirmedAt(p: { confirmationDate?: string }): string | undefined {
  return p.confirmationDate || undefined;
}
