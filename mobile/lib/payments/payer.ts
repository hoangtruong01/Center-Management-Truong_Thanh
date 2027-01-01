// Who a payment is for.
// A parent must send studentId: without it the server looks for fees owned by
// the parent's own id, finds none and answers 400. The server checks that the
// studentId is one of the parent's children (payments.service.ts).
// A student paying for themselves never sends studentId.

export type PayMethod = "PAYOS" | "FAKE" | "CASH";

export const MSG_ONE_STUDENT = "Mỗi lần thanh toán cho một học sinh";
export const MSG_NO_CHILD = "Chưa xác định được học sinh cần thanh toán.";

export interface PayableRequest {
  _id: string;
  studentId?: string | null;
}

export type PayerCheck =
  | { ok: true; studentId?: string }
  | { ok: false; message: string };

const idOf = (v: unknown): string => {
  if (typeof v === "string") return v;
  if (v && typeof v === "object" && "_id" in (v as any)) return String((v as any)._id);
  return "";
};

/**
 * role: the signed-in user's role.
 * childStudentId: the child whose section the parent is paying from.
 * requests: the fees in this payment.
 */
export function resolvePayer(
  role: string | undefined,
  childStudentId: string | null | undefined,
  requests: PayableRequest[],
): PayerCheck {
  if (role !== "parent") return { ok: true };

  const child = childStudentId ? String(childStudentId) : "";
  if (!child) return { ok: false, message: MSG_NO_CHILD };

  // Every fee must belong to that one child (fees of several children → stop).
  const owners = new Set(
    requests.map((r) => idOf(r.studentId)).filter((id) => id.length > 0),
  );
  if (owners.size > 1 || (owners.size === 1 && !owners.has(child))) {
    return { ok: false, message: MSG_ONE_STUDENT };
  }
  return { ok: true, studentId: child };
}

/**
 * Body for POST /payments/create. studentId only when given.
 * expectedAmount: total on screen; the server refuses when the fee is another
 * amount by now. Left out when it is not a whole number, which the server rejects.
 */
export function createPaymentBody(params: {
  requestIds: string[];
  method: PayMethod;
  studentId?: string;
  expectedAmount?: number;
}): Record<string, unknown> {
  const body: Record<string, unknown> = {
    requestIds: params.requestIds,
    method: params.method,
    platform: "mobile",
  };
  if (params.studentId) body.studentId = params.studentId;
  if (Number.isSafeInteger(params.expectedAmount)) body.expectedAmount = params.expectedAmount;
  return body;
}
