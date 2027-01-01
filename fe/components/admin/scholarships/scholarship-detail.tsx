"use client";

import { useReducer, useRef, useState, type FormEvent } from "react";
import { FormError, Note, PeriodField, Pill, ReasonField, useFormError } from "@/components/admin/scholarships/parts";
import type { Outcome } from "@/components/admin/scholarships/scholarships-view";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { errorText } from "@/lib/approvals/requests";
import { useGet } from "@/lib/paging/use-get";
import {
  extendScholarship,
  isChangedElsewhere,
  resumeStop,
  stopScholarship,
  type ScholarshipDetail,
} from "@/lib/scholarships/api";
import {
  addMonths,
  capWarning,
  historyText,
  isPeriod,
  isReasonShort,
  levelText,
  MSG_REASON,
  periodText,
  statusOf,
  unpaidText,
} from "@/lib/scholarships/text";

const EXTEND_MONTHS = 3;

interface ScholarshipDetailDialogProps {
  id: string;
  onClose: () => void;
  onDone: (outcome: Outcome) => void;
}

export default function ScholarshipDetailDialog({ id, onClose, onDone }: ScholarshipDetailDialogProps) {
  const [version, reload] = useReducer((n: number) => n + 1, 0);
  const { data, error: loadError, retry } = useGet<ScholarshipDetail>(`/scholarships/${id}`, {}, version);
  const [form, setForm] = useState<"stop" | "extend" | null>(null);
  const [reason, setReason] = useState("");
  const [to, setTo] = useState("");
  const [error, setError] = useFormError();
  const [busy, setBusy] = useState(false);
  const isSending = useRef(false);

  const problem = (item: ScholarshipDetail) => {
    if (form === "extend" && to) {
      if (!isPeriod(to)) return "Kỳ kết thúc chưa đúng, ví dụ 2027-05.";
      if (item.toPeriod && to <= item.toPeriod) {
        return `Kỳ kết thúc mới phải sau kỳ ${periodText(item.toPeriod)}.`;
      }
    }
    return isReasonShort(reason) ? MSG_REASON : "";
  };

  const send = async (item: ScholarshipDetail): Promise<string> => {
    const { name } = item.student;
    if (form === "extend") {
      await extendScholarship(id, to || null, reason.trim());
      return to
        ? `Đã gia hạn học bổng của ${name} đến kỳ ${periodText(to)}.`
        : `Đã gia hạn học bổng của ${name}, không thời hạn.`;
    }
    const { current } = await stopScholarship(id, reason.trim());
    const left = current?.lastPeriod
      ? ` Em còn học bổng ${current.type?.name ?? "chưa ghi loại"} ${levelText(current)} đến hết kỳ ${periodText(current.lastPeriod)}.`
      : "";
    return `Đã dừng học bổng của ${name}.${left}`;
  };

  const resume = async (item: ScholarshipDetail): Promise<Outcome> => {
    const { unpaid } = await resumeStop(id, item.stopReason || "Tính tiếp các khoản chưa đóng");
    return {
      text: [`Đã tính xong các khoản chưa đóng của ${item.student.name}.`, unpaid && unpaidText(unpaid)]
        .filter(Boolean)
        .join(" "),
      warning: unpaid ? capWarning(unpaid) : "",
    };
  };

  const submit = (event: FormEvent, item: ScholarshipDetail) => {
    event.preventDefault();
    const wrong = problem(item);
    setError(wrong);
    if (!wrong) void run(async () => ({ text: await send(item) }));
  };

  const run = async (action: () => Promise<Outcome>) => {
    if (isSending.current) return;
    isSending.current = true;
    setError("");
    setBusy(true);
    try {
      onDone(await action());
    } catch (e) {
      setError(errorText(e, "Chưa lưu được. Vui lòng thử lại."));
      if (isChangedElsewhere(e)) {
        setForm(null);
        reload();
      }
    } finally {
      isSending.current = false;
      setBusy(false);
    }
  };

  const canEdit = data?.status === "active" || data?.status === "upcoming";
  const cancel = (
    <Button type="button" variant="outline" className="min-h-10" disabled={busy} onClick={onClose}>
      Hủy
    </Button>
  );

  return (
    <Dialog open onOpenChange={() => !busy && onClose()}>
      <DialogContent className="max-w-xl">
        <DialogHeader className="pr-8 text-left">
          <DialogTitle className="wrap-break-word">
            {data ? [data.student.name, data.student.studentCode].filter(Boolean).join(" · ") : "Chi tiết học bổng"}
          </DialogTitle>
        </DialogHeader>

        <FormError error={error} className="mt-4" />
        {loadError && (
          <Note tone="error" className="mt-4 flex flex-wrap items-center gap-3">
            {loadError}
            <Button type="button" variant="outline" className="min-h-10 bg-white" onClick={retry}>
              Thử lại
            </Button>
          </Note>
        )}
        {!data && !loadError && (
          <p role="status" className="py-6 text-center text-sm text-gray-600">
            Đang tải...
          </p>
        )}

        {data && <Facts item={data} />}

        {data?.unpaidPending && (
          <Note tone="warn" className="mt-4 flex flex-wrap items-center gap-3">
            <span className="min-w-0 flex-1 basis-52">Đã dừng, chưa tính lại xong các khoản chưa đóng.</span>
            <Button type="button" className="min-h-10" disabled={busy} onClick={() => run(() => resume(data))}>
              {busy ? "Đang tính..." : "Tính tiếp"}
            </Button>
          </Note>
        )}

        {data && form && (
          <form noValidate className="mt-4 space-y-3" onSubmit={(e) => submit(e, data)}>
            {form === "extend" && (
              <PeriodField
                label="Đến kỳ (bỏ trống nếu không thời hạn)"
                value={to}
                disabled={busy}
                onChange={setTo}
              />
            )}
            <ReasonField
              autoFocus
              label={form === "stop" ? "Lý do dừng" : "Lý do gia hạn"}
              value={reason}
              disabled={busy}
              onChange={(e) => setReason(e.target.value)}
            />
            {form === "stop" && (
              <p className="text-[13px] text-gray-600">
                {data.status === "upcoming"
                  ? "Học bổng này chưa tới kỳ nên sẽ bị bỏ hẳn. Học bổng cũ mà nó đã thay không tự chạy lại, muốn giảm tiếp thì cấp mới."
                  : "Các khoản tạo từ nay thu đủ học phí. Khoản đã tạo giữ nguyên."}
              </p>
            )}
            <DialogFooter>
              {cancel}
              <Button
                type="submit"
                variant={form === "stop" ? "destructive" : undefined}
                className="min-h-10"
                disabled={busy}
              >
                {busy ? "Đang lưu..." : form === "stop" ? "Dừng học bổng" : "Gia hạn"}
              </Button>
            </DialogFooter>
          </form>
        )}

        {data && !form && (
          <DialogFooter>
            {canEdit && (
              <Button
                type="button"
                variant="outline"
                className="min-h-10 border-red-300 text-red-700 hover:bg-red-50 hover:text-red-800"
                onClick={() => {
                  setError("");
                  setForm("stop");
                }}
              >
                Dừng học bổng
              </Button>
            )}
            {canEdit && data.toPeriod && (
              <Button
                type="button"
                variant="outline"
                className="min-h-10"
                onClick={() => {
                  setError("");
                  setTo(addMonths(data.toPeriod ?? "", EXTEND_MONTHS));
                  setForm("extend");
                }}
              >
                Gia hạn
              </Button>
            )}
            <Button type="button" className="min-h-10" onClick={onClose}>
              Đóng
            </Button>
          </DialogFooter>
        )}
      </DialogContent>
    </Dialog>
  );
}

function Facts({ item }: { item: ScholarshipDetail }) {
  const { label, tone } = statusOf(item);
  const { type, fromPeriod, toPeriod, reason, history } = item;
  const start = fromPeriod ? `từ kỳ ${periodText(fromPeriod)}` : "có từ trước";
  return (
    <div className="mt-3 space-y-3 text-sm text-gray-900">
      <p>
        <Pill tone={tone}>{label}</Pill>
      </p>
      <p className="wrap-break-word">
        <b>{type?.name ?? "Chưa ghi loại"}</b>, giảm {levelText(item)}, {start}{" "}
        {toPeriod ? `đến kỳ ${periodText(toPeriod)}` : "đến khi dừng"}.
        {reason && (
          <>
            <br />
            Lý do: {reason}
          </>
        )}
      </p>
      <div>
        <h3 className="font-bold">Lịch sử</h3>
        {history.length === 0 ? (
          <p className="mt-1 text-gray-600">Chưa có thay đổi nào được ghi.</p>
        ) : (
          <ul className="mt-1 list-disc space-y-1 pl-5">
            {history.map((entry, i) => (
              <li key={i} className="wrap-break-word">
                {new Date(entry.at).toLocaleDateString("vi-VN")} · {entry.by?.name ?? "Hệ thống"}:{" "}
                {historyText(entry)}
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}
