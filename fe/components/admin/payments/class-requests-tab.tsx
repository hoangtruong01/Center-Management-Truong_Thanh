"use client";

/**
 * Tab "Yêu cầu đóng tiền" ở /admin/payments: khoản thu của lớp, chia trang và lọc ở BE.
 *   GET /payment-requests/class?page=&q=&branchId=&includeCancelled=
 *   GET /payment-requests/class/summary?q=&branchId=
 */
import { useReducer, useState } from "react";
import { RefreshCw } from "lucide-react";
import CancelClassRequestDialog from "@/components/admin/payments/cancel-class-request-dialog";
import ClassRequestRow from "@/components/admin/payments/class-request-row";
import ClassRequestStudents, {
  type ClassRequestStudentsData,
} from "@/components/admin/payments/class-request-students";
import ClassRequestSummary, {
  type ClassRequestTotals,
} from "@/components/admin/payments/class-request-summary";
import PagedList from "@/components/paged-list";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { useConfirm } from "@/components/ui/confirm-dialog";
import RejectDialog from "@/components/ui/reject-dialog";
import { notify } from "@/lib/notify";
import { setUrlFilter, useUrlFilter, useUrlPage } from "@/lib/paging/url-query";
import { useGet } from "@/lib/paging/use-get";
import { usePagedList } from "@/lib/paging/use-paged-list";
import { loadOverCapCount } from "@/lib/scholarships/over-cap";
import {
  PaymentRequestApiError,
  usePaymentRequestsStore,
  type ClassPaymentRequest,
} from "@/lib/stores/payment-requests-store";

const MSG_FAILED = "Có lỗi xảy ra";
const messageOf = (err: unknown, fallback = MSG_FAILED) => (err instanceof Error ? err.message : fallback);
const isOn = (value: string): value is "1" => value === "1";

interface ClassRequestsTabProps {
  q: string;
  /** Rỗng là mọi cơ sở. */
  branchId: string;
  branchName?: string;
  /** Tăng khi trang vừa tạo khoản thu mới. */
  version: number;
}

export default function ClassRequestsTab({
  q,
  branchId,
  branchName = "cơ sở đang chọn",
  version,
}: ClassRequestsTabProps) {
  const {
    cancelClassRequest,
    getClassRequestStudents,
    approveClassRequestException,
    rejectClassRequestException,
  } = usePaymentRequestsStore();
  const confirm = useConfirm();

  const page = useUrlPage();
  const showCancelled = useUrlFilter("cancelled", isOn) === "1";
  const [changes, reload] = useReducer((n: number) => n + 1, 0);
  const filter = { q, branchId };
  const list = usePagedList<ClassPaymentRequest>(
    "/payment-requests/class",
    { ...filter, includeCancelled: showCancelled ? "true" : undefined, page },
    version + changes,
  );
  const summary = useGet<ClassRequestTotals>("/payment-requests/class/summary", filter, version + changes);

  const [studentsData, setStudentsData] = useState<ClassRequestStudentsData | null>(null);
  const [resumingCancelId, setResumingCancelId] = useState<string | null>(null);
  const [cancelling, setCancelling] = useState<ClassPaymentRequest | null>(null);
  const [rejecting, setRejecting] = useState<ClassPaymentRequest | null>(null);

  const handleViewStudents = async (requestId: string) => {
    try {
      setStudentsData(await getClassRequestStudents(requestId));
    } catch (err) {
      notify.error(messageOf(err));
    }
  };

  /** FIN-01: huỷ khoản thu kèm lý do; 409 (đã huỷ) thì tải lại danh sách. */
  const handleCancel = async (reason: string) => {
    if (!cancelling) return;
    try {
      await cancelClassRequest(cancelling._id, reason);
      notify.success("Đã huỷ khoản thu");
    } catch (err) {
      // Lỗi khác 409: hộp thoại hiện lỗi và cho thử lại.
      if (!(err instanceof PaymentRequestApiError && err.status === 409)) throw err;
      notify.warning(
        err.code === "PAYMENT_REQUEST_ALREADY_CANCELLED" ? "Khoản này đã được huỷ trước đó" : err.message,
      );
    }
    setCancelling(null);
    reload();
  };

  /** Lần huỷ trước dừng giữa chừng: chạy lại để đóng nốt link và khoản còn mở. */
  const handleResumeCancel = async ({ _id, cancelReason }: ClassPaymentRequest) => {
    setResumingCancelId(_id);
    try {
      await cancelClassRequest(_id, cancelReason || "Huỷ nốt khoản còn sót");
      notify.success("Đã huỷ nốt các khoản và link còn mở");
    } catch (err) {
      if (err instanceof PaymentRequestApiError && err.code === "PAYMENT_REQUEST_ALREADY_CANCELLED") {
        notify.success("Khoản này đã huỷ xong, không còn gì phải xử lý");
      } else {
        notify.error(messageOf(err, "Không huỷ được, vui lòng thử lại"));
      }
    } finally {
      setResumingCancelId(null);
      reload();
    }
  };

  const handleApprove = async ({ _id, title, className }: ClassPaymentRequest) => {
    const confirmed = await confirm({
      title: "Duyệt ngoại lệ học bổng cho khoản thu này?",
      description: `${title} · ${className}`,
      confirmLabel: "Duyệt ngoại lệ",
    });
    if (!confirmed) return;
    try {
      await approveClassRequestException(_id);
      notify.success("Đã duyệt ngoại lệ thành công");
      void loadOverCapCount();
      reload();
    } catch (err) {
      notify.error(messageOf(err));
    }
  };

  const handleReject = async (reason?: string) => {
    if (!rejecting) return;
    setRejecting(null);
    try {
      await rejectClassRequestException(rejecting._id, reason);
      notify.success("Đã từ chối ngoại lệ và hủy yêu cầu");
      void loadOverCapCount();
      reload();
    } catch (err) {
      notify.error(messageOf(err));
    }
  };

  return (
    <>
      <ClassRequestSummary summary={summary} branchName={branchId && branchName} />

      <Card className="p-5">
        <div className="flex flex-wrap items-center justify-between gap-y-2 mb-4">
          <h2 className="font-semibold text-gray-800">Danh sách yêu cầu đóng tiền</h2>
          <label className="ml-auto mr-3 flex items-center gap-2 text-sm text-gray-600 cursor-pointer">
            <input
              type="checkbox"
              checked={showCancelled}
              onChange={(e) => setUrlFilter({ cancelled: e.target.checked ? "1" : "" })}
            />
            Hiện khoản đã huỷ
          </label>
          <Button
            variant="outline"
            size="sm"
            onClick={() => {
              list.retry();
              summary.retry();
            }}
          >
            <RefreshCw className="w-4 h-4 mr-2" />
            Làm mới
          </Button>
        </div>

        <PagedList
          list={list}
          page={page}
          empty={q || branchId ? "Không tìm thấy yêu cầu đóng tiền phù hợp" : "Chưa có yêu cầu đóng tiền nào"}
        >
          {(request) => (
            <ClassRequestRow
              key={request._id}
              request={request}
              isResuming={resumingCancelId === request._id}
              isResumeBusy={resumingCancelId !== null}
              onView={() => handleViewStudents(request._id)}
              onCancel={() => setCancelling(request)}
              onResumeCancel={() => handleResumeCancel(request)}
              onApprove={() => handleApprove(request)}
              onReject={() => setRejecting(request)}
            />
          )}
        </PagedList>
      </Card>

      {rejecting && (
        <RejectDialog
          title="Từ chối ngoại lệ và hủy khoản thu này?"
          description={`${rejecting.title} · ${rejecting.className}. Các khoản học sinh chưa đóng cũng bị hủy và không khôi phục được.`}
          confirmLabel="Từ chối và hủy khoản thu"
          requiredText="Hãy ghi lý do từ chối."
          onClose={() => setRejecting(null)}
          onReject={handleReject}
        />
      )}
      {cancelling && (
        <CancelClassRequestDialog
          target={cancelling}
          onConfirm={handleCancel}
          onClose={() => setCancelling(null)}
        />
      )}
      {studentsData && <ClassRequestStudents data={studentsData} onClose={() => setStudentsData(null)} />}
    </>
  );
}
