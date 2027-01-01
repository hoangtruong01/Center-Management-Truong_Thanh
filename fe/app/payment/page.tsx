"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { useAuthStore } from "@/lib/stores/auth-store";
import {
  usePaymentRequestsStore,
  StudentPaymentRequest,
} from "@/lib/stores/payment-requests-store";
import { usePaymentsStore } from "@/lib/stores/payments-store";
import { paymentStatus } from "@/lib/payments/payment-status";
import { feeDate, isOverdue, isUnpaid, paidFor } from "@/lib/payments/fees";
import { amountChangedText, changedAmounts, changesText } from "@/lib/payments/changed-amounts";
import { closedAmong, closedMessage } from "@/lib/payments/closed-fees";
import { LoadFailed, StatStrip } from "@/components/overview/overview-ui";
import ReceiptButton from "@/components/payment/receipt-button";
import ReceiptTag from "@/components/payment/receipt-tag";
import ClosedFeeNote from "@/components/payment/closed-fee-note";
import { Card } from "@/components/ui/card";
import { Skeleton, SkeletonRegion } from "@/components/ui/skeleton";
import { Button } from "@/components/ui/button";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Badge } from "@/components/ui/badge";
import {
  ArrowLeft,
  CreditCard,
  Banknote,
  CheckCircle,
  Clock,
  AlertCircle,
  Gift,
  User,
  Laptop,
} from "lucide-react";
import { CASH_NOTED } from "@/lib/done-text";
import { notify } from "@/lib/notify";
import {
  ENABLE_FAKE_PAYMENT,
  needsRefreshAfterPaymentError,
} from "@/lib/payment-config";

interface ApiErrorShape {
  message?: string;
  code?: string;
  currentAmount?: number;
}

export default function PaymentPage() {
  const router = useRouter();
  const { user, isLoading: authLoading } = useAuthStore();
  const {
    myRequests,
    childrenRequests,
    fetchMyRequests,
    fetchChildrenRequests,
    isLoading: requestsLoading,
    error: loadError,
  } = usePaymentRequestsStore();

  const {
    payments,
    fetchMyPayments,
    createPayment,
    isLoading: paymentLoading,
  } = usePaymentsStore();

  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [step, setStep] = useState<"select" | "confirm">("select");
  const [error, setError] = useState<string | null>(null);
  const [selectedChildId, setSelectedChildId] = useState<string | null>(null);
  const [openedId, setOpenedId] = useState<string | null>(null);
  // Khoản vừa bấm trả thì mới biết đã được miễn, bị huỷ hoặc đã đóng.
  const [closedIds, setClosedIds] = useState<string[]>([]);

  const isLoading = authLoading || requestsLoading || paymentLoading;

  // Mở từ màn Học phí hoặc từ thông báo: ?child= là con cần xem, ?request= là khoản chọn sẵn.
  useEffect(() => {
    const query = new URLSearchParams(window.location.search);
    const request = query.get("request");
    // eslint-disable-next-line react-hooks/set-state-in-effect -- URL chỉ có ở trình duyệt
    setSelectedChildId(query.get("child"));
    setOpenedId(request);
    if (request) setSelectedIds([request]);
  }, []);

  useEffect(() => {
    // Đợi zustand hydrate từ localStorage
    const timer = setTimeout(() => {
      if (!user) {
        router.push("/");
        return;
      }

      if (user.role === "student") {
        fetchMyRequests();
        fetchMyPayments();
      } else if (user.role === "parent") {
        fetchChildrenRequests();
        fetchMyPayments();
      } else {
        router.push("/");
      }
    }, 100);

    return () => clearTimeout(timer);
  }, [user, router, fetchMyRequests, fetchChildrenRequests, fetchMyPayments]);

  // Phụ huynh: con đã chọn; chưa chọn thì con có khoản vừa mở, rồi con đầu tiên còn khoản phải đóng.
  const currentChild =
    childrenRequests.find((c) => c.studentId === selectedChildId) ??
    childrenRequests.find((c) => c.requests.some((r) => r._id === openedId)) ??
    childrenRequests.find((c) => c.requests.some(isUnpaid)) ??
    childrenRequests[0];
  const allRequests: StudentPaymentRequest[] =
    user?.role === "student"
      ? myRequests
      : user?.role === "parent"
        ? (currentChild?.requests ?? [])
        : [];

  // Giao dịch của mọi con đều nằm trong lịch sử, nên tìm khoản thu ở mọi con.
  const everyRequest = user?.role === "student" ? myRequests : childrenRequests.flatMap((c) => c.requests);
  const paidText = (requestIds: string[]) => {
    const { title, student } = paidFor(requestIds, everyRequest);
    if (!title) return `Thanh toán cho ${requestIds.length} khoản thu`;
    return childrenRequests.length > 1 ? `${title} · ${student}` : title;
  };

  // Filter pending requests
  const pendingRequests = allRequests.filter(isUnpaid);

  // Calculate totals
  const selectedRequests = pendingRequests.filter((r) =>
    selectedIds.includes(r._id),
  );
  const totalDiscount = selectedRequests.reduce(
    (sum, r) => sum + r.discountAmount,
    0,
  );
  const totalFinal = selectedRequests.reduce(
    (sum, r) => sum + r.finalAmount,
    0,
  );

  const toggleSelect = (id: string) => {
    setSelectedIds((prev) =>
      prev.includes(id) ? prev.filter((i) => i !== id) : [...prev, id],
    );
  };

  const selectAll = () => {
    setSelectedIds(pendingRequests.map((r) => r._id));
  };

  const deselectAll = () => {
    setSelectedIds([]);
  };

  const handlePayment = async (method: "PAYOS" | "CASH" | "FAKE") => {
    if (selectedRequests.length === 0) {
      const msg = "Vui lòng chọn ít nhất 1 yêu cầu";
      setError(msg);
      notify.warning(msg);
      return;
    }

    try {
      setError(null);
      setClosedIds([]);

      // Nếu là parent, cần truyền studentId
      const studentId =
        user?.role === "parent" ? currentChild?.studentId : undefined;

      const result = await createPayment({
        requestIds: selectedRequests.map((r) => r._id),
        method,
        studentId,
        expectedAmount: totalFinal,
      });

      if (method === "PAYOS" && result.paymentUrl) {
        window.location.href = result.paymentUrl;
      } else if (method === "FAKE" && result.checkoutUrl) {
        window.location.href = result.checkoutUrl;
      } else {
        notify.success(CASH_NOTED);
        // Refresh
        if (user?.role === "student") {
          fetchMyRequests();
        } else {
          fetchChildrenRequests();
        }
        fetchMyPayments();
        setStep("select");
        setSelectedIds([]);
      }
    } catch (err: unknown) {
      const message =
        (err as ApiErrorShape).message ||
        "Thanh toán thất bại. Vui lòng thử lại.";
      if (!needsRefreshAfterPaymentError(err)) {
        setError(message);
        notify.error(message);
        return;
      }

      // Trạng thái khoản phí trên màn đã cũ: tải lại để không bấm thanh toán lần nữa, rồi
      // dựa vào danh sách mới mà nói đúng lý do (câu lỗi của BE gộp chung miễn, huỷ, đã đóng).
      const { code, currentAmount } = err as ApiErrorShape;
      const asked = selectedRequests;
      const askedIds = asked.map((r) => r._id);
      setSelectedIds([]);
      setStep("select");
      // Giữ đúng con đang xem: con này có thể vừa hết khoản phải đóng.
      if (currentChild) setSelectedChildId(currentChild.studentId);
      fetchMyPayments();
      await (user?.role === "student" ? fetchMyRequests() : fetchChildrenRequests());
      const store = usePaymentRequestsStore.getState();
      const fresh =
        user?.role === "student"
          ? store.myRequests
          : store.childrenRequests.flatMap((c) => c.requests);
      const closed = store.error ? [] : closedAmong(askedIds, fresh);
      const changes = store.error ? [] : changedAmounts(asked, fresh);
      if (closed.length > 0) {
        setClosedIds(closed.map((r) => r._id));
        if (changes.length > 0) setError(`Số tiền vừa thay đổi: ${changesText(changes)}`);
        notify.warning(closedMessage(closed, askedIds.length));
      } else if (
        code === "CHARGE_AMOUNT_CHANGED" ||
        (code === "PAYMENT_REQUEST_NOT_PAYABLE" && changes.length > 0)
      ) {
        // Không tự gửi lại: giữ các khoản đang chọn, để gia đình xem số mới rồi tự bấm.
        // Tải lại hỏng thì bỏ chọn, nếu không tổng tiền trên màn vẫn là số cũ.
        if (!store.error) setSelectedIds(askedIds);
        setError(amountChangedText(changes, currentAmount));
        notify.warning("Số tiền phải đóng vừa thay đổi. Xem lại trước khi thanh toán.");
        window.scrollTo({ top: 0 });
      } else {
        // Chưa biết khoản nào đã đóng lại (tải lại hỏng, khoản chờ duyệt): không nói là đã thanh toán.
        const text =
          code === "CHARGE_NOT_PAYABLE"
            ? "Chưa tạo thanh toán nào. Khoản vừa chọn có thay đổi, tải lại danh sách để xem."
            : message;
        setError(text);
        notify.error(text);
      }
    }
  };

  const getStatusBadge = (request: StudentPaymentRequest) => {
    if (request.status === "paid") {
      return (
        <span className="inline-flex items-center gap-1 px-2 py-1 bg-green-100 text-green-800 text-xs rounded-full">
          <CheckCircle className="w-3 h-3" /> Đã thanh toán
        </span>
      );
    }
    if (isOverdue(request)) {
      return (
        <span className="inline-flex items-center gap-1 px-2 py-1 bg-red-100 text-red-800 text-xs rounded-full">
          <AlertCircle className="w-3 h-3" /> Quá hạn
        </span>
      );
    }
    return (
      <span className="inline-flex items-center gap-1 px-2 py-1 bg-yellow-100 text-yellow-800 text-xs rounded-full">
        <Clock className="w-3 h-3" /> Chờ thanh toán
      </span>
    );
  };

  const fmtMoney = (amount: number) => amount.toLocaleString("vi-VN") + " đ";

  // Hiển thị loading khi đang kiểm tra auth hoặc chưa có user
  if (authLoading || !user) {
    return (
      <SkeletonRegion label="Đang tải..." className="min-h-screen bg-gray-50">
        <div className="mx-auto max-w-4xl space-y-6 px-4 py-6">
          <Skeleton className="h-8 w-60" />
          <Skeleton className="h-20 w-full" />
          <Skeleton className="h-60 w-full" />
        </div>
      </SkeletonRegion>
    );
  }

  // Tên hiển thị cho loại role
  const pageTitle =
    user.role === "parent"
      ? "Thanh toán học phí cho con"
      : "Thanh toán học phí";

  return (
    <div className="min-h-screen bg-gray-50">
      {/* Header */}
      <header className="bg-white border-b sticky top-0 z-40">
        <div className="max-w-4xl mx-auto px-4 py-4 flex items-center gap-4">
          <Button variant="ghost" onClick={() => router.back()}>
            <ArrowLeft className="w-5 h-5 mr-2" />
            Quay lại
          </Button>
          <h1 className="text-xl font-bold text-gray-900">{pageTitle}</h1>
        </div>
      </header>

      {/* Content */}
      <main className="max-w-4xl mx-auto px-4 pt-6 pb-36 space-y-6 lg:pb-24">
        {/* Error */}
        {error && (
          <div className="bg-red-50 border border-red-200 text-red-700 px-4 py-3 rounded-lg">
            {error}
          </div>
        )}

        {/* Parent: Child Selector */}
        {user.role === "parent" && childrenRequests.length > 1 && (
          <Card className="p-4">
            <p className="text-sm font-medium text-gray-700 mb-2">
              Chọn con để xem yêu cầu thanh toán:
            </p>
            <div className="flex flex-wrap gap-2">
              {childrenRequests.map((child) => (
                <button
                  key={child.studentId}
                  type="button"
                  aria-pressed={currentChild?.studentId === child.studentId}
                  onClick={() => {
                    setSelectedChildId(child.studentId);
                    setSelectedIds([]);
                  }}
                  className={`flex items-center gap-2 px-4 py-2 rounded-lg border-2 transition-all ${
                    currentChild?.studentId === child.studentId
                      ? "border-blue-500 bg-blue-50 text-blue-700"
                      : "border-gray-200 hover:border-gray-300"
                  }`}
                >
                  <User className="w-4 h-4" />
                  {child.studentName}
                  <span className="text-xs bg-yellow-100 text-yellow-700 px-2 py-0.5 rounded-full">
                    {child.requests.filter(isUnpaid).length} chờ
                  </span>
                </button>
              ))}
            </div>
          </Card>
        )}

        <Tabs defaultValue="pending" className="w-full">
          <TabsList className="grid w-full grid-cols-2 mb-6">
            <TabsTrigger value="pending" className="flex items-center gap-2">
              <Clock className="w-4 h-4" />
              Cần thanh toán{loadError ? "" : ` (${pendingRequests.length})`}
            </TabsTrigger>
            <TabsTrigger value="history" className="flex items-center gap-2">
              <CheckCircle className="w-4 h-4" />
              Lịch sử giao dịch
            </TabsTrigger>
          </TabsList>

          {/* TAB 1: PENDING PAYMENTS */}
          <TabsContent value="pending" className="space-y-6">
            {step === "select" && (
              <>
                {allRequests
                  .filter((r) => r._id === openedId || closedIds.includes(r._id))
                  .map((r) => (
                    <ClosedFeeNote key={r._id} fee={r} />
                  ))}

                {/* Stats */}
                <StatStrip
                  stats={[
                    { label: "Chờ thanh toán", value: loadError ? "—" : pendingRequests.length },
                    { label: "Đã chọn", value: selectedRequests.length },
                    { label: "Tổng thanh toán", value: fmtMoney(totalFinal) },
                  ]}
                />

                {/* Requests List */}
                <Card className="p-5">
                  <div className="flex items-center justify-between mb-4">
                    <h2 className="font-semibold text-gray-800">
                      Yêu cầu đóng tiền
                    </h2>
                    {pendingRequests.length > 0 && (
                      <div className="flex gap-2 text-sm">
                        <button
                          onClick={selectAll}
                          className="text-blue-600 hover:underline"
                        >
                          Chọn tất cả
                        </button>
                        <span className="text-gray-300">|</span>
                        <button
                          onClick={deselectAll}
                          className="text-gray-500 hover:underline"
                        >
                          Bỏ chọn
                        </button>
                      </div>
                    )}
                  </div>

                  {requestsLoading ? (
                    <SkeletonRegion label="Đang tải yêu cầu đóng tiền..." className="space-y-3">
                      <Skeleton className="h-28 w-full" />
                      <Skeleton className="h-28 w-full" />
                    </SkeletonRegion>
                  ) : loadError ? (
                    <LoadFailed
                      onRetry={() =>
                        void (user.role === "student" ? fetchMyRequests() : fetchChildrenRequests())
                      }
                    >
                      Chưa tải được học phí.
                    </LoadFailed>
                  ) : pendingRequests.length === 0 ? (
                    <div className="text-center py-12 text-gray-500">
                      <CheckCircle className="w-12 h-12 mx-auto mb-3 text-green-500" />
                      <p className="text-lg font-medium">
                        Không có yêu cầu đóng tiền
                      </p>
                      <p className="text-sm mt-1">
                        {user.role === "parent"
                          ? "Con bạn đã thanh toán tất cả hoặc chưa có yêu cầu mới."
                          : "Bạn đã thanh toán tất cả hoặc chưa có yêu cầu mới."}
                      </p>
                    </div>
                  ) : (
                    <div className="space-y-3">
                      {pendingRequests.map((req) => (
                        <label
                          key={req._id}
                          className={`flex items-start gap-4 p-4 rounded-xl border-2 cursor-pointer transition-all ${
                            selectedIds.includes(req._id)
                              ? "border-blue-500 bg-blue-50"
                              : "border-gray-200 hover:border-gray-300"
                          }`}
                        >
                          <input
                            type="checkbox"
                            checked={selectedIds.includes(req._id)}
                            onChange={() => toggleSelect(req._id)}
                            className="w-5 h-5 mt-1 text-blue-600 rounded"
                          />

                          <div className="flex-1 min-w-0">
                            <div className="flex items-start justify-between gap-2 mb-1">
                              <p className="font-medium text-gray-900">
                                {req.title}
                              </p>
                              {getStatusBadge(req)}
                            </div>

                            <p className="text-sm text-gray-500 mb-2">
                              {req.className}
                              {req.classSubject && ` • ${req.classSubject}`}
                              {user.role === "parent" && (
                                <span className="text-blue-700 ml-2">
                                  (HS: {req.studentName})
                                </span>
                              )}
                            </p>

                            {req.dueDate && (
                              <p className="text-xs text-gray-500 mb-2">
                                Hạn: {feeDate(req.dueDate)}
                              </p>
                            )}

                            {/* Pricing */}
                            <div className="text-sm space-y-1">
                              <div className="flex justify-between">
                                <span className="text-gray-500">Học phí:</span>
                                <span>{fmtMoney(req.baseAmount)}</span>
                              </div>
                              {req.discountAmount > 0 && (
                                <div className="flex justify-between text-green-600">
                                  <span className="flex items-center gap-1">
                                    <Gift className="w-3 h-3" />
                                    Học bổng{req.scholarshipPercent > 0 && ` (${req.scholarshipPercent}%)`}:
                                  </span>
                                  <span>-{fmtMoney(req.discountAmount)}</span>
                                </div>
                              )}
                              <div className="flex justify-between font-semibold pt-1 border-t">
                                <span>Thành tiền:</span>
                                <span className="text-blue-700">
                                  {fmtMoney(req.finalAmount)}
                                </span>
                              </div>
                            </div>
                          </div>
                        </label>
                      ))}
                    </div>
                  )}
                </Card>

                {/* Payment Summary & Actions */}
                {selectedRequests.length > 0 && (
                  <Card className="p-5 sticky bottom-4 shadow-lg border-2 border-blue-200">
                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                      <div>
                        <p className="text-gray-600">
                          Đã chọn: <strong>{selectedRequests.length}</strong> yêu cầu
                        </p>
                        {totalDiscount > 0 && (
                          <p className="text-sm text-green-600">
                            Học bổng: -{totalDiscount.toLocaleString("vi-VN")} đ
                          </p>
                        )}
                        <p className="text-xl font-bold text-blue-600">
                          Tổng: {fmtMoney(totalFinal)}
                        </p>
                      </div>

                      <Button
                        onClick={() => setStep("confirm")}
                        className="bg-blue-600 hover:bg-blue-700"
                        size="lg"
                      >
                        Tiếp tục thanh toán
                      </Button>
                    </div>
                  </Card>
                )}
              </>
            )}

            {/* Step: Confirm & Pay */}
            {step === "confirm" && (
              <Card className="p-6">
                {/* Summary */}
                <div className="mb-6">
                  <h2 className="text-xl font-bold text-gray-900 mb-4">
                    Xác nhận thanh toán
                  </h2>

                  <div className="bg-gray-50 rounded-xl p-4 space-y-3 mb-4">
                    {selectedRequests.map((req) => (
                      <div
                        key={req._id}
                        className="flex justify-between text-sm"
                      >
                        <span className="text-gray-600">
                          {req.title} ({req.className})
                        </span>
                        <span>{fmtMoney(req.finalAmount)}</span>
                      </div>
                    ))}

                    <hr />

                    <div className="flex justify-between text-lg font-bold pt-2 border-t">
                      <span>Tổng tiền:</span>
                      <span className="text-blue-600">
                        {fmtMoney(totalFinal)}
                      </span>
                    </div>
                  </div>
                </div>

                {/* Payment Methods */}
                <h3 className="font-semibold text-gray-800 mb-3">
                  Chọn phương thức thanh toán
                </h3>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 mb-6">
                  <button
                    onClick={() => handlePayment("PAYOS")}
                    disabled={isLoading}
                    className="flex items-center gap-4 p-4 rounded-xl border-2 border-gray-200 hover:border-red-500 hover:bg-red-50 transition-all"
                  >
                    <div className="w-12 h-12 bg-red-100 rounded-lg flex items-center justify-center">
                      <CreditCard className="w-6 h-6 text-red-600" />
                    </div>
                    <div className="text-left">
                      <p className="font-medium text-gray-900">PayOS</p>
                      <p className="text-sm text-gray-500">
                        QR Code / Mobile Banking
                      </p>
                    </div>
                  </button>

                  {/* Thanh toán giả: chỉ hiện khi bật NEXT_PUBLIC_ENABLE_FAKE_PAYMENT */}
                  {ENABLE_FAKE_PAYMENT && (
                    <button
                      onClick={() => handlePayment("FAKE")}
                      disabled={isLoading}
                      className="flex items-center gap-4 p-4 rounded-xl border-2 border-gray-200 hover:border-purple-500 hover:bg-purple-50 transition-all"
                    >
                      <div className="w-12 h-12 bg-purple-100 rounded-lg flex items-center justify-center">
                        <Laptop className="w-6 h-6 text-purple-600" />
                      </div>
                      <div className="text-left">
                        <p className="font-medium text-gray-900">
                          Thanh toán Online (Demo)
                        </p>
                        <p className="text-sm text-gray-500">
                          Mô phỏng PayOS / Credit Card
                        </p>
                      </div>
                    </button>
                  )}

                  <button
                    onClick={() => handlePayment("CASH")}
                    disabled={isLoading}
                    className="flex items-center gap-4 p-4 rounded-xl border-2 border-gray-200 hover:border-green-500 hover:bg-green-50 transition-all"
                  >
                    <div className="w-12 h-12 bg-green-100 rounded-lg flex items-center justify-center">
                      <Banknote className="w-6 h-6 text-green-600" />
                    </div>
                    <div className="text-left">
                      <p className="font-medium text-gray-900">Tiền mặt</p>
                      <p className="text-sm text-gray-500">Đến quầy thu ngân</p>
                    </div>
                  </button>
                </div>

                {/* Back */}
                <Button
                  variant="outline"
                  onClick={() => setStep("select")}
                  className="w-full"
                >
                  Quay lại chọn yêu cầu
                </Button>

                {isLoading && (
                  <div className="text-center py-4">
                    <p role="status" className="text-gray-600">Đang xử lý...</p>
                  </div>
                )}
              </Card>
            )}
          </TabsContent>

          {/* TAB 2: HISTORY */}
          <TabsContent value="history">
            <Card className="p-5">
              <h2 className="font-semibold text-gray-800 mb-4">
                Lịch sử giao dịch
              </h2>

              {payments.length === 0 ? (
                <div className="text-center py-12 text-gray-500">
                  <Clock className="w-12 h-12 mx-auto mb-3 text-gray-300" />
                  <p>Chưa có giao dịch nào</p>
                </div>
              ) : (
                <div className="space-y-4">
                  {payments.map((payment) => (
                    <div
                      key={payment._id}
                      className="border rounded-xl p-4 hover:bg-gray-50 transition-colors"
                    >
                      <div className="flex items-start justify-between mb-2">
                        <div>
                          <div className="flex items-center gap-2">
                            <p className="font-bold text-gray-900">
                              {payment.amount.toLocaleString("vi-VN")} đ
                            </p>
                            <Badge className={paymentStatus(payment.status).look}>
                              {paymentStatus(payment.status).label}
                            </Badge>
                          </div>
                          <p className="text-xs text-gray-500 mt-1">
                            Mã GD:{" "}
                            {payment._id
                              .substring(payment._id.length - 8)
                              .toUpperCase()}
                          </p>
                        </div>
                        <div className="text-right">
                          <p className="text-sm font-medium">
                            {payment.method === "PAYOS"
                              ? "PayOS"
                              : payment.method === "FAKE"
                                ? "Fake Demo"
                                : "Tiền mặt"}
                          </p>
                          <p className="text-xs text-gray-500">
                            {feeDate(payment.createdAt)}
                          </p>
                        </div>
                      </div>

                      <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-2">
                        <div className="min-w-0 flex-1 basis-48 space-y-1">
                          <p className="wrap-break-word text-xs text-gray-600">{paidText(payment.requestIds)}</p>
                          <ReceiptTag payment={payment} />
                        </div>
                        <ReceiptButton payment={payment} />
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </Card>
          </TabsContent>
        </Tabs>
      </main>
    </div>
  );
}
