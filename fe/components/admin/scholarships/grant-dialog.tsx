"use client";

import { useEffect, useRef, useState } from "react";
import {
  FIELD,
  FormError,
  LABEL,
  LevelField,
  Note,
  PeriodField,
  ReasonField,
  useFormError,
} from "@/components/admin/scholarships/parts";
import type { Outcome } from "@/components/admin/scholarships/scholarships-view";
import StudentPicker, { type PickedStudent } from "@/components/admin/scholarships/student-picker";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import api from "@/lib/api";
import { errorText } from "@/lib/approvals/requests";
import { logWarn } from "@/lib/log";
import { money } from "@/lib/overview/text";
import type { useGet } from "@/lib/paging/use-get";
import {
  existingScholarship,
  grantScholarship,
  isChangedElsewhere,
  type Scholarship,
  type ScholarshipMode,
  type ScholarshipSettings,
} from "@/lib/scholarships/api";
import {
  addMonths,
  capWarning,
  discountOf,
  isPeriod,
  isReasonShort,
  levelText,
  MSG_REASON,
  periodText,
  replacedBy,
  thisPeriod,
  unpaidText,
  valueError,
} from "@/lib/scholarships/text";
import { cn } from "@/lib/utils";

/** Học phí mẫu để thấy ngay số tiền gia đình phải đóng. */
const SAMPLE_FEE = 1_200_000;

const WHEN = [
  { now: false, label: "Giữ nguyên, chỉ giảm các khoản tạo sau này" },
  { now: true, label: "Tính lại ngay, báo phụ huynh số tiền mới" },
];

interface GrantDialogProps {
  settings: ReturnType<typeof useGet<ScholarshipSettings>>;
  onClose: () => void;
  onDone: (outcome: Outcome) => void;
}

export default function GrantDialog({ settings, onClose, onDone }: GrantDialogProps) {
  const types = settings.data?.types.filter((type) => type.active) ?? [];
  const [student, setStudent] = useState<PickedStudent | null>(null);
  /** null: theo loại đầu tiên. */
  const [typeId, setTypeId] = useState<string | null>(null);
  /** null: theo mức mặc định của loại. */
  const [level, setLevel] = useState<{ mode: ScholarshipMode; value: string } | null>(null);
  const [from, setFrom] = useState(() => addMonths(thisPeriod(), 1));
  const [to, setTo] = useState("");
  const [reason, setReason] = useState("");
  const [applyNow, setApplyNow] = useState(false);
  const [error, setError] = useFormError();
  const [busy, setBusy] = useState(false);
  const isSending = useRef(false);
  /** Học bổng của em đang chọn, mới nhất trước. */
  const [owned, setOwned] = useState<Scholarship[]>([]);
  const [attempt, setAttempt] = useState(0);
  const studentId = student?._id;

  useEffect(() => {
    if (!studentId) return;
    const request = new AbortController();
    api
      .get<{ items: Scholarship[] }>(`/scholarships/student/${studentId}`, { signal: request.signal })
      .then(
        ({ data }) => setOwned(data.items),
        // Không đọc được thì server vẫn chặn khi cấp trùng.
        (e: unknown) => !request.signal.aborted && logWarn("Không tải được học bổng của học sinh:", e),
      );
    return () => request.abort();
  }, [studentId, attempt]);

  const type = types.find((t) => t._id === typeId) ?? types[0];
  const mode = level?.mode ?? type?.defaultMode ?? "percent";
  const value = level?.value ?? (type ? String(type.defaultValue) : "");
  const amount = Number(value);
  const isLevelValid = !valueError(mode, amount);
  const replaced = isPeriod(from) ? replacedBy(owned, from, to || null) : null;
  const discount = isLevelValid ? discountOf(mode, amount, SAMPLE_FEE) : 0;

  const pick = (next: PickedStudent | null) => {
    setStudent(next);
    setOwned([]);
    setError("");
  };

  const problem = () => {
    if (!student) return "Hãy chọn học sinh.";
    if (!type) return "Hãy chọn loại học bổng.";
    if (!isLevelValid) return valueError(mode, amount);
    if (!isPeriod(from)) return "Hãy chọn kỳ bắt đầu.";
    if (to && !isPeriod(to)) return "Kỳ kết thúc chưa đúng, ví dụ 2027-05.";
    if (to && to < from) return "Kỳ kết thúc không được trước kỳ bắt đầu.";
    return isReasonShort(reason) ? MSG_REASON : "";
  };

  const submit = async () => {
    const wrong = problem();
    setError(wrong);
    if (wrong || !student || !type || isSending.current) return;
    isSending.current = true;
    setBusy(true);
    try {
      const { unpaid } = await grantScholarship({
        studentId: student._id,
        typeId: type._id,
        mode,
        value: amount,
        fromPeriod: from,
        toPeriod: to || null,
        reason: reason.trim(),
        replaceId: replaced?._id,
        applyToUnpaid: applyNow,
      });
      onDone({
        text: [`Đã cấp học bổng cho ${student.name}.`, unpaid && unpaidText(unpaid)].filter(Boolean).join(" "),
        warning: unpaid ? capWarning(unpaid) : "",
      });
    } catch (e) {
      const existing = existingScholarship(e);
      if (existing) {
        setOwned([existing]);
        setError("Em này vừa có học bổng khác. Xem lại bên dưới, bấm lần nữa nếu muốn thay.");
      } else {
        setError(errorText(e, "Chưa cấp được học bổng. Vui lòng thử lại."));
        if (isChangedElsewhere(e)) setAttempt((n) => n + 1);
      }
    } finally {
      isSending.current = false;
      setBusy(false);
    }
  };

  return (
    <Dialog open onOpenChange={() => !busy && onClose()}>
      <DialogContent className="max-w-2xl">
        <DialogHeader className="pr-8 text-left">
          <DialogTitle>Cấp học bổng</DialogTitle>
        </DialogHeader>

        {settings.error ? (
          <Note tone="error" className="mt-4 flex flex-wrap items-center gap-3">
            {settings.error}
            <Button type="button" variant="outline" className="min-h-10 bg-white" onClick={settings.retry}>
              Thử lại
            </Button>
          </Note>
        ) : (
          <form
            noValidate
            onSubmit={(e) => {
              e.preventDefault();
              void submit();
            }}
          >
            <FormError error={error} className="mt-4" />
            <div className="mt-4 grid gap-x-3.5 gap-y-3 sm:grid-cols-2">
              <div className="sm:col-span-2">
                <StudentPicker value={student} disabled={busy} onChange={pick} />
              </div>
              {replaced && (
                <Note tone="warn" className="sm:col-span-2">
                  Em này đang có học bổng {replaced.type?.name ?? "chưa ghi loại"} {levelText(replaced)}. Học bổng đó sẽ dừng từ kỳ {periodText(from)}.
                </Note>
              )}
              <label className={LABEL}>
                Loại
                <select
                  value={type?._id ?? ""}
                  disabled={busy || !settings.data}
                  onChange={(e) => {
                    setTypeId(e.target.value);
                    setLevel(null);
                  }}
                  className={cn(FIELD, "mt-1")}
                >
                  {types.length === 0 && (
                    <option value="">{settings.data ? "Chưa có loại nào đang dùng" : "Đang tải..."}</option>
                  )}
                  {types.map((t) => (
                    <option key={t._id} value={t._id}>
                      {t.name}
                    </option>
                  ))}
                </select>
              </label>
              <LevelField
                label="Mức giảm"
                mode={mode}
                value={value}
                disabled={busy}
                onChange={(change) => setLevel({ mode, value, ...change })}
              />
              <PeriodField label="Từ kỳ" value={from} disabled={busy} onChange={setFrom} />
              <PeriodField
                label="Đến kỳ (bỏ trống nếu không thời hạn)"
                value={to}
                min={from}
                disabled={busy}
                onChange={setTo}
              />
              <div className="sm:col-span-2">
                <ReasonField
                  label="Lý do"
                  value={reason}
                  disabled={busy}
                  placeholder="Ví dụ: có giấy xác nhận hộ nghèo năm 2026"
                  onChange={(e) => setReason(e.target.value)}
                />
              </div>
              <fieldset className="sm:col-span-2" disabled={busy}>
                <legend className={LABEL}>Khoản học phí đã tạo mà chưa đóng</legend>
                {WHEN.map(({ now, label }) => (
                  <label key={label} className="flex min-h-9 items-center gap-2.5 text-sm text-gray-900">
                    <input
                      type="radio"
                      name="apply"
                      checked={applyNow === now}
                      onChange={() => setApplyNow(now)}
                      className="h-4 w-4 shrink-0"
                    />
                    {label}
                  </label>
                ))}
              </fieldset>
            </div>
            <p className="mt-3 rounded-xl bg-blue-50 px-3.5 py-2.5 text-sm text-blue-900">
              Ví dụ học phí {money(SAMPLE_FEE)}: giảm <b>{money(discount)}</b>, phụ huynh đóng{" "}
              <b>{money(SAMPLE_FEE - discount)}</b>.
            </p>
            <DialogFooter>
              <Button type="button" variant="outline" className="min-h-10" disabled={busy} onClick={onClose}>
                Hủy
              </Button>
              <Button type="submit" className="min-h-10" disabled={busy || !type}>
                {busy ? "Đang cấp..." : "Cấp học bổng"}
              </Button>
            </DialogFooter>
          </form>
        )}
      </DialogContent>
    </Dialog>
  );
}
