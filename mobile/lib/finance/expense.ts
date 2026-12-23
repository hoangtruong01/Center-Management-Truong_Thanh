// POST /admin/finance/expenses (CreateExpenseDto).
// expenseDate is @IsOptional @IsDateString: a typed "24/12/2026" or an empty
// string used to give 400. The app now keeps the date as YYYY-MM-DD, accepts
// dd/mm/yyyy too, and leaves the field out when empty (server uses today).

export const MSG_EXPENSE_DATE = "Ngày chi không hợp lệ, ví dụ 24/12/2026.";

const pad = (n: number) => String(n).padStart(2, "0");

function validYmd(y: number, m: number, d: number): string | null {
  if (!(y >= 2000 && y <= 2100) || !(m >= 1 && m <= 12) || !(d >= 1 && d <= 31)) return null;
  const date = new Date(y, m - 1, d);
  if (date.getFullYear() !== y || date.getMonth() !== m - 1 || date.getDate() !== d) return null;
  return `${y}-${pad(m)}-${pad(d)}`;
}

export type ExpenseDateCheck =
  | { ok: true; value?: string }
  | { ok: false; message: string };

/** "" → no date (left out). dd/mm/yyyy or yyyy-mm-dd → YYYY-MM-DD. Anything else → error. */
export function checkExpenseDate(text: string | null | undefined): ExpenseDateCheck {
  const raw = String(text ?? "").trim();
  if (!raw) return { ok: true };
  let m = /^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})$/.exec(raw);
  if (m) {
    const v = validYmd(Number(m[3]), Number(m[2]), Number(m[1]));
    return v ? { ok: true, value: v } : { ok: false, message: MSG_EXPENSE_DATE };
  }
  m = /^(\d{4})-(\d{1,2})-(\d{1,2})$/.exec(raw);
  if (m) {
    const v = validYmd(Number(m[1]), Number(m[2]), Number(m[3]));
    return v ? { ok: true, value: v } : { ok: false, message: MSG_EXPENSE_DATE };
  }
  return { ok: false, message: MSG_EXPENSE_DATE };
}

/** Body with expenseDate only when there is one. */
export function expenseBody(data: {
  branchId: string;
  amount: number;
  description: string;
  expenseDate?: string;
}): Record<string, unknown> {
  const body: Record<string, unknown> = {
    branchId: data.branchId,
    amount: data.amount,
    description: data.description,
  };
  const date = checkExpenseDate(data.expenseDate);
  if (date.ok && date.value) body.expenseDate = date.value;
  return body;
}

/** YYYY-MM-DD → local Date at noon (for the picker), or today. */
export function ymdToDate(ymd: string | null | undefined): Date {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(ymd ?? ""));
  const d = m ? new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3])) : new Date();
  d.setHours(12, 0, 0, 0);
  return d;
}

/** Date → YYYY-MM-DD (local day). */
export const dateToYmd = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;

/** YYYY-MM-DD → dd/mm/yyyy for display ("" stays ""). */
export function ymdToVN(ymd: string | null | undefined): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(ymd ?? ""));
  return m ? `${m[3]}/${m[2]}/${m[1]}` : "";
}
