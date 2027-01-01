"use client";

import { useReducer, useRef, useState } from "react";
import { ReasonField } from "@/components/admin/scholarships/parts";
import type { Outcome } from "@/components/admin/scholarships/scholarships-view";
import PagedList from "@/components/paged-list";
import { Button } from "@/components/ui/button";
import { useConfirm } from "@/components/ui/confirm-dialog";
import { notify } from "@/lib/notify";
import { money } from "@/lib/overview/text";
import { useUrlPage } from "@/lib/paging/url-query";
import { usePagedList } from "@/lib/paging/use-paged-list";
import { removeRow } from "@/lib/remove-row";
import { loadOverCapCount } from "@/lib/scholarships/over-cap";
import { isReasonShort, MSG_REASON, periodText } from "@/lib/scholarships/text";
import { usePaymentRequestsStore, type ClassPaymentRequest } from "@/lib/stores/payment-requests-store";

const percent = (n: number) => `${n.toLocaleString("vi-VN", { maximumFractionDigits: 1 })}%`;

/** Khoản thu vượt trần học bổng: chưa gửi phụ huynh cho tới khi admin duyệt. */
export default function OverCapTab({ onDone }: { onDone: (outcome: Outcome | null) => void }) {
  const page = useUrlPage();
  const [version, reload] = useReducer((n: number) => n + 1, 0);
  const list = usePagedList<ClassPaymentRequest>(
    "/payment-requests/class",
    { status: "pending_exception", page },
    version,
  );
  /** Đã xử lý xong, bỏ khỏi màn trong lúc chờ danh sách mới. */
  const [doneIds, setDoneIds] = useState<string[]>([]);
  const box = useRef<HTMLElement>(null);

  const refresh = () => {
    reload();
    void loadOverCapCount();
  };

  return (
    <section ref={box} aria-label="Khoản thu vượt trần học bổng">
      <PagedList list={list} page={page} empty="Không có lớp nào đang chờ duyệt.">
        {(request) =>
          !doneIds.includes(request._id) && (
            <OverCapCard
              key={request._id}
              request={request}
              onStart={() => onDone(null)}
              onFailed={refresh}
              onDone={(text, card) => {
                onDone({ text });
                void removeRow(
                  card,
                  () => {
                    setDoneIds((ids) => [...ids, request._id]);
                    refresh();
                  },
                  { rest: () => box.current },
                );
              }}
            />
          )
        }
      </PagedList>
    </section>
  );
}

interface OverCapCardProps {
  request: ClassPaymentRequest;
  onStart: () => void;
  onFailed: () => void;
  onDone: (text: string, card: HTMLElement | null) => void;
}

function OverCapCard({ request, onStart, onFailed, onDone }: OverCapCardProps) {
  const approve = usePaymentRequestsStore((s) => s.approveClassRequestException);
  const reject = usePaymentRequestsStore((s) => s.rejectClassRequestException);
  const confirm = useConfirm();
  const card = useRef<HTMLElement>(null);
  const isSending = useRef(false);
  const [busy, setBusy] = useState(false);
  const [reason, setReason] = useState("");
  const [isMissing, setIsMissing] = useState(false);

  const { _id, className, periodKey, totalStudents, financialSnapshot: snapshot } = request;
  const heading = [className, periodKey && `kỳ ${periodText(periodKey)}`].filter(Boolean).join(" · ");
  const errorId = `reason-error-${_id}`;

  const run = async (action: () => Promise<void>, doneText: string) => {
    if (isSending.current) return;
    isSending.current = true;
    setBusy(true);
    onStart();
    try {
      await action();
      onDone(doneText, card.current);
    } catch (e) {
      notify.error(e instanceof Error ? e.message : "Chưa lưu được. Vui lòng thử lại.");
      isSending.current = false;
      setBusy(false);
      onFailed();
    }
  };

  const handleApprove = async () => {
    const confirmed = await confirm({
      title: `Duyệt khoản thu của lớp ${className}?`,
      description: "Phụ huynh và học sinh của lớp nhận khoản thu ngay.",
      confirmLabel: "Duyệt và gửi phụ huynh",
    });
    if (confirmed) {
      await run(() => approve(_id), `Đã duyệt khoản thu của lớp ${className}. Phụ huynh nhận thông báo.`);
    }
  };

  const handleReject = () => {
    if (isReasonShort(reason)) {
      setIsMissing(true);
      card.current?.querySelector("textarea")?.focus();
      return;
    }
    void run(() => reject(_id, reason.trim()), `Đã từ chối và hủy khoản thu của lớp ${className}.`);
  };

  return (
    <article ref={card} aria-label={heading} className="rounded-[20px] bg-white p-4 text-sm text-gray-900 lg:p-5">
      <h2 className="wrap-break-word text-base font-bold">{heading}</h2>
      <p className="mt-1.5">
        {totalStudents.toLocaleString("vi-VN")} học sinh.
        {snapshot && (
          <>
            {" "}
            Học bổng <b>{money(snapshot.scholarshipDiscountTotal)}</b>, bằng{" "}
            <b>{percent(snapshot.scholarshipDiscountRatio * 100)}</b> học phí niêm yết của lớp, vượt trần{" "}
            {percent(snapshot.discountCapPercent)}.
          </>
        )}
      </p>
      <p className="mb-3 mt-1 text-gray-600">Phụ huynh chưa nhận được khoản thu này.</p>
      <ReasonField
        label="Lý do"
        placeholder="Bắt buộc khi từ chối"
        value={reason}
        disabled={busy}
        aria-invalid={isMissing}
        aria-describedby={isMissing ? errorId : undefined}
        onChange={(e) => {
          setReason(e.target.value);
          setIsMissing(false);
        }}
      />
      {isMissing && (
        <p id={errorId} role="alert" className="mt-1 text-red-700">
          {MSG_REASON}
        </p>
      )}
      <div className="mt-3 flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
        <Button
          variant="outline"
          className="min-h-10 border-red-300 text-red-700 hover:bg-red-50 hover:text-red-800"
          disabled={busy}
          onClick={handleReject}
        >
          Từ chối, hủy khoản thu
        </Button>
        <Button className="min-h-10" disabled={busy} onClick={handleApprove}>
          Duyệt và gửi phụ huynh
        </Button>
      </div>
    </article>
  );
}
