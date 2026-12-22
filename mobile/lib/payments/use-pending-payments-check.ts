import { useEffect } from "react";
import { Alert, AppState } from "react-native";
import * as Linking from "expo-linking";
import { useAuthStore } from "@/lib/stores/auth-store";
import { usePendingPaymentsStore } from "./pending-payments";
import { refreshFeesForCurrentUser } from "./refresh-fees";

/**
 * Re-checks PayOS payments left open (app killed while in the banking app,
 * return link not opened…) when the session starts and when the app comes
 * back to the foreground. Mounted once in the tab layout.
 */
export function usePendingPaymentsCheck() {
  const userId = useAuthStore((s) => s.user?._id);
  const role = useAuthStore((s) => s.user?.role);
  const canPay = role === "parent" || role === "student";

  useEffect(() => {
    if (!userId || !canPay) return;

    const run = async () => {
      const store = usePendingPaymentsStore.getState();
      if (store.items.length === 0) return;
      const finals = await store.checkAll();
      if (finals.length === 0) return;

      const toAnnounce = finals.filter(({ payment }) =>
        usePendingPaymentsStore.getState().claimAnnouncement(payment.paymentId),
      );
      if (finals.some((f) => f.result.kind === "success")) {
        refreshFeesForCurrentUser();
      }
      toAnnounce.forEach(({ payment, result }) => {
        const what = payment.label ? `"${payment.label}"` : "khoản phí";
        if (result.kind === "success") {
          Alert.alert("✅ Thanh toán thành công", `Giao dịch cho ${what} đã được xác nhận.`);
        } else {
          Alert.alert(
            "Giao dịch không thành công",
            `Giao dịch cho ${what} đã bị huỷ hoặc thất bại. Bạn chưa bị trừ tiền cho giao dịch này.`,
          );
        }
      });
    };

    usePendingPaymentsStore.getState().load(userId).then(run);
    const sub = AppState.addEventListener("change", (s) => {
      if (s === "active") run();
    });
    // Coming back through the PayOS return link: app/payment-result shows the
    // outcome of that payment, so no popup for it here.
    const linkSub = Linking.addEventListener("url", ({ url }) => {
      const id = url.includes("payment-result")
        ? Linking.parse(url).queryParams?.paymentId
        : undefined;
      if (typeof id === "string") {
        usePendingPaymentsStore.getState().claimAnnouncement(id);
      }
    });
    return () => {
      sub.remove();
      linkSub.remove();
    };
  }, [userId, canPay]);
}
