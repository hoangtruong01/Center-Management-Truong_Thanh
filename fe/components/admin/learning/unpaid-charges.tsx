import Link from "next/link";
import { FIELD, LABEL, Note } from "@/components/admin/scholarships/parts";
import { scrollToError } from "@/components/admin/learning/dialog-parts";
import ChoiceButtons from "@/components/admin/learning/choice-buttons";
import { OverviewLoading, Tag } from "@/components/overview/overview-ui";
import { Button } from "@/components/ui/button";
import type { ChargeAction, LeaveReason, UnpaidCharge } from "@/lib/learning/api";
import { ACTION_LABEL, LEAVE_REASONS, actionOf, amountOf, remainingOf } from "@/lib/learning/text";
import type { LeaveForm } from "@/lib/learning/use-leave-form";
import { pathOf } from "@/lib/navigation";
import { vnd } from "@/lib/payments/charge";
import { cn } from "@/lib/utils";

/** Mở ở tab khác để không mất những gì đang nhập. */
function CashLink() {
  return (
    <Link
      href={`${pathOf("admin", "payments")}?tab=cash`}
      target="_blank"
      className="font-semibold underline underline-offset-2"
    >
      Mở mục Chờ xác nhận (tab mới)
    </Link>
  );
}

/** Bấm sau khi đã xử lý khoản tiền mặt. */
function ReloadButton({ onClick }: { onClick: () => void }) {
  return (
    <button type="button" onClick={onClick} className="min-h-8 font-semibold underline underline-offset-2">
      Tải lại
    </button>
  );
}

/** Lỗi lúc gửi, đặt ở đầu hộp. */
export function LeaveErrorNote({ form: { error, recheckCash } }: { form: LeaveForm }) {
  if (!error) return null;
  return (
    <div ref={scrollToError}>
      <Note tone="error">
        {error.text}
        {error.cashPending && (
          <>
            {" "}
            Hãy xác nhận hoặc hủy khoản đó trước. <CashLink /> <ReloadButton onClick={recheckCash} />
          </>
        )}
      </Note>
    </div>
  );
}

export function ReasonFields({ form }: { form: LeaveForm }) {
  const { reason, note, reasonMissing, isSending } = form;
  const invalid = reasonMissing ? { "aria-invalid": true, "aria-describedby": "leave-reason-error" } : {};
  return (
    <div className="space-y-3">
      <label className={LABEL}>
        Lý do <span className="text-red-600">*</span>
        <select
          value={reason}
          disabled={isSending}
          onChange={(e) => form.setReason(e.target.value as LeaveReason | "")}
          className={cn(FIELD, "mt-1")}
          {...(reason !== "other" && invalid)}
        >
          <option value="">Chọn lý do</option>
          {LEAVE_REASONS.map(({ value, label }) => (
            <option key={value} value={value}>
              {label}
            </option>
          ))}
        </select>
      </label>
      {reason === "other" && (
        <label className={LABEL}>
          Ghi rõ lý do <span className="text-red-600">*</span>
          <textarea
            rows={2}
            maxLength={500}
            value={note}
            disabled={isSending}
            onChange={(e) => form.setNote(e.target.value)}
            className={cn(FIELD, "mt-1 min-h-16")}
            {...invalid}
          />
        </label>
      )}
      {reasonMissing && (
        <p key={form.reasonChecks} ref={scrollToError} id="leave-reason-error" role="alert" className="text-sm text-red-700">
          {reasonMissing}
        </p>
      )}
    </div>
  );
}

interface UnpaidChargesProps {
  /** Một nhóm cho mỗi lớp em sẽ rời; hộp của một lớp thì không cần tên. */
  groups: { classId: string; className?: string; unpaid: UnpaidCharge[] }[] | undefined;
  /** Đang tính lại theo ngày mới: số cũ còn hiện nhưng mờ đi. */
  loading: boolean;
  loadError: string | null;
  onRetry: () => void;
  form: LeaveForm;
}

/** "Khoản chưa đóng", dùng chung cho hộp rời lớp và hộp đổi trạng thái học. */
export default function UnpaidCharges({ groups, loading, loadError, onRetry, form }: UnpaidChargesProps) {
  if (loadError) {
    return (
      <div role="alert" className="flex flex-wrap items-center gap-3 rounded-xl bg-red-50 px-3.5 py-2.5 text-sm text-red-700">
        {loadError}
        <Button type="button" variant="outline" className="min-h-10 bg-white" onClick={onRetry}>
          Thử lại
        </Button>
      </div>
    );
  }
  if (!groups) return <OverviewLoading>Đang tải khoản chưa đóng...</OverviewLoading>;

  const all = groups.flatMap((group) => group.unpaid);
  if (all.length === 0) {
    return <p className="rounded-xl bg-gray-50 px-3.5 py-2.5 text-sm text-gray-700">Lớp đang học không có khoản nào chưa đóng.</p>;
  }
  const isBlocked = all.some((charge) => charge.blockedReason);

  return (
    <section aria-label="Khoản chưa đóng" aria-busy={loading} className={cn("space-y-3", loading && "opacity-60")}>
      <h3 className="text-sm font-semibold text-gray-900">Khoản chưa đóng</h3>
      {isBlocked && !form.error?.cashPending && (
        <Note tone="warn">
          Có khoản tiền mặt đang chờ xác nhận. Xác nhận hoặc hủy khoản đó rồi mới tiếp tục được. <CashLink />{" "}
          <ReloadButton onClick={onRetry} />
        </Note>
      )}
      {groups.map(
        ({ classId, className, unpaid }) =>
          unpaid.length > 0 && (
            <div key={classId}>
              {className && <p className="mb-1.5 wrap-break-word text-sm text-gray-700">{className}</p>}
              <ul className="divide-y divide-gray-200 rounded-xl border border-gray-200">
                {unpaid.map((charge) => (
                  <ChargeRow
                    key={charge.studentPaymentRequestId}
                    charge={charge}
                    action={actionOf(charge, form.chosen)}
                    disabled={form.isSending || loading}
                    onChoose={(action) => form.choose(charge.studentPaymentRequestId, action)}
                  />
                ))}
              </ul>
            </div>
          ),
      )}
      <p className="flex flex-wrap items-baseline justify-between gap-2 text-sm" aria-live="polite">
        <span className="text-gray-700">Phụ huynh còn phải đóng</span>
        <b className="text-lg tabular-nums text-gray-900">{vnd(remainingOf(all, form.chosen))}</b>
      </p>
    </section>
  );
}

function ChargeRow({
  charge,
  action,
  disabled,
  onChoose,
}: {
  charge: UnpaidCharge;
  action: ChargeAction;
  disabled: boolean;
  onChoose: (action: ChargeAction) => void;
}) {
  const { title, overdue, heldSessions, totalSessions, allowedActions, blockedReason, finalAmount } = charge;
  const isCancelled = action === "cancel";
  const sessions = totalSessions
    ? heldSessions
      ? `Đã học ${heldSessions}/${totalSessions} buổi`
      : "Chưa học buổi nào"
    : "";
  const only = allowedActions.length === 1 && (isCancelled ? "khoản này sẽ hủy" : "giữ để thu tiếp");

  return (
    <li className="space-y-2.5 px-3.5 py-3">
      <div className="flex items-start justify-between gap-3 text-sm">
        <div className="min-w-0">
          <p className="wrap-break-word font-semibold text-gray-900">
            {title} {overdue && (
              <Tag tone="red" className="inline-block whitespace-nowrap">
                Quá hạn
              </Tag>
            )}
          </p>
          <p className="text-[13px] text-gray-600">{[sessions, only].filter(Boolean).join(" · ")}</p>
          {blockedReason && <p className="text-[13px] font-semibold text-amber-800">Đang chờ xác nhận tiền mặt</p>}
        </div>
        <span className="shrink-0 font-bold tabular-nums text-gray-900">
          {isCancelled ? (
            <s className="font-normal text-gray-600">{vnd(finalAmount)}</s>
          ) : (
            vnd(amountOf(charge, action))
          )}
        </span>
      </div>
      {allowedActions.length > 1 && !blockedReason && (
        <ChoiceButtons
          label={`Cách tính ${title}`}
          options={allowedActions.map((value) => ({ value, label: ACTION_LABEL[value] }))}
          value={action}
          disabled={disabled}
          onChange={onChoose}
        />
      )}
    </li>
  );
}
