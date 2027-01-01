import { useState, useRef, useEffect } from "react";
import {
  View,
  Text,
  StyleSheet,
  Modal,
  TouchableOpacity,
  TouchableWithoutFeedback,
  ActivityIndicator,
  Alert,
  Linking,
  AppState,
  AppStateStatus,
} from "react-native";
import { LinearGradient } from "expo-linear-gradient";
import { Ionicons } from "@expo/vector-icons";
import { IconText } from "@/components/ui/IconText";
import {
  usePaymentsStore,
  PaymentMethod,
  CreatePaymentResult,
} from "@/lib/stores/payments-store";
import { StudentPaymentRequest } from "@/lib/stores/payment-requests-store";
import { usePendingPaymentsStore } from "@/lib/payments/pending-payments";
import { receiptAction } from "@/lib/payments/use-pending-payments-check";
import { friendlyError } from "@/lib/errors";
import { CASH_NOTED, feeName, feeReceived } from "@/lib/done-text";
import { resolvePayer } from "@/lib/payments/payer";
import { celebrate, showDone } from "@/lib/stores/done-store";
import { colors, tones, type Tone } from "@/lib/theme/colors";
import { isOverdueFee } from "@/lib/payments/overdue";
import { scholarshipLine } from "@/lib/payments/scholarship";
import { Chip } from "@/components/home/HomeCard";

// ==========================================================================
// Types
// ==========================================================================
interface PaymentModalProps {
  visible: boolean;
  onClose: () => void;
  request: StudentPaymentRequest | null;
  onSuccess: () => void;
  /** Role of the signed-in user (parent pays for a child). */
  payerRole?: string;
  /** Parent only: the child whose section the fee was opened from. */
  childStudentId?: string | null;
}

// ==========================================================================
// Payment method configs
// ==========================================================================
const ENABLE_FAKE_PAYMENT =
  process.env.EXPO_PUBLIC_ENABLE_FAKE_PAYMENT === "true";

const PAYMENT_METHODS: Array<{
  id: PaymentMethod;
  label: string;
  description: string;
  icon: keyof typeof Ionicons.glyphMap;
  tone: Tone;
}> = [
  {
    id: "PAYOS",
    label: "PayOS",
    description: "Thanh toán online – QR Code / Banking App",
    icon: "qr-code-outline",
    tone: "brand",
  },
  ...(ENABLE_FAKE_PAYMENT
    ? [
        {
          id: "FAKE" as PaymentMethod,
          label: "Thanh toán Demo",
          description: "Giả lập thanh toán (dùng để kiểm tra)",
          icon: "laptop-outline" as keyof typeof Ionicons.glyphMap,
          tone: "violet" as Tone,
        },
      ]
    : []),
  {
    id: "CASH",
    label: "Tiền mặt",
    description: "Thanh toán tại quầy thu ngân trung tâm",
    icon: "cash-outline",
    tone: "green",
  },
];

// ==========================================================================
// Format helpers
// ==========================================================================
const formatCurrency = (amount: number) =>
  new Intl.NumberFormat("vi-VN", {
    style: "currency",
    currency: "VND",
    maximumFractionDigits: 0,
  }).format(amount);

// ==========================================================================
// Main component
// ==========================================================================
export default function PaymentModal({
  visible,
  onClose,
  request,
  onSuccess,
  payerRole,
  childStudentId,
}: PaymentModalProps) {
  const [selectedMethod, setSelectedMethod] = useState<PaymentMethod | null>(
    null,
  );
  const [step, setStep] = useState<
    "select" | "processing" | "fake_confirm" | "payos_waiting"
  >("select");
  const [pendingFake, setPendingFake] = useState<{ paymentId: string } | null>(
    null,
  );
  const [pendingPayOS, setPendingPayOS] = useState<{
    paymentId: string;
  } | null>(null);
  const [isPolling, setIsPolling] = useState(false);

  const appStateRef = useRef<AppStateStatus>(AppState.currentState);
  const pollIntervalRef = useRef<ReturnType<typeof setInterval> | null>(null);
  // Use ref to avoid stale closure in setInterval
  const pendingPayOSRef = useRef<{ paymentId: string } | null>(null);
  const isPollingRef = useRef(false);
  // Guards against a double tap on "Thanh toán"
  const payingRef = useRef(false);
  // Set when the PayOS return link opened app/payment-result: that screen
  // shows the outcome, this modal just closes.
  const handedOverRef = useRef(false);
  // The modal was closed: async work still running (create / polling) must
  // not reopen a waiting state or pop messages on a closed modal.
  const closedRef = useRef(false);
  // A final result was already handled (avoid a 2nd onSuccess from a late check)
  const finishedRef = useRef(false);
  // One status check at a time (slow network: interval ticks could overlap)
  const checkingRef = useRef(false);

  const { createPayment, confirmFakePayment, isLoading } = usePaymentsStore();
  const trackPayment = usePendingPaymentsStore((s) => s.track);
  const checkTrackedPayment = usePendingPaymentsStore((s) => s.check);
  const claimAnnouncement = usePendingPaymentsStore((s) => s.claimAnnouncement);

  // PayOS sends the user back with giaoduc-truongthanh://payment-result?...
  // Expo Router opens app/payment-result for it; close this modal so it does
  // not cover that screen.
  useEffect(() => {
    if (step !== "payos_waiting") return;
    const sub = Linking.addEventListener("url", ({ url }) => {
      if (url.includes("payment-result")) {
        handedOverRef.current = true;
        handleClose();
      }
    });
    return () => sub.remove();
  }, [step]);

  // -------------------------------------------------------------------------
  // Cleanup polling on unmount
  // -------------------------------------------------------------------------
  useEffect(() => {
    return () => {
      if (pollIntervalRef.current) clearInterval(pollIntervalRef.current);
    };
  }, []);

  // Listen for app returning from background (after PayOS browser)
  useEffect(() => {
    if (step !== "payos_waiting") return;

    const subscription = AppState.addEventListener(
      "change",
      (nextState: AppStateStatus) => {
        if (
          appStateRef.current.match(/inactive|background/) &&
          nextState === "active"
        ) {
          // User came back from browser → start polling
          startPolling();
        }
        appStateRef.current = nextState;
      },
    );

    return () => subscription.remove();
  }, [step, pendingPayOS]);

  // -------------------------------------------------------------------------
  // Poll payment status (for PayOS return)
  // -------------------------------------------------------------------------
  // Returns true when polling should stop (final result or a reported error).
  const checkPaymentStatus = async (paymentId: string): Promise<boolean> => {
    if (finishedRef.current || closedRef.current) return true;
    const result = await checkTrackedPayment(paymentId);
    // The return deep link opened app/payment-result, which shows the result:
    // don't pop a second message from here. Same if the modal was closed.
    if (handedOverRef.current || closedRef.current || finishedRef.current) {
      return true;
    }

    if (result.kind === "success") {
      finishedRef.current = true;
      stopPolling();
      if (claimAnnouncement(paymentId)) {
        const fee = request && feeName(request);
        celebrate({ ...feeReceived(fee || undefined, result.amount), actions: [{ label: "Xem khoản thu" }, ...receiptAction(result.receiptNo && paymentId)] });
      }
      handleClose();
      onSuccess();
      return true;
    }
    if (result.kind === "cancelled" || result.kind === "not_found") {
      finishedRef.current = true;
      stopPolling();
      if (claimAnnouncement(paymentId)) {
        Alert.alert(
          "Giao dịch không thành công",
          "Giao dịch đã bị huỷ hoặc thất bại. Bạn chưa bị trừ tiền cho giao dịch này.",
          [{ text: "Đóng", onPress: handleClose }],
        );
      } else {
        handleClose();
      }
      return true;
    }
    if (result.kind === "error") {
      // Previously swallowed: the parent waited 30s and nothing was said.
      stopPolling();
      Alert.alert("Chưa xác nhận được giao dịch", result.message, [
        { text: "Để sau", style: "cancel" },
        { text: "Thử lại", onPress: () => startPolling() },
      ]);
      return true;
    }
    return false;
  };

  const startPolling = async () => {
    // Guard: don't start if already polling or no paymentId
    if (isPollingRef.current) return;
    const paymentId = pendingPayOSRef.current?.paymentId;
    if (!paymentId) {
      return;
    }

    isPollingRef.current = true;
    setIsPolling(true);

    // Check immediately first (don't wait 3s)
    checkingRef.current = true;
    const done = await checkPaymentStatus(paymentId);
    checkingRef.current = false;
    if (done) return;
    if (closedRef.current) {
      stopPolling();
      return;
    }

    // Then poll every 3s up to 10 times
    let count = 0;
    pollIntervalRef.current = setInterval(async () => {
      if (checkingRef.current) return; // previous check still running
      count++;
      checkingRef.current = true;
      const finished = await checkPaymentStatus(paymentId);
      checkingRef.current = false;
      if (finished) return;
      if (count >= 10) {
        stopPolling();
        // Still pending after ~30s: the payment stays tracked and is checked
        // again whenever the app opens, so tell the parent it is not lost.
        Alert.alert(
          "Chưa nhận được xác nhận",
          "Ngân hàng chưa xác nhận giao dịch. Nếu bạn đã chuyển khoản, ứng dụng sẽ tự kiểm tra lại và báo cho bạn. Bạn cũng có thể bấm \"Kiểm tra\" lần nữa.",
        );
      }
    }, 3000);
  };

  const stopPolling = () => {
    if (pollIntervalRef.current) {
      clearInterval(pollIntervalRef.current);
      pollIntervalRef.current = null;
    }
    isPollingRef.current = false;
    setIsPolling(false);
  };

  // Reset when closed
  const handleClose = () => {
    closedRef.current = true;
    stopPolling();
    setSelectedMethod(null);
    setStep("select");
    setPendingFake(null);
    setPendingPayOS(null);
    pendingPayOSRef.current = null;
    onClose();
  };

  // -------------------------------------------------------------------------
  // Main handler
  // -------------------------------------------------------------------------
  const handlePay = async () => {
    if (!selectedMethod || !request) return;
    // A quick double tap used to create two payments (the second cancels the first)
    if (payingRef.current) return;
    if (selectedMethod === "FAKE" && !ENABLE_FAKE_PAYMENT) {
      Alert.alert(
        "Không khả dụng",
        "Phương thức demo đã bị tắt trên môi trường này.",
      );
      return;
    }
    // Parent: pay for the child being viewed, one child per payment.
    const payer = resolvePayer(payerRole, childStudentId, [request]);
    if (!payer.ok) {
      Alert.alert("Chưa thanh toán được", payer.message);
      return;
    }

    payingRef.current = true;
    handedOverRef.current = false;
    closedRef.current = false;
    finishedRef.current = false;
    try {
      setStep("processing");
      const result: CreatePaymentResult = await createPayment({
        requestIds: [request._id],
        method: selectedMethod,
        studentId: payer.studentId,
        expectedAmount: request.finalAmount,
      });

      if (selectedMethod === "PAYOS") {
        const url = result.paymentUrl;
        if (!url) throw new Error("Không nhận được link PayOS");
        // Closed while the payment was being created: don't open the bank page
        // or leave the modal stuck in "waiting" for the next fee.
        if (closedRef.current) return;
        // Store paymentId in BOTH state and ref (ref avoids stale closure)
        const payInfo = { paymentId: result.paymentId };
        setPendingPayOS(payInfo);
        pendingPayOSRef.current = payInfo;
        // Remember it on the phone: if the app is killed while the parent is in
        // the banking app, it is checked again on next launch. Passing the fee
        // id drops older payments for the same fee (the server cancels them).
        await trackPayment(result.paymentId, feeName(request), request._id);
        // Open in browser
        await Linking.openURL(url);
        // Switch to waiting screen
        setStep("payos_waiting");
      } else if (selectedMethod === "FAKE") {
        // FAKE: Don't open URL (localhost won't work on phone)
        // Just show confirm buttons directly
        setPendingFake({ paymentId: result.paymentId });
        setStep("fake_confirm");
      } else {
        // CASH
        handleClose();
        onSuccess();
        showDone(CASH_NOTED);
      }
    } catch (err: any) {
      const message = friendlyError(err, "Có lỗi xảy ra khi tạo giao dịch");
      if (err?.code === "CHARGE_AMOUNT_CHANGED") {
        // Never sent again by the app: the family looks at the new amount and decides.
        const now = err.currentAmount;
        Alert.alert(
          "Số tiền vừa thay đổi",
          Number.isFinite(now)
            ? `Khoản này hiện là ${formatCurrency(now)}, trước đó là ${formatCurrency(request.finalAmount)}. Giao dịch chưa được tạo. Bạn xem lại số mới rồi bấm thanh toán.`
            : message,
          [
            {
              text: "Xem số mới",
              onPress: () => {
                handleClose();
                onSuccess();
              },
            },
          ],
        );
      } else if (err?.code === "CHARGE_NOT_PAYABLE") {
        // One code for a fee paid, cancelled, waived or waiting for approval again: say no more than that.
        Alert.alert(
          "Chưa thanh toán được",
          "Khoản này vừa được đóng, huỷ, miễn hoặc đang chờ trung tâm duyệt. Danh sách sẽ được cập nhật.",
          [
            {
              text: "Đóng",
              onPress: () => {
                handleClose();
                onSuccess();
              },
            },
          ],
        );
      } else if (message.toLowerCase().includes("đã được thanh toán")) {
        // A server without that code. Paid meanwhile (other device / other parent): refresh the list. It
        // says "không hợp lệ hoặc đã được thanh toán" for a cancelled or waived fee too.
        const [title, text] = message.includes("không hợp lệ hoặc")
          ? ["Khoản này không còn phải đóng", "Khoản này vừa được đóng, huỷ hoặc miễn. Danh sách sẽ được cập nhật."]
          : ["Khoản phí đã được thanh toán", "Khoản phí này đã được thanh toán trước đó. Danh sách sẽ được cập nhật."];
        Alert.alert(title, text, [
          {
            text: "Đóng",
            onPress: () => {
              handleClose();
              onSuccess();
            },
          },
        ]);
      } else if (err?.code === "PAYMENT_REQUEST_NOT_PAYABLE" || err?.code === "PAYMENT_REQUEST_GONE") {
        // Cancelled by the center, no longer there, or replaced by another payment, while the
        // link was being created: show the server's text and refresh the list.
        Alert.alert("Chưa thanh toán được", message, [
          {
            text: "Đóng",
            onPress: () => {
              handleClose();
              onSuccess();
            },
          },
        ]);
      } else {
        Alert.alert("Lỗi", message);
        setStep("select");
      }
    } finally {
      payingRef.current = false;
    }
  };

  // -------------------------------------------------------------------------
  // Fake payment confirm
  // -------------------------------------------------------------------------
  const handleFakeConfirm = async (status: "SUCCESS" | "CANCELLED") => {
    if (!pendingFake) return;
    try {
      setStep("processing");
      const result = await confirmFakePayment(pendingFake.paymentId, status);
      if (status === "SUCCESS") {
        celebrate({ ...feeReceived(request ? feeName(request) : undefined, request?.finalAmount), actions: [{ label: "Xem khoản thu" }] });
        handleClose();
        onSuccess();
      } else {
        Alert.alert("Đã huỷ giao dịch", result.message, [
          { text: "Đóng", onPress: handleClose },
        ]);
      }
    } catch (err: any) {
      Alert.alert("Lỗi", friendlyError(err, "Chưa xác nhận được giao dịch. Vui lòng thử lại."));
      setStep("select");
    }
  };

  if (!request) return null;
  const scholarship = scholarshipLine(request);

  return (
    <Modal
      visible={visible}
      transparent
      animationType="slide"
      onRequestClose={handleClose}
    >
      <TouchableWithoutFeedback onPress={handleClose}>
        <View style={styles.backdrop} />
      </TouchableWithoutFeedback>

      <View style={styles.sheet}>
        {/* Handle bar */}
        <View style={styles.handleBar} />

        {/* ---- STEP: SELECT METHOD ---- */}
        {step === "select" && (
          <>
            {/* Header */}
            <View style={styles.header}>
              <View>
                <IconText icon="card" tone="brand" style={styles.headerTitle}>Thanh toán học phí</IconText>
                <Text style={styles.headerSub} numberOfLines={1}>
                  {request.title}
                </Text>
              </View>
              <TouchableOpacity onPress={handleClose} style={styles.closeBtn} accessibilityRole="button" accessibilityLabel="Đóng">
                <Ionicons name="close" size={22} color={colors.muted} />
              </TouchableOpacity>
            </View>

            {/* Amount card */}
            <LinearGradient
              colors={[colors.brandDark, colors.brand]}
              style={styles.amountCard}
              start={{ x: 0, y: 0 }}
              end={{ x: 1, y: 0 }}
            >
              <View style={styles.amountHead}>
                <Text style={styles.amountLabel}>Số tiền cần thanh toán</Text>
                {isOverdueFee(request) && <Chip text="Quá hạn" tone="red" />}
              </View>
              <Text style={styles.amountValue}>
                {formatCurrency(request.finalAmount)}
              </Text>
              {scholarship && (
                <View style={styles.discountChip}>
                  <Ionicons name="pricetag" size={12} color={colors.green} />
                  <Text style={styles.discountChipText}>
                    {scholarship.label}: giảm {formatCurrency(scholarship.amount)}
                  </Text>
                </View>
              )}
            </LinearGradient>

            {/* Method list */}
            <Text style={styles.sectionTitle}>Chọn phương thức thanh toán</Text>
            {PAYMENT_METHODS.map((m) => (
              <TouchableOpacity
                key={m.id}
                style={[
                  styles.methodCard,
                  selectedMethod === m.id && styles.methodCardSelected,
                ]}
                onPress={() => setSelectedMethod(m.id)}
                activeOpacity={0.75}
              >
                <View
                  style={[
                    styles.methodIcon,
                    { backgroundColor: tones[m.tone].soft },
                  ]}
                >
                  <Ionicons name={m.icon} size={22} color={tones[m.tone].color} />
                </View>
                <View style={styles.methodInfo}>
                  <Text style={styles.methodLabel}>{m.label}</Text>
                  <Text style={styles.methodDesc}>{m.description}</Text>
                </View>
                <View
                  style={[
                    styles.radioOuter,
                    selectedMethod === m.id && {
                      borderColor: colors.brand,
                    },
                  ]}
                >
                  {selectedMethod === m.id && <View style={styles.radioInner} />}
                </View>
              </TouchableOpacity>
            ))}

            {/* Pay button */}
            <TouchableOpacity
              style={[styles.payBtn, !selectedMethod && styles.payBtnDisabled]}
              disabled={!selectedMethod}
              onPress={handlePay}
              activeOpacity={0.85}
            >
              {selectedMethod ? (
                <LinearGradient
                  colors={[colors.brand, colors.brandDark]}
                  style={styles.payBtnGradient}
                  start={{ x: 0, y: 0 }}
                  end={{ x: 1, y: 0 }}
                >
                  <Ionicons name="wallet" size={20} color={colors.white} />
                  <Text style={styles.payBtnText}>
                    Thanh toán{" "}
                    {selectedMethod === "PAYOS"
                      ? "qua PayOS"
                      : selectedMethod === "FAKE"
                        ? "Demo"
                        : "Tiền mặt"}
                  </Text>
                </LinearGradient>
              ) : (
                <View style={styles.payBtnInner}>
                  <Text style={[styles.payBtnText, { color: colors.muted }]}>
                    Chọn phương thức để tiếp tục
                  </Text>
                </View>
              )}
            </TouchableOpacity>
          </>
        )}

        {/* ---- STEP: PROCESSING ---- */}
        {step === "processing" && (
          <View style={styles.processingContainer}>
            <ActivityIndicator size="large" color={colors.brand} />
            <Text style={styles.processingTitle}>Đang xử lý...</Text>
            <Text style={styles.processingDesc}>
              Vui lòng không tắt ứng dụng
            </Text>
          </View>
        )}

        {/* ---- STEP: FAKE CONFIRM ---- */}
        {step === "fake_confirm" && pendingFake && (
          <>
            <View style={styles.header}>
              <IconText icon="flask" tone="violet" style={styles.headerTitle}>Xác nhận Demo Payment</IconText>
            </View>

            <View style={styles.fakeInfoBox}>
              <Ionicons name="laptop-outline" size={40} color={colors.violet} />
              <Text style={styles.fakeInfoTitle}>
                Giả lập kết quả thanh toán
              </Text>
              <Text style={styles.fakeInfoDesc}>
                Chọn kết quả để mô phỏng giao dịch demo:
              </Text>
              <Text style={styles.fakeTxnId}>
                Mã GD: {pendingFake.paymentId.slice(-8).toUpperCase()}
              </Text>
            </View>

            <TouchableOpacity
              style={styles.fakeSuccessBtn}
              onPress={() => handleFakeConfirm("SUCCESS")}
              activeOpacity={0.85}
            >
              <LinearGradient
                colors={[colors.green, colors.green]}
                style={styles.fakeBtnGradient}
                start={{ x: 0, y: 0 }}
                end={{ x: 1, y: 0 }}
              >
                <Ionicons name="checkmark-circle" size={20} color={colors.white} />
                <Text style={styles.fakeBtnText}>Xác nhận thành công</Text>
              </LinearGradient>
            </TouchableOpacity>

            <TouchableOpacity
              style={styles.fakeCancelBtn}
              onPress={() => handleFakeConfirm("CANCELLED")}
              activeOpacity={0.85}
            >
              <Ionicons name="close-circle-outline" size={20} color={colors.red} />
              <Text style={styles.fakeCancelText}>Huỷ giao dịch</Text>
            </TouchableOpacity>
          </>
        )}

        {/* ---- STEP: PAYOS WAITING ---- */}
        {step === "payos_waiting" && pendingPayOS && (
          <>
            <View style={styles.header}>
              <IconText icon="phone-portrait" tone="brand" style={styles.headerTitle}>Đang chờ thanh toán</IconText>
            </View>

            <View style={styles.fakeInfoBox}>
              {isPolling ? (
                <ActivityIndicator size="large" color={colors.brand} />
              ) : (
                <Ionicons name="qr-code-outline" size={48} color={colors.brand} />
              )}
              <Text style={styles.fakeInfoTitle}>
                {isPolling ? "Đang kiểm tra..." : "Đã mở trang PayOS"}
              </Text>
              <Text style={styles.fakeInfoDesc}>
                {isPolling
                  ? "Hệ thống đang xác nhận giao dịch của bạn"
                  : "Hoàn tất thanh toán trên trình duyệt rồi nhấn nút bên dưới"}
              </Text>
              <Text style={styles.fakeTxnId}>
                Mã GD: {pendingPayOS.paymentId.slice(-8).toUpperCase()}
              </Text>
            </View>

            <TouchableOpacity
              style={[styles.fakeSuccessBtn, isPolling && { opacity: 0.6 }]}
              onPress={startPolling}
              disabled={isPolling}
              activeOpacity={0.85}
            >
              <LinearGradient
                colors={[colors.brand, colors.brandDark]}
                style={styles.fakeBtnGradient}
                start={{ x: 0, y: 0 }}
                end={{ x: 1, y: 0 }}
              >
                {isPolling ? (
                  <ActivityIndicator size="small" color={colors.white} />
                ) : (
                  <Ionicons
                    name="checkmark-done-outline"
                    size={20}
                    color={colors.white}
                  />
                )}
                <Text style={styles.fakeBtnText}>
                  {isPolling
                    ? "Đang kiểm tra..."
                    : "Đã thanh toán - Kiểm tra ngay"}
                </Text>
              </LinearGradient>
            </TouchableOpacity>

            <TouchableOpacity
              style={[styles.fakeCancelBtn, styles.laterBtn]}
              onPress={handleClose}
              activeOpacity={0.85}
            >
              <Ionicons name="time-outline" size={20} color={colors.muted} />
              <Text style={[styles.fakeCancelText, { color: colors.muted }]}>
                Đóng, tải lại sau
              </Text>
            </TouchableOpacity>
          </>
        )}
      </View>
    </Modal>
  );
}

// ==========================================================================
// Styles
// ==========================================================================
const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    backgroundColor: "rgba(0,0,0,0.5)",
  },
  sheet: {
    backgroundColor: colors.white,
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    paddingHorizontal: 20,
    paddingBottom: 40,
    paddingTop: 8,
    minHeight: 360,
  },
  handleBar: {
    width: 40,
    height: 4,
    backgroundColor: colors.line,
    borderRadius: 2,
    alignSelf: "center",
    marginBottom: 16,
  },
  // Header
  header: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    marginBottom: 16,
  },
  headerTitle: {
    fontSize: 18,
    fontWeight: "700",
    color: colors.ink,
  },
  headerSub: {
    fontSize: 13,
    color: colors.muted,
    marginTop: 2,
    maxWidth: 260,
  },
  closeBtn: {
    padding: 6,
    borderRadius: 20,
    backgroundColor: colors.page,
  },
  // Amount card
  amountCard: {
    borderRadius: 16,
    padding: 18,
    marginBottom: 20,
  },
  amountHead: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 8,
  },
  amountLabel: {
    fontSize: 13,
    color: colors.white,
    marginBottom: 4,
  },
  amountValue: {
    fontSize: 30,
    fontWeight: "800",
    color: colors.white,
  },
  discountChip: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    marginTop: 8,
    backgroundColor: colors.greenSoft,
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 20,
    alignSelf: "flex-start",
  },
  discountChipText: {
    fontSize: 12,
    color: colors.green,
    fontWeight: "500",
  },
  // Section
  sectionTitle: {
    fontSize: 14,
    fontWeight: "600",
    color: colors.ink,
    marginBottom: 10,
  },
  // Method card
  methodCard: {
    flexDirection: "row",
    alignItems: "center",
    padding: 14,
    borderRadius: 14,
    borderWidth: 2,
    borderColor: colors.line,
    marginBottom: 10,
    backgroundColor: colors.page,
  },
  methodCardSelected: {
    borderColor: colors.brand,
    backgroundColor: colors.brandSoft,
  },
  methodIcon: {
    width: 46,
    height: 46,
    borderRadius: 12,
    justifyContent: "center",
    alignItems: "center",
    marginRight: 12,
  },
  methodInfo: {
    flex: 1,
  },
  methodLabel: {
    fontSize: 15,
    fontWeight: "600",
    color: colors.ink,
  },
  methodDesc: {
    fontSize: 12,
    color: colors.muted,
    marginTop: 2,
  },
  radioOuter: {
    width: 22,
    height: 22,
    borderRadius: 11,
    borderWidth: 2,
    borderColor: colors.muted,
    justifyContent: "center",
    alignItems: "center",
  },
  radioInner: {
    backgroundColor: colors.brand,
    width: 12,
    height: 12,
    borderRadius: 6,
  },
  // Pay button
  payBtn: {
    borderRadius: 14,
    overflow: "hidden",
    marginTop: 8,
  },
  payBtnDisabled: {
    opacity: 0.6,
  },
  payBtnGradient: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
    paddingVertical: 16,
  },
  payBtnInner: {
    alignItems: "center",
    justifyContent: "center",
    paddingVertical: 16,
    backgroundColor: colors.page,
    borderRadius: 14,
  },
  payBtnText: {
    fontSize: 16,
    fontWeight: "700",
    color: colors.white,
  },
  // Processing
  processingContainer: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
    paddingVertical: 60,
    gap: 16,
  },
  processingTitle: {
    fontSize: 18,
    fontWeight: "700",
    color: colors.ink,
  },
  processingDesc: {
    fontSize: 14,
    color: colors.muted,
  },
  // Fake confirm
  fakeInfoBox: {
    alignItems: "center",
    paddingVertical: 24,
    gap: 8,
  },
  fakeInfoTitle: {
    fontSize: 18,
    fontWeight: "700",
    color: colors.ink,
  },
  fakeInfoDesc: {
    fontSize: 14,
    color: colors.muted,
    textAlign: "center",
    paddingHorizontal: 20,
  },
  fakeTxnId: {
    fontSize: 13,
    color: colors.muted,
    fontFamily: "monospace",
    marginTop: 4,
  },
  fakeSuccessBtn: {
    borderRadius: 14,
    overflow: "hidden",
    marginBottom: 12,
  },
  fakeBtnGradient: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
    paddingVertical: 16,
  },
  fakeBtnText: {
    fontSize: 15,
    fontWeight: "700",
    color: colors.white,
  },
  fakeCancelBtn: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 6,
    paddingVertical: 14,
    borderRadius: 14,
    borderWidth: 2,
    borderColor: colors.redSoft,
    backgroundColor: colors.redSoft,
  },
  laterBtn: {
    borderColor: colors.line,
    backgroundColor: colors.white,
  },
  fakeCancelText: {
    fontSize: 15,
    fontWeight: "600",
    color: colors.red,
  },
});
