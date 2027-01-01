/** A fee named by a notification link: /(tabs)/payments?child=<student>&request=<fee>. */
import type { ChildPaymentRequests, StudentPaymentRequest } from "@/lib/stores/payment-requests-store";

export interface LinkedFee {
  fee: StudentPaymentRequest;
  /** Parent only: whose fee it is. */
  childId?: string;
}

/** Only among the fees the account can see; an unknown id gives null. */
export function linkedFee(
  link: { child?: string; request?: string },
  own: StudentPaymentRequest[] | null,
  children: ChildPaymentRequests[],
): LinkedFee | null {
  if (!link.request) return null;
  const mine = (own ?? []).find((f) => f._id === link.request);
  if (mine) return { fee: mine };
  for (const c of children) {
    if (link.child && c.studentId !== link.child) continue;
    const fee = c.requests.find((f) => f._id === link.request);
    if (fee) return { fee, childId: c.studentId };
  }
  return null;
}

/** `child` of the link, for a notification that does not say itself whom it is about. */
export function childOfLink(route?: string | null): string | null {
  const id = /^\/\(tabs\)\/payments\?(?:.*&)?child=([A-Za-z0-9]+)(?:&|$)/.exec(route ?? "");
  return id ? id[1] : null;
}
