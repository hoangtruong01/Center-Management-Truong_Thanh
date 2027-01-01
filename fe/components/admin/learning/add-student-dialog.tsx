"use client";

import { useRef, useState } from "react";
import ChoiceButtons from "@/components/admin/learning/choice-buttons";
import { LEARNING_DIALOG, LearningFooter, LearningHeader } from "@/components/admin/learning/dialog-parts";
import { Note } from "@/components/admin/scholarships/parts";
import { OverviewLoading, Tag } from "@/components/overview/overview-ui";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent } from "@/components/ui/dialog";
import { errorText } from "@/lib/approvals/requests";
import { formatDate, toLocalDateString } from "@/lib/date";
import {
  addToClass,
  feePreviewPath,
  type FeePreview,
  type FeePreviewCharge,
  type FeeResult,
  type MidTermFeePolicy,
} from "@/lib/learning/api";
import { LEARNING_LOOK, POLICIES } from "@/lib/learning/text";
import { useGet } from "@/lib/paging/use-get";
import { vnd } from "@/lib/payments/charge";
import { conflictText } from "@/lib/schedule/conflict-text";
import { periodText } from "@/lib/scholarships/text";
import type { User } from "@/lib/stores/auth-store";
import type { StudentScheduleConflict } from "@/lib/stores/classes-store";
import { cn } from "@/lib/utils";

interface AddStudentDialogProps {
  classId: string;
  className: string;
  seatsLeft: number;
  student: User;
  onDone: (feeResult?: FeeResult) => void;
  onClose: () => void;
}

/** Xem trước khoản thu rồi mới thêm em vào lớp. Đổi cách tính ở đây chỉ áp dụng cho em này. */
export default function AddStudentDialog({
  classId,
  className,
  seatsLeft,
  student,
  onDone,
  onClose,
}: AddStudentDialogProps) {
  const [override, setOverride] = useState<MidTermFeePolicy | "">("");
  const fees = useGet<FeePreview>(feePreviewPath(classId, student._id), { policy: override || undefined });
  const conflicts = useGet<{ hasConflict: boolean; conflicts: StudentScheduleConflict[] }>(
    `/classes/${classId}/students/${student._id}/conflicts`,
    {},
  );
  const [error, setError] = useState("");
  const [isSending, setIsSending] = useState(false);
  const sending = useRef(false);

  const { data, loading, noRoute } = fees;
  const hasConflict = !!conflicts.data?.hasConflict;
  const isFeeReady = noRoute || (!!data && !loading && !fees.error);
  const isReady = isFeeReady && !!conflicts.data && !hasConflict;
  const learning = student.learningStatus ?? "active";

  const close = () => {
    if (!isSending) onClose();
  };

  const submit = async () => {
    if (!isReady || sending.current) return;
    sending.current = true;
    setIsSending(true);
    setError("");
    try {
      onDone(await addToClass(classId, student._id, noRoute ? undefined : data?.policy));
    } catch (err) {
      setError(errorText(err, "Chưa thêm được học sinh. Vui lòng thử lại."));
      sending.current = false;
      setIsSending(false);
    }
  };

  return (
    <Dialog open onOpenChange={close}>
      <DialogContent className={LEARNING_DIALOG}>
        <LearningHeader title="Thêm học sinh vào lớp" detail={`${className} · còn ${seatsLeft} chỗ`} />
        <div className="mt-4 space-y-4">
          {error && <Note tone="error">{error}</Note>}
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-gray-200 px-3.5 py-3 text-sm">
            <div className="min-w-0">
              <p className="wrap-break-word font-semibold text-gray-900">{student.name}</p>
              <p className="text-[13px] text-gray-600">
                {[student.studentCode, `vào lớp từ ${formatDate(toLocalDateString())}`].filter(Boolean).join(" · ")}
              </p>
            </div>
            {conflicts.data && !hasConflict && <Tag tone="green">Không trùng lịch</Tag>}
          </div>
          {hasConflict && (
            <Note tone="error">Trùng lịch với {conflictText(conflicts.data?.conflicts ?? [])}. Chưa thêm được em vào lớp này.</Note>
          )}
          {conflicts.error && (
            <LoadError onRetry={conflicts.retry}>Chưa kiểm tra được trùng lịch.</LoadError>
          )}
          {learning !== "active" && (
            <Note tone="info">
              Em đang ở trạng thái {LEARNING_LOOK[learning].label}. Thêm vào lớp thì em tự về Đang học.
            </Note>
          )}
          {!noRoute &&
            (fees.error ? (
              <LoadError onRetry={fees.retry}>{fees.error}</LoadError>
            ) : data ? (
              <Fees data={data} loading={loading} disabled={isSending} onPolicy={setOverride} />
            ) : (
              <OverviewLoading>Đang tính khoản thu...</OverviewLoading>
            ))}
        </div>
        <LearningFooter>
          <Button type="button" variant="outline" className="min-h-10" onClick={close} disabled={isSending}>
            Hủy
          </Button>
          <Button type="button" className="min-h-10" onClick={submit} disabled={!isReady || isSending}>
            {isSending ? "Đang thêm..." : "Thêm vào lớp"}
          </Button>
        </LearningFooter>
      </DialogContent>
    </Dialog>
  );
}

function LoadError({ onRetry, children }: { onRetry: () => void; children: React.ReactNode }) {
  return (
    <div role="alert" className="flex flex-wrap items-center gap-3 rounded-xl bg-red-50 px-3.5 py-2.5 text-sm text-red-700">
      {children}
      <Button type="button" variant="outline" className="min-h-10 bg-white" onClick={onRetry}>
        Thử lại
      </Button>
    </div>
  );
}

function Fees({
  data,
  loading,
  disabled,
  onPolicy,
}: {
  data: FeePreview;
  loading: boolean;
  disabled: boolean;
  onPolicy: (policy: MidTermFeePolicy) => void;
}) {
  const thisMonth = toLocalDateString().slice(0, 7);
  return (
    <div aria-busy={loading} className={cn("space-y-4", loading && "opacity-60")}>
      <div>
        <h3 className="mb-1.5 text-sm font-semibold text-gray-900">Học phí tháng {periodText(thisMonth)}</h3>
        <ChoiceButtons
          label={`Học phí tháng ${periodText(thisMonth)}`}
          options={POLICIES}
          value={data.policy}
          disabled={disabled || loading}
          onChange={onPolicy}
        />
        <p className="mt-1.5 text-[13px] text-gray-600">
          {data.policy === data.classPolicy
            ? "Theo cài đặt của lớp."
            : "Chỉ đổi cho em này, cài đặt của lớp giữ nguyên."}
        </p>
      </div>
      <div>
        <h3 className="mb-1.5 text-sm font-semibold text-gray-900">Khoản thu sẽ tạo</h3>
        {data.charges.length === 0 ? (
          <p className="rounded-xl bg-gray-50 px-3.5 py-2.5 text-sm text-gray-700">
            Không có khoản thu nào cần tạo lúc này. Khi lớp có khoản thu mới, em sẽ nhận như các bạn.
          </p>
        ) : (
          <ul className="divide-y divide-gray-200 rounded-xl border border-gray-200">
            {data.charges.map((charge) => (
              <li
                key={charge.classPaymentRequestId}
                className="flex items-start justify-between gap-3 px-3.5 py-3 text-sm"
              >
                <div className="min-w-0">
                  <p className="wrap-break-word font-semibold text-gray-900">{charge.title}</p>
                  <p className="text-[13px] text-gray-600">{chargeDetail(charge, data.policy, thisMonth)}</p>
                </div>
                <span className="shrink-0 font-bold tabular-nums text-gray-900">
                  {vnd(charge.skipped ? 0 : charge.finalAmount)}
                </span>
              </li>
            ))}
          </ul>
        )}
      </div>
      <p className="flex flex-wrap items-baseline justify-between gap-2 text-sm" aria-live="polite">
        <span className="text-gray-700">Tổng phụ huynh cần đóng</span>
        <b className="text-lg tabular-nums text-gray-900">{vnd(data.total)}</b>
      </p>
    </div>
  );
}

function chargeDetail(charge: FeePreviewCharge, policy: MidTermFeePolicy, thisMonth: string): string {
  const isThisMonth = charge.periodKey === thisMonth;
  if (isThisMonth && policy === "none") return "Không tạo khoản thu";
  if (charge.skipped) return "Em đã có khoản này, không tạo thêm";
  const { dueDate, dueDateShifted, remainingSessions, totalSessions, discountAmount } = charge;
  return [
    dueDate && `Hạn ${formatDate(dueDate)}`,
    dueDateShifted && "hạn của lớp đã qua nên lùi 7 ngày",
    isThisMonth &&
      policy === "by_remaining_sessions" &&
      !!totalSessions &&
      `${remainingSessions ?? 0}/${totalSessions} buổi còn lại`,
    discountAmount > 0 && `đã giảm ${vnd(discountAmount)} học bổng`,
  ]
    .filter(Boolean)
    .join(" · ");
}
