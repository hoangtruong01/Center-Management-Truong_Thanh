"use client";

import { useEffect, useReducer, useRef, useState } from "react";
import { BadgeCheck, Check, CircleAlert, Clock, History, LockKeyhole } from "lucide-react";
import { ACTION } from "@/components/admin/payments/charge-actions";
import ChargeForm from "@/components/admin/payments/charge-form";
import ChargeHistory from "@/components/admin/payments/charge-history";
import ChargeMenu from "@/components/admin/payments/charge-menu";
import { Tag } from "@/components/overview/overview-ui";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { InlineIcon } from "@/components/ui/icon";
import { Skeleton, SkeletonRegion } from "@/components/ui/skeleton";
import { notify } from "@/lib/notify";
import { useGet } from "@/lib/paging/use-get";
import {
  actionsOf,
  daysLate,
  vnd,
  vnDateKey,
  type ChargeAction,
  type ClassCharges,
  type StudentCharge,
} from "@/lib/payments/charge";
import { feeDate, isOverdue, isUnpaid, totalOf } from "@/lib/payments/fees";
import type { ClassPaymentRequest } from "@/lib/stores/payment-requests-store";
import { cn } from "@/lib/utils";

interface ClassRequestStudentsProps {
  request: ClassPaymentRequest;
  /** Vừa sửa một khoản: số ở danh sách khoản thu và dải số tổng đã cũ. */
  onChanged: () => void;
  onClose: () => void;
}

const menuId = (id: string) => `sua-khoan-${id}`;
const rowId = (id: string) => `khoan-${id}`;

/** Khoản của từng học sinh trong một khoản thu. Admin điều chỉnh, miễn, gia hạn từng em ở đây (FIN-04). */
export default function ClassRequestStudents({ request, onChanged, onClose }: ClassRequestStudentsProps) {
  const [version, reload] = useReducer((n: number) => n + 1, 0);
  const { data, error, retry } = useGet<ClassCharges>(`/payment-requests/class/${request._id}/students`, {}, version);
  const [editing, setEditing] = useState<{ charge: StudentCharge; action: ChargeAction } | null>(null);
  const [openMenu, setOpenMenu] = useState<string | null>(null);
  const [openHistory, setOpenHistory] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  /** Khoản vừa sửa: quay lại danh sách thì tiêu điểm về đúng dòng đó. */
  const lastEdited = useRef<string | null>(null);

  useEffect(() => {
    const id = lastEdited.current;
    if (editing || !id) return;
    lastEdited.current = null;
    (document.getElementById(menuId(id)) ?? document.getElementById(rowId(id)))?.focus();
  }, [editing]);

  const edit = (charge: StudentCharge, action: ChargeAction) => {
    lastEdited.current = charge._id;
    setOpenMenu(null);
    setEditing({ charge, action });
  };
  const back = (changed = false) => {
    setEditing(null);
    if (!changed) return;
    reload();
    onChanged();
  };

  // Escape đóng menu trước, rồi mới đóng hộp.
  const close = () => {
    if (busy) return;
    if (!openMenu) return onClose();
    setOpenMenu(null);
    document.getElementById(menuId(openMenu))?.focus();
  };

  const students = data?.students ?? [];
  const isPendingException = request.status === "pending_exception";

  return (
    <Dialog open onOpenChange={close}>
      <DialogContent className={cn("flex flex-col overflow-hidden p-0", editing ? "max-w-lg" : "max-w-2xl")}>
        {editing ? (
          <ChargeForm
            key={`${editing.charge._id}-${editing.action}`}
            charge={editing.charge}
            action={editing.action}
            feeName={`${request.className} · ${request.title}`}
            busy={busy}
            onBusy={setBusy}
            onSwitch={(action) => setEditing({ ...editing, action })}
            onBack={back}
            onDone={() => {
              notify.success(ACTION[editing.action].done(editing.charge.studentName));
              setOpenHistory(editing.charge._id);
              back(true);
            }}
          />
        ) : (
          <>
            <DialogHeader className="space-y-0.5 px-4 pb-3 pr-14 pt-4 text-left sm:px-5">
              <DialogTitle className="wrap-break-word font-extrabold text-gray-900">{request.title}</DialogTitle>
              <p className="text-sm text-gray-600">
                {[
                  request.className,
                  request.dueDate && `hạn chung ${feeDate(request.dueDate)}`,
                  `${vnd(request.amount)} mỗi em`,
                ]
                  .filter(Boolean)
                  .join(" · ")}
              </p>
            </DialogHeader>

            <div
              role="region"
              aria-label="Học sinh trong khoản thu"
              tabIndex={0}
              className="min-h-0 flex-1 space-y-3 overflow-y-auto px-4 pb-4 pt-1 focus:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-blue-500 sm:px-5"
            >
              {isPendingException ? (
                <div role="status" className="rounded-xl bg-amber-50 px-3.5 py-3 text-sm text-amber-900">
                  <b className="block">
                    <InlineIcon icon={LockKeyhole} /> Chờ duyệt ngoại lệ
                  </b>
                  Học bổng của lớp vượt trần nên khoản này chưa gửi gia đình. Duyệt hoặc từ chối trước rồi mới sửa từng
                  em được.
                </div>
              ) : (
                <Totals charges={data && !error ? students : null} failed={!!error} />
              )}

              {error ? (
                <div role="alert" className="py-8 text-center text-sm text-red-700">
                  <p className="font-bold">Không tải được danh sách học sinh</p>
                  <p>{error}</p>
                  <Button variant="outline" className="mt-3 min-h-10" onClick={retry}>
                    Thử lại
                  </Button>
                </div>
              ) : !data ? (
                <SkeletonRegion label="Đang tải danh sách học sinh..." className="space-y-3">
                  {[1, 2, 3, 4].map((n) => (
                    <Skeleton key={n} className="h-16 rounded-xl" />
                  ))}
                </SkeletonRegion>
              ) : students.length === 0 ? (
                <p className="py-8 text-center text-sm text-gray-600">Khoản thu này chưa có học sinh nào.</p>
              ) : (
                <ul className="divide-y divide-gray-200 rounded-xl border border-gray-200">
                  {students.map((charge, i) => (
                    <ChargeRow
                      key={charge._id}
                      charge={charge}
                      request={request}
                      upward={i > 2}
                      isMenuOpen={openMenu === charge._id}
                      isHistoryOpen={openHistory === charge._id}
                      onMenu={(open) => setOpenMenu(open ? charge._id : null)}
                      onHistory={() => setOpenHistory(openHistory === charge._id ? null : charge._id)}
                      onEdit={(action) => edit(charge, action)}
                    />
                  ))}
                </ul>
              )}
            </div>

            <DialogFooter className="mt-0 border-t border-gray-200 px-4 py-3 sm:px-5">
              <Button variant="outline" className="min-h-10" onClick={onClose}>
                Đóng
              </Button>
            </DialogFooter>
          </>
        )}
      </DialogContent>
    </Dialog>
  );
}

/** Đã thu, còn phải thu và số em được miễn. Khoản được miễn không cộng vào số nào. */
function Totals({ charges, failed }: { charges: StudentCharge[] | null; failed: boolean }) {
  const stats: [string, (list: StudentCharge[]) => string][] = [
    ["Đã thu", (list) => vnd(totalOf(list.filter((c) => c.status === "paid")))],
    ["Còn phải thu", (list) => vnd(totalOf(list.filter(isUnpaid)))],
    ["Được miễn", (list) => `${list.filter((c) => c.status === "waived").length} em`],
  ];
  return (
    <dl className="flex flex-wrap gap-px overflow-hidden rounded-[20px] border border-gray-200 bg-gray-200">
      {stats.map(([label, value]) => (
        <div key={label} className="flex-auto bg-white px-3 py-2.5 sm:px-4">
          <dt className="text-[13px] text-gray-600">{label}</dt>
          <dd className="whitespace-nowrap text-base font-extrabold tabular-nums text-gray-900 sm:text-xl">
            {charges ? value(charges) : failed ? "—" : "…"}
          </dd>
        </div>
      ))}
    </dl>
  );
}

interface ChargeRowProps {
  charge: StudentCharge;
  request: ClassPaymentRequest;
  upward: boolean;
  isMenuOpen: boolean;
  isHistoryOpen: boolean;
  onMenu: (open: boolean) => void;
  onHistory: () => void;
  onEdit: (action: ChargeAction) => void;
}

function ChargeRow({
  charge,
  request,
  upward,
  isMenuOpen,
  isHistoryOpen,
  onMenu,
  onHistory,
  onEdit,
}: ChargeRowProps) {
  const { _id, studentName, studentCode, dueDate, discountAmount, scholarshipPercent, finalAmount } = charge;
  const actions = request.status === "active" ? actionsOf(charge) : [];
  const history = charge.adjustments ?? [];
  const historyId = `lich-su-${_id}`;
  const ownDue = dueDate && (!request.dueDate || vnDateKey(dueDate) !== vnDateKey(request.dueDate));
  const detail = [
    studentCode,
    ownDue && `hạn riêng ${feeDate(dueDate)}`,
    discountAmount > 0 &&
      `đã trừ học bổng ${scholarshipPercent > 0 ? `${scholarshipPercent}%: ` : ""}${vnd(discountAmount)}`,
  ].filter(Boolean);

  return (
    <li
      id={rowId(_id)}
      tabIndex={-1}
      className="flex flex-wrap items-center gap-x-3 gap-y-2 px-3.5 py-3 focus:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-blue-500"
    >
      <div className="min-w-0 flex-1 basis-44">
        <p className="wrap-break-word font-bold text-gray-900">{studentName}</p>
        {detail.length > 0 && <p className="text-[13px] text-gray-600">{detail.join(" · ")}</p>}
        <p className="mt-1">
          <ChargeTag charge={charge} />
        </p>
      </div>
      <div className="flex w-full flex-wrap items-center justify-end gap-2 sm:ml-auto sm:w-auto">
        <span
          className={cn(
            "mr-auto whitespace-nowrap font-bold tabular-nums sm:mr-0",
            charge.status === "waived" ? "text-gray-600 line-through" : "text-gray-900",
          )}
        >
          {vnd(finalAmount)}
        </span>
        {history.length > 0 && (
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="min-h-10"
            aria-expanded={isHistoryOpen}
            aria-controls={historyId}
            aria-label={`Lịch sử điều chỉnh của ${studentName}, ${history.length} lần`}
            onClick={onHistory}
          >
            <History className="h-4 w-4" aria-hidden />
            <span className="hidden sm:inline">Lịch sử</span> ({history.length})
          </Button>
        )}
        {actions.length > 0 && (
          <ChargeMenu
            id={menuId(_id)}
            name={studentName}
            actions={actions}
            open={isMenuOpen}
            upward={upward}
            onToggle={onMenu}
            onPick={onEdit}
          />
        )}
      </div>
      {isHistoryOpen && history.length > 0 && <ChargeHistory id={historyId} items={history} />}
    </li>
  );
}

function ChargeTag({ charge }: { charge: StudentCharge }) {
  if (charge.status === "paid") {
    return (
      <Tag tone="green">
        <InlineIcon icon={Check} flat /> Đã đóng
      </Tag>
    );
  }
  if (charge.status === "waived") {
    return (
      <Tag tone="violet">
        <InlineIcon icon={BadgeCheck} /> Được miễn
      </Tag>
    );
  }
  if (charge.status === "cancelled") return <Tag tone="gray">Đã hủy</Tag>;
  if (charge.dueDate && isOverdue(charge)) {
    return (
      <Tag tone="red">
        <InlineIcon icon={CircleAlert} /> Quá hạn {daysLate(charge.dueDate)} ngày
      </Tag>
    );
  }
  return (
    <Tag tone="amber">
      <InlineIcon icon={Clock} /> Chờ đóng
    </Tag>
  );
}
