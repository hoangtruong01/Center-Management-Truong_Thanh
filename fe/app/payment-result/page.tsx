"use client";

import { Suspense, useCallback, useEffect, useRef, useState } from "react";
import { useSearchParams } from "next/navigation";
import Link from "next/link";
import { CheckCircle, Clock, Loader2, RefreshCw, XCircle } from "lucide-react";
import ReceiptButton from "@/components/payment/receipt-button";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import DoneScreen from "@/components/ui/done-screen";
import { feeReceivedText } from "@/lib/done-text";
import api from "@/lib/api";
import { useAuthStore } from "@/lib/stores/auth-store";
import type { ReceiptInfo } from "@/lib/payments/receipt";
import { usePaymentRequestsStore } from "@/lib/stores/payment-requests-store";
import { usePaymentsStore } from "@/lib/stores/payments-store";

/**
 * Trang PayOS trả về sau khi thanh toán (qua backend /payments/payos/return).
 *
 * KHÔNG tin tham số `success` / `message` trên URL (ai cũng sửa được): luôn hỏi
 * GET /payments/:id để lấy trạng thái thật. Thông báo cho học sinh / phụ huynh / admin
 * do backend gửi khi nhận webhook, trang này không tự gửi.
 */

type PaymentStatus =
  "init" | "pending" | "success" | "failed" | "cancelled" | "pending_cash";

interface PaymentView extends ReceiptInfo {
  _id: string;
  amount: number;
  status: PaymentStatus;
  method?: string;
  failReason?: string;
  needsReconciliation?: boolean;
  requestIds?: string[];
}

type ViewState =
  | { kind: "loading" }
  | { kind: "no-id" }
  | { kind: "not-logged-in" }
  | { kind: "not-found" }
  | { kind: "error" }
  | { kind: "payment"; payment: PaymentView };

/** Số lần tự kiểm tra lại khi giao dịch còn đang xử lý (mỗi lần cách nhau 3 giây). */
const AUTO_RECHECK_LIMIT = 5;
const AUTO_RECHECK_MS = 3000;

const formatMoney = (n: number) =>
  `${new Intl.NumberFormat("vi-VN").format(n)}đ`;

function isProcessing(status: PaymentStatus) {
  return status === "init" || status === "pending";
}

const seenKey = (id: string) => `payment-done:${id}`;

/** Đã xem màn hoàn thành của giao dịch này: tải lại trang thì không vẽ lại. */
function wasSeen(id: string): boolean {
  try {
    return localStorage.getItem(seenKey(id)) !== null;
  } catch {
    return false;
  }
}

function markSeen(id: string) {
  try {
    localStorage.setItem(seenKey(id), "1");
  } catch {
    /* trình duyệt chặn lưu trữ: chỉ là vẽ lại lần nữa */
  }
}

const BIG_BUTTON =
  "inline-flex min-h-11 w-full items-center justify-center rounded-lg px-4 py-2 text-sm font-semibold transition";

/** Đã nhận học phí. Tên khoản và lớp hiện khi danh sách khoản thu tải xong. */
function FeeReceived({ payment }: { payment: PaymentView }) {
  const role = useAuthStore((s) => s.user?.role);
  const { myRequests, childrenRequests } = usePaymentRequestsStore();
  const [still] = useState(() => wasSeen(payment._id));
  useEffect(() => markSeen(payment._id), [payment._id]);

  const requests = [...myRequests, ...childrenRequests.flatMap((child) => child.requests)];
  const fees = requests.filter((r) => payment.requestIds?.includes(r._id));
  return (
    <DoneScreen
      as="h1"
      title="Đã nhận học phí"
      text={feeReceivedText(payment.amount, fees)}
      still={still}
    >
      {(role === "student" || role === "parent") && (
        <Link
          href={`/${role}/payments`}
          className={`${BIG_BUTTON} bg-blue-600 text-white hover:bg-blue-700`}
        >
          Xem khoản thu
        </Link>
      )}
      <ReceiptButton payment={payment} label="Xem biên lai" className={`${BIG_BUTTON} border-gray-300 text-gray-900`} />
      <Link
        href="/"
        className={`${BIG_BUTTON} border border-gray-300 text-gray-900 hover:bg-gray-50`}
      >
        Về trang chủ
      </Link>
    </DoneScreen>
  );
}

function PaymentResultContent() {
  const searchParams = useSearchParams();
  const paymentId = searchParams.get("paymentId");
  const { user, isAuthenticated } = useAuthStore();
  const { fetchMyRequests, fetchChildrenRequests } = usePaymentRequestsStore();
  const { fetchMyPayments } = usePaymentsStore();

  const [state, setState] = useState<ViewState>({ kind: "loading" });
  const [isChecking, setIsChecking] = useState(false);
  const autoChecks = useRef(0);
  const listsRefreshed = useRef(false);

  const refreshLists = useCallback(() => {
    if (listsRefreshed.current) return;
    listsRefreshed.current = true;
    const role = user?.role;
    const tasks: Promise<unknown>[] = [fetchMyPayments()];
    if (role === "student") tasks.push(fetchMyRequests());
    if (role === "parent") tasks.push(fetchChildrenRequests());
    Promise.allSettled(tasks).catch(() => undefined);
  }, [user?.role, fetchMyPayments, fetchMyRequests, fetchChildrenRequests]);

  const check = useCallback(async () => {
    if (!paymentId) {
      setState({ kind: "no-id" });
      return;
    }
    if (!isAuthenticated) {
      setState({ kind: "not-logged-in" });
      return;
    }
    setIsChecking(true);
    try {
      const { data } = await api.get<PaymentView>(
        `/payments/${encodeURIComponent(paymentId)}`,
      );
      setState({ kind: "payment", payment: data });
      if (!isProcessing(data.status)) refreshLists();
    } catch (error: unknown) {
      const status = (error as { response?: { status?: number } })?.response
        ?.status;
      setState({ kind: status === 404 ? "not-found" : "error" });
    } finally {
      setIsChecking(false);
    }
  }, [paymentId, isAuthenticated, refreshLists]);

  // Lần kiểm tra đầu tiên. Gọi qua setTimeout để không setState đồng bộ trong effect.
  useEffect(() => {
    const t = setTimeout(() => void check(), 0);
    return () => clearTimeout(t);
  }, [check]);

  // Giao dịch còn đang xử lý (webhook PayOS chưa tới): tự kiểm tra lại vài lần.
  useEffect(() => {
    if (state.kind !== "payment" || !isProcessing(state.payment.status)) return;
    if (autoChecks.current >= AUTO_RECHECK_LIMIT) return;
    const t = setTimeout(() => {
      autoChecks.current += 1;
      void check();
    }, AUTO_RECHECK_MS);
    return () => clearTimeout(t);
  }, [state, check]);

  if (state.kind === "loading") return <PaymentResultFallback />;

  // Chỉ khi server báo success và không còn vướng đối soát.
  if (state.kind === "payment" && state.payment.status === "success" && !state.payment.needsReconciliation) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-gray-50 p-4">
        <Card className="w-full max-w-md p-4">
          <FeeReceived payment={state.payment} />
        </Card>
      </div>
    );
  }

  return (
    <div className="min-h-screen flex items-center justify-center bg-gray-50 p-4">
      <Card className="max-w-md w-full p-8 text-center">
        <ResultBody state={state} />

        <div className="space-y-3 mt-6">
          {(state.kind === "error" ||
            (state.kind === "payment" &&
              isProcessing(state.payment.status))) && (
            <Button
              onClick={() => void check()}
              disabled={isChecking}
              variant="outline"
              className="w-full"
            >
              <RefreshCw
                className={`w-4 h-4 mr-2 ${isChecking ? "animate-spin" : ""}`}
              />
              {isChecking ? "Đang kiểm tra..." : "Kiểm tra lại"}
            </Button>
          )}
          <Link href="/payment" className="block">
            <Button className="w-full bg-blue-600 hover:bg-blue-700">
              Quay lại trang thanh toán
            </Button>
          </Link>
          <Link href="/" className="block">
            <Button variant="outline" className="w-full">
              Về trang chủ
            </Button>
          </Link>
        </div>
      </Card>
    </div>
  );
}

function StatusIcon({ tone }: { tone: "ok" | "fail" | "wait" }) {
  const styles = {
    ok: "bg-green-100 text-green-600",
    fail: "bg-red-100 text-red-600",
    wait: "bg-amber-100 text-amber-600",
  }[tone];
  const Icon = tone === "ok" ? CheckCircle : tone === "fail" ? XCircle : Clock;
  return (
    <div
      className={`w-20 h-20 mx-auto mb-6 rounded-full flex items-center justify-center ${styles}`}
    >
      <Icon className="w-12 h-12" />
    </div>
  );
}

function ResultBody({
  state,
}: {
  state: Exclude<ViewState, { kind: "loading" }>;
}) {
  switch (state.kind) {
    case "no-id":
    case "not-found":
      return (
        <>
          <StatusIcon tone="fail" />
          <h1 className="text-2xl font-bold mb-2 text-gray-900">
            Không tìm thấy giao dịch
          </h1>
          <p className="text-gray-600">
            Vui lòng xem lại lịch sử thanh toán trong tài khoản của bạn.
          </p>
        </>
      );
    case "not-logged-in":
      return (
        <>
          <StatusIcon tone="wait" />
          <h1 className="text-2xl font-bold mb-2 text-gray-900">
            Cần đăng nhập để xem kết quả
          </h1>
          <p className="text-gray-600">
            Giao dịch vẫn được ghi nhận. Đăng nhập rồi xem lịch sử thanh toán.
          </p>
        </>
      );
    case "error":
      return (
        <>
          <StatusIcon tone="wait" />
          <h1 className="text-2xl font-bold mb-2 text-gray-900">
            Chưa lấy được kết quả
          </h1>
          <p className="text-gray-600">
            Kết nối bị gián đoạn. Bấm &quot;Kiểm tra lại&quot; sau ít giây.
          </p>
        </>
      );
    case "payment": {
      const { payment } = state;
      const amount = (
        <p className="text-sm text-gray-500 mt-4">
          Số tiền: {formatMoney(payment.amount)}
        </p>
      );
      if (payment.status === "success") {
        return (
          <>
            <StatusIcon tone="ok" />
            <h1 className="text-2xl font-bold mb-2 text-green-600">
              Thanh toán thành công
            </h1>
            <p className="text-gray-600">
              Trung tâm đã nhận tiền và đang đối soát giao dịch này. Bạn không cần thanh toán lại.
            </p>
            {amount}
          </>
        );
      }
      if (payment.status === "pending_cash") {
        return (
          <>
            <StatusIcon tone="wait" />
            <h1 className="text-2xl font-bold mb-2 text-amber-600">
              Chờ xác nhận tiền mặt
            </h1>
            <p className="text-gray-600">
              Khoản phí sẽ được ghi nhận khi trung tâm xác nhận đã nhận tiền.
            </p>
            {amount}
          </>
        );
      }
      if (isProcessing(payment.status)) {
        return (
          <>
            <StatusIcon tone="wait" />
            <h1 className="text-2xl font-bold mb-2 text-amber-600">
              Giao dịch đang được xử lý
            </h1>
            <p className="text-gray-600">
              Nếu bạn đã chuyển tiền, đừng thanh toán lại. Trạng thái sẽ cập
              nhật trong ít phút.
            </p>
            {amount}
          </>
        );
      }
      return (
        <>
          <StatusIcon tone="fail" />
          <h1 className="text-2xl font-bold mb-2 text-red-600">
            {payment.status === "cancelled"
              ? "Đã huỷ thanh toán"
              : "Thanh toán không thành công"}
          </h1>
          <p className="text-gray-600">
            {payment.failReason ||
              "Khoản phí chưa được thanh toán. Bạn có thể thử lại."}
          </p>
          {amount}
        </>
      );
    }
  }
}

function PaymentResultFallback() {
  return (
    <div className="min-h-screen flex items-center justify-center bg-gray-50 p-4">
      <Card className="max-w-md w-full p-8 text-center">
        <Loader2 className="w-16 h-16 mx-auto mb-4 animate-spin text-blue-600" />
        <h2 className="text-xl font-semibold mb-2">Đang tải kết quả...</h2>
        <p className="text-gray-600">Vui lòng đợi trong giây lát</p>
      </Card>
    </div>
  );
}

export default function PaymentResultPage() {
  return (
    <Suspense fallback={<PaymentResultFallback />}>
      <PaymentResultContent />
    </Suspense>
  );
}
