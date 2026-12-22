import { useAuthStore } from "@/lib/stores/auth-store";
import { usePaymentRequestsStore } from "@/lib/stores/payment-requests-store";

/** Reload the fee list of the signed-in student/parent after a payment changed. */
export async function refreshFeesForCurrentUser() {
  const role = useAuthStore.getState().user?.role;
  const store = usePaymentRequestsStore.getState();
  try {
    if (role === "parent") {
      await store.fetchChildrenRequests();
    } else if (role === "student") {
      await Promise.all([store.fetchMyRequests(), store.fetchAllMyRequests()]);
    }
  } catch (e) {
    console.error("[payments] refresh fees failed", e);
  }
}
