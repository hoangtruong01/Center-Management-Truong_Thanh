import { useCallback, useEffect, useRef, useState } from "react";
import {
  Text,
  StyleSheet,
  TouchableOpacity,
  ActivityIndicator,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { Ionicons } from "@expo/vector-icons";
import { Redirect, router, useLocalSearchParams } from "expo-router";
import { useAuthStore } from "@/lib/stores/auth-store";
import {
  PaymentCheck,
  usePendingPaymentsStore,
} from "@/lib/payments/pending-payments";
import { refreshFeesForCurrentUser } from "@/lib/payments/refresh-fees";
import { announcePaymentResult, receiptAction } from "@/lib/payments/use-pending-payments-check";
import { DoneScreen } from "@/components/ui/DoneScreen";
import { feeReceived } from "@/lib/done-text";
import { colors } from "@/lib/theme/colors";

/**
 * Opened by the PayOS return link:
 *   giaoduc-truongthanh://payment-result?success=..&paymentId=..&message=..
 *
 * `success` / `message` in the link are NOT trusted (anyone can open such a
 * link). The real status always comes from GET /payments/:id.
 */
type ViewState = { kind: "checking" } | (PaymentCheck & { label?: string; seen?: boolean });

const PENDING_RETRIES = 4;
const RETRY_DELAY_MS = 3000;
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

export default function PaymentResultScreen() {
  const { paymentId } = useLocalSearchParams<{ paymentId?: string }>();
  const { isAuthenticated, isLoading: authLoading } = useAuthStore();
  const check = usePendingPaymentsStore((s) => s.check);
  const claimAnnouncement = usePendingPaymentsStore((s) => s.claimAnnouncement);
  const [state, setState] = useState<ViewState>({ kind: "checking" });
  const mountedRef = useRef(true);

  // While this screen is open it is the one reporting this payment: the
  // global checker skips it. Released on close so a payment still pending
  // here gets reported later by the checker.
  useEffect(() => {
    mountedRef.current = true;
    if (!paymentId) return;
    const store = usePendingPaymentsStore.getState();
    store.ownByScreen(paymentId);
    return () => {
      mountedRef.current = false;
      usePendingPaymentsStore.getState().releaseScreen(paymentId);
    };
  }, [paymentId]);

  const runCheck = useCallback(async () => {
    if (!paymentId) return;
    setState({ kind: "checking" });
    const userId = useAuthStore.getState().user?._id;
    if (userId) await usePendingPaymentsStore.getState().load(userId);
    // Followed until its result is known (check() drops it then): a link opened
    // again later finds nothing here, and its result is shown without the show.
    const followed = usePendingPaymentsStore
      .getState()
      .items.find((p) => p.paymentId === paymentId);
    const label = followed?.label;
    // The bank webhook can arrive a few seconds after the redirect.
    let result = await check(paymentId);
    for (
      let i = 0;
      i < PENDING_RETRIES && result.kind === "pending" && mountedRef.current;
      i++
    ) {
      await sleep(RETRY_DELAY_MS);
      if (!mountedRef.current) break;
      result = await check(paymentId);
    }
    let seen = false;
    if (result.kind === "success" || result.kind === "cancelled") {
      if (result.kind === "success") refreshFeesForCurrentUser();
      // check() already stopped tracking it, so nobody else will report it:
      // shown here if the screen is still open, otherwise as a popup.
      const first = claimAnnouncement(paymentId);
      seen = !first || !followed;
      if (first && !mountedRef.current) {
        if (result.kind === "success") announcePaymentResult(label, "success", result.amount, result.receiptNo && paymentId);
        else announcePaymentResult(label, "cancelled");
      }
    }
    if (mountedRef.current) setState({ ...result, label, seen });
  }, [paymentId, check, claimAnnouncement]);

  useEffect(() => {
    if (authLoading || !isAuthenticated) return;
    runCheck();
  }, [authLoading, isAuthenticated, runCheck]);

  if (!authLoading && !isAuthenticated) {
    // Payment stays tracked for that account and is checked after login.
    return <Redirect href="/(auth)/login" />;
  }

  const goToFees = () => router.replace("/(tabs)/payments");

  if (!paymentId) {
    return (
      <Shell
        icon="help-circle"
        color={colors.muted}
        title="Không tìm thấy giao dịch"
        body="Đường dẫn không có mã giao dịch. Vui lòng mở mục Học phí để xem trạng thái."
        primary={{ label: "Xem học phí", onPress: goToFees }}
      />
    );
  }

  switch (state.kind) {
    case "checking":
      return (
        <SafeAreaView style={styles.container}>
          <ActivityIndicator size="large" color={colors.brandDark} />
          <Text style={styles.title}>Đang xác nhận giao dịch…</Text>
          <Text style={styles.body}>Vui lòng chờ trong giây lát.</Text>
        </SafeAreaView>
      );
    case "success":
      return (
        <DoneScreen
          {...feeReceived(state.label, state.amount)}
          still={state.seen}
          actions={[{ label: "Xem khoản thu", onPress: goToFees }, ...receiptAction(state.receiptNo && paymentId)]}
        />
      );
    case "cancelled":
      return (
        <Shell
          icon="close-circle"
          color={colors.red}
          title="Giao dịch không thành công"
          body="Giao dịch đã bị huỷ hoặc thất bại. Bạn chưa bị trừ tiền cho giao dịch này."
          primary={{ label: "Về học phí", onPress: goToFees }}
        />
      );
    case "not_found":
      return (
        <Shell
          icon="alert-circle"
          color={colors.muted}
          title="Không tìm thấy giao dịch"
          body="Giao dịch không thuộc tài khoản đang đăng nhập hoặc không còn tồn tại."
          primary={{ label: "Xem học phí", onPress: goToFees }}
        />
      );
    case "pending":
      return (
        <Shell
          icon="time"
          color={colors.amber}
          title="Đang chờ ngân hàng xác nhận"
          body="Nếu bạn đã chuyển khoản, ứng dụng sẽ tự kiểm tra lại và báo cho bạn. Bạn có thể kiểm tra lại ngay."
          primary={{ label: "Kiểm tra lại", onPress: runCheck }}
          secondary={{ label: "Xem học phí", onPress: goToFees }}
        />
      );
    case "error":
      return (
        <Shell
          icon="cloud-offline"
          color={colors.amber}
          title="Chưa xác nhận được giao dịch"
          body={state.message}
          primary={{ label: "Kiểm tra lại", onPress: runCheck }}
          secondary={{ label: "Xem học phí", onPress: goToFees }}
        />
      );
  }
}

function Shell({
  icon,
  color,
  title,
  body,
  primary,
  secondary,
}: {
  icon: keyof typeof Ionicons.glyphMap;
  color: string;
  title: string;
  body: string;
  primary: { label: string; onPress: () => void };
  secondary?: { label: string; onPress: () => void };
}) {
  return (
    <SafeAreaView style={styles.container}>
      <Ionicons name={icon} size={72} color={color} />
      <Text style={styles.title}>{title}</Text>
      <Text style={styles.body}>{body}</Text>
      <TouchableOpacity
        style={styles.primaryBtn}
        onPress={primary.onPress}
        accessibilityRole="button"
      >
        <Text style={styles.primaryText}>{primary.label}</Text>
      </TouchableOpacity>
      {secondary && (
        <TouchableOpacity
          style={styles.secondaryBtn}
          onPress={secondary.onPress}
          accessibilityRole="button"
        >
          <Text style={styles.secondaryText}>{secondary.label}</Text>
        </TouchableOpacity>
      )}
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: 32,
    backgroundColor: colors.white,
  },
  title: {
    marginTop: 16,
    fontSize: 20,
    fontWeight: "700",
    color: colors.ink,
    textAlign: "center",
  },
  body: {
    marginTop: 8,
    fontSize: 15,
    lineHeight: 22,
    color: colors.muted,
    textAlign: "center",
  },
  primaryBtn: {
    marginTop: 28,
    alignSelf: "stretch",
    backgroundColor: colors.brand,
    borderRadius: 14,
    paddingVertical: 14,
    alignItems: "center",
  },
  primaryText: {
    color: colors.white,
    fontSize: 16,
    fontWeight: "600",
  },
  secondaryBtn: {
    marginTop: 12,
    paddingVertical: 10,
  },
  secondaryText: {
    color: colors.brandDark,
    fontSize: 15,
    fontWeight: "600",
  },
});
