import { useEffect } from "react";
import { Alert, AppState } from "react-native";
import * as Linking from "expo-linking";
import { router } from "expo-router";
import { feeReceived } from "@/lib/done-text";
import { celebrate } from "@/lib/stores/done-store";
import { useAuthStore } from "@/lib/stores/auth-store";
import { usePendingPaymentsStore } from "./pending-payments";
import { refreshFeesForCurrentUser } from "./refresh-fees";

/** "Xem biên lai", for a payment that has one. */
export const receiptAction = (paymentId?: string) =>
  paymentId ? [{ label: "Xem biên lai", onPress: () => router.push({ pathname: "/receipt/[id]", params: { id: paymentId } }) }] : [];

/** Tells a final result found outside the payment-result screen. */
export function announcePaymentResult(
  label: string | undefined,
  kind: "success" | "cancelled",
  amount?: number,
  /** Payment whose receipt can be seen. */
  receiptOf?: string,
) {
  const what = label ? `"${label}"` : "khoản phí";
  if (kind === "success") {
    celebrate({
      ...feeReceived(label, amount),
      actions: [{ label: "Xem khoản thu", onPress: () => router.push("/(tabs)/payments") }, ...receiptAction(receiptOf), { label: "Đóng" }],
    });
  } else {
    Alert.alert(
      "Giao dịch không thành công",
      `Giao dịch cho ${what} đã bị huỷ hoặc thất bại. Bạn chưa bị trừ tiền cho giao dịch này.`,
    );
  }
}

/**
 * Re-checks PayOS payments left open (app killed while in the banking app,
 * return link not opened…) when the session starts and when the app comes
 * back to the foreground. Mounted once in the tab layout.
 */
export function usePendingPaymentsCheck() {
  const userId = useAuthStore((s) => s.user?._id);
  const role = useAuthStore((s) => s.user?.role);
  // Not while the account must change its default password (server says 403).
  const mustChangePassword = useAuthStore((s) => s.mustChangePassword);
  const canPay = (role === "parent" || role === "student") && !mustChangePassword;

  useEffect(() => {
    if (!userId || !canPay) return;

    const run = async () => {
      const store = usePendingPaymentsStore.getState();
      if (store.items.length === 0) return;
      const finals = await store.checkAll();
      if (finals.length === 0) return;

      const toAnnounce = finals.filter(({ payment }) => {
        const s = usePendingPaymentsStore.getState();
        // The return screen opened while we were checking: it shows the result.
        if (s.ownedByScreen[payment.paymentId]) return false;
        return s.claimAnnouncement(payment.paymentId);
      });
      if (finals.some((f) => f.result.kind === "success")) {
        refreshFeesForCurrentUser();
      }
      toAnnounce.forEach(({ payment, result }) => {
        if (result.kind === "success") {
          announcePaymentResult(payment.label, "success", result.amount, result.receiptNo && payment.paymentId);
        }
        else if (result.kind === "cancelled") announcePaymentResult(payment.label, "cancelled");
      });
    };

    usePendingPaymentsStore.getState().load(userId).then(run);
    const sub = AppState.addEventListener("change", (s) => {
      if (s === "active") run();
    });
    // Coming back through the PayOS return link: app/payment-result shows the
    // outcome of that payment, so the checker skips it while that screen is
    // open. Not marked as announced: if the screen only gets "pending" or an
    // error, the result must still be reported later (the screen releases it
    // when it closes). The link event can come before the screen mounts and
    // before AppState "active", hence owning it here too.
    const linkSub = Linking.addEventListener("url", ({ url }) => {
      const id = url.includes("payment-result")
        ? Linking.parse(url).queryParams?.paymentId
        : undefined;
      if (typeof id === "string") {
        usePendingPaymentsStore.getState().ownByScreen(id);
      }
    });
    return () => {
      sub.remove();
      linkSub.remove();
    };
  }, [userId, canPay]);
}
