"use client";

import { useId, useRef, useState, type ReactNode } from "react";
import { ArrowLeft, BadgeCheck } from "lucide-react";
import { ACTION } from "@/components/admin/payments/charge-actions";
import { FIELD, LABEL } from "@/components/admin/scholarships/parts";
import { Button } from "@/components/ui/button";
import { DialogFooter, DialogTitle } from "@/components/ui/dialog";
import { InlineIcon } from "@/components/ui/icon";
import { errorText } from "@/lib/approvals/requests";
import {
  amountError,
  changeCharge,
  conflictOf,
  dueDateError,
  REASON_MAX,
  REASON_MIN,
  vnd,
  vnDateKey,
  type ChargeAction,
  type ChargeChange,
  type StudentCharge,
} from "@/lib/payments/charge";
import { feeDate } from "@/lib/payments/fees";
import { cn } from "@/lib/utils";

interface ChargeFormProps {
  charge: StudentCharge;
  /** Vd. "Toán 9A · Học phí tháng 12/2026". */
  feeName: string;
  action: ChargeAction;
  busy: boolean;
  onBusy: (busy: boolean) => void;
  onSwitch: (action: ChargeAction) => void;
  /** `changed`: số ở danh sách đã cũ, phải tải lại. */
  onBack: (changed?: boolean) => void;
  onDone: () => void;
}

/** Một việc sửa khoản của một học sinh: số tiền, miễn, bỏ miễn hoặc gia hạn. Luôn phải có lý do. */
export default function ChargeForm({
  charge,
  feeName,
  action,
  busy,
  onBusy,
  onSwitch,
  onBack,
  onDone,
}: ChargeFormProps) {
  const text = ACTION[action];
  const [today] = useState(() => vnDateKey(Date.now()));
  const [amount, setAmount] = useState<number | null>(null);
  const [dueDate, setDueDate] = useState("");
  const [reason, setReason] = useState("");
  const [errors, setErrors] = useState({ value: "", reason: "" });
  const [failure, setFailure] = useState("");
  const [conflict, setConflict] = useState<ReturnType<typeof conflictOf>>(null);
  const isSending = useRef(false);
  const form = useRef<HTMLFormElement>(null);
  const valueId = useId();
  const reasonId = useId();

  const submit = async () => {
    const trimmed = reason.trim();
    const wrong = {
      value: action === "adjust" ? amountError(amount, charge) : action === "extend" ? dueDateError(dueDate, charge) : "",
      reason: trimmed.length < REASON_MIN ? `Ghi lý do, ít nhất ${REASON_MIN} ký tự.` : "",
    };
    setErrors(wrong);
    setFailure("");
    if (wrong.value || wrong.reason) {
      form.current?.querySelector<HTMLElement>(`[id="${wrong.value ? valueId : reasonId}"]`)?.focus();
      return;
    }
    if (isSending.current) return;
    isSending.current = true;
    onBusy(true);
    const base = { expectedAmount: charge.finalAmount, reason: trimmed };
    const change: ChargeChange =
      action === "adjust"
        ? { ...base, action, newAmount: amount ?? 0 }
        : action === "extend"
          ? { ...base, action, newDueDate: dueDate }
          : { ...base, action };
    try {
      await changeCharge(charge._id, change);
      onDone();
    } catch (error) {
      const changed = conflictOf(error);
      setConflict(changed);
      if (!changed) setFailure(errorText(error, "Chưa lưu được. Vui lòng thử lại."));
    } finally {
      isSending.current = false;
      onBusy(false);
    }
  };

  return (
    <form
      ref={form}
      noValidate
      className="flex min-h-0 flex-1 flex-col"
      onSubmit={(e) => {
        e.preventDefault();
        void submit();
      }}
    >
      <div className="flex items-start gap-2 px-4 pb-3 pr-14 pt-4 sm:pl-5">
        <button
          type="button"
          aria-label="Quay lại danh sách"
          disabled={busy}
          onClick={() => onBack(conflict !== null)}
          className="-ml-2 -mt-1 grid h-10 w-10 shrink-0 place-items-center rounded-lg text-gray-700 hover:bg-gray-100 focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-500"
        >
          <ArrowLeft className="h-5 w-5" aria-hidden />
        </button>
        <div className="min-w-0">
          <DialogTitle className="font-extrabold text-gray-900">{text.title}</DialogTitle>
          <p className="text-sm text-gray-600">
            {charge.studentName}
            {charge.studentCode && ` · ${charge.studentCode}`}
          </p>
        </div>
      </div>

      <div className="min-h-0 flex-1 space-y-4 overflow-y-auto px-4 pb-4 sm:px-5">
        {conflict && (
          <Box alert className="bg-red-50 text-red-800">
            <b className="block">Chưa lưu được. {conflict.title}</b>
            {conflict.note}
          </Box>
        )}
        <Facts charge={charge} feeName={feeName} />

        {!conflict && (
          <>
            {failure && (
              <Box alert className="bg-red-50 text-red-800">
                {failure}
              </Box>
            )}
            {action === "adjust" && (
              <div>
                <Label htmlFor={valueId}>Số tiền mới</Label>
                <div className="relative mt-1">
                  <input
                    id={valueId}
                    autoFocus
                    type="text"
                    inputMode="numeric"
                    autoComplete="off"
                    value={amount === null ? "" : amount.toLocaleString("vi-VN")}
                    disabled={busy}
                    aria-invalid={!!errors.value}
                    aria-describedby={`${valueId}-loi ${valueId}-ghi`}
                    onChange={(e) => {
                      const digits = e.target.value.replace(/\D/g, "").slice(0, 12);
                      setAmount(digits ? Number(digits) : null);
                    }}
                    className={cn(FIELD, "pr-8", errors.value && "border-red-500")}
                  />
                  <span aria-hidden className="absolute right-3 top-1/2 -translate-y-1/2 text-sm text-gray-600">
                    đ
                  </span>
                </div>
                <FieldError id={`${valueId}-loi`}>{errors.value}</FieldError>
                <p id={`${valueId}-ghi`} className="mt-1 text-[13px] text-gray-600">
                  {difference(amount, charge)}
                </p>
                {amount === 0 && errors.value && (
                  <Button type="button" variant="outline" className="mt-2 min-h-10" onClick={() => onSwitch("waive")}>
                    <InlineIcon icon={BadgeCheck} /> Chuyển sang Miễn
                  </Button>
                )}
              </div>
            )}
            {action === "extend" && (
              <div>
                <Label htmlFor={valueId}>Hạn đóng mới</Label>
                <input
                  id={valueId}
                  autoFocus
                  type="date"
                  min={today}
                  value={dueDate}
                  disabled={busy}
                  aria-invalid={!!errors.value}
                  aria-describedby={`${valueId}-loi`}
                  onChange={(e) => setDueDate(e.target.value)}
                  className={cn(FIELD, "mt-1", errors.value && "border-red-500")}
                />
                <FieldError id={`${valueId}-loi`}>{errors.value}</FieldError>
              </div>
            )}
            {action === "waive" && (
              <Box className="bg-[#f0e9ff] text-[#4c1d95]">
                <b className="block">Gia đình không phải đóng khoản {vnd(charge.finalAmount)}</b>
                Khoản được miễn không tính vào doanh thu. Miễn nhầm thì mở lại khoản này và chọn &quot;Bỏ miễn&quot;.
              </Box>
            )}
            {action === "unwaive" && (
              <Box className="bg-amber-50 text-amber-900">
                <b className="block">Gia đình lại phải đóng {vnd(charge.finalAmount)}</b>
                Đây là số tiền trước khi miễn.
                {charge.dueDate &&
                  vnDateKey(charge.dueDate) < today &&
                  ` Hạn ${feeDate(charge.dueDate)} đã qua nên khoản sẽ hiện "Quá hạn" ngay. Cần thêm thời gian thì bỏ miễn xong chọn "Gia hạn".`}
              </Box>
            )}
            <div>
              <Label htmlFor={reasonId}>Lý do</Label>
              <textarea
                id={reasonId}
                autoFocus={action === "waive" || action === "unwaive"}
                rows={3}
                maxLength={REASON_MAX}
                placeholder={text.example}
                value={reason}
                disabled={busy}
                aria-invalid={!!errors.reason}
                aria-describedby={`${reasonId}-loi`}
                onChange={(e) => setReason(e.target.value)}
                className={cn(FIELD, "mt-1", errors.reason && "border-red-500")}
              />
              <FieldError id={`${reasonId}-loi`}>{errors.reason}</FieldError>
            </div>
            <p className="text-[13px] text-gray-600">{text.notice}</p>
          </>
        )}
      </div>

      <DialogFooter className="mt-0 border-t border-gray-200 px-4 py-3 sm:px-5">
        {conflict ? (
          <Button type="button" autoFocus className="min-h-10" onClick={() => onBack(true)}>
            Quay lại danh sách
          </Button>
        ) : (
          <>
            <Button type="button" variant="outline" className="min-h-10" disabled={busy} onClick={() => onBack()}>
              Hủy
            </Button>
            <Button type="submit" className="min-h-10" disabled={busy}>
              {busy ? "Đang lưu..." : text.submit}
            </Button>
          </>
        )}
      </DialogFooter>
    </form>
  );
}

function Facts({ charge, feeName }: { charge: StudentCharge; feeName: string }) {
  const rows: [string, string][] = [
    ["Khoản thu", feeName],
    ...(charge.discountAmount > 0
      ? ([
          ["Học phí", vnd(charge.baseAmount)],
          ["Học bổng", `- ${vnd(charge.discountAmount)}`],
        ] as [string, string][])
      : []),
    ["Đang phải đóng", charge.status === "waived" ? "0 đ (được miễn)" : vnd(charge.finalAmount)],
    ["Hạn đóng", charge.dueDate ? feeDate(charge.dueDate) : "Không có hạn"],
  ];
  return (
    <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 rounded-xl bg-gray-50 px-3.5 py-3 text-sm">
      {rows.map(([label, value]) => (
        <div key={label} className="contents">
          <dt className="text-gray-600">{label}</dt>
          <dd className="wrap-break-word text-right font-bold text-gray-900">{value}</dd>
        </div>
      ))}
    </dl>
  );
}

function difference(amount: number | null, { baseAmount, finalAmount }: StudentCharge): ReactNode {
  if (amount === null) return `Nhập số tiền em phải đóng, cao nhất bằng học phí gốc ${vnd(baseAmount)}.`;
  if (amount === finalAmount) return "Bằng số tiền hiện tại.";
  return (
    <>
      {amount < finalAmount ? "Giảm" : "Tăng"} <b>{vnd(Math.abs(amount - finalAmount))}</b> so với hiện tại.
    </>
  );
}

function Label({ htmlFor, children }: { htmlFor: string; children: ReactNode }) {
  return (
    <label htmlFor={htmlFor} className={LABEL}>
      {children} <span className="text-red-600">*</span>
    </label>
  );
}

function FieldError({ id, children }: { id: string; children: string }) {
  return (
    <p id={id} role="alert" className="mt-1 text-sm font-semibold text-red-700 empty:hidden">
      {children}
    </p>
  );
}

function Box({ alert, className, children }: { alert?: boolean; className: string; children: ReactNode }) {
  return (
    <div role={alert ? "alert" : undefined} className={cn("rounded-xl px-3.5 py-3 text-sm", className)}>
      {children}
    </div>
  );
}
