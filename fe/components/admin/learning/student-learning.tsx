"use client";

import { useRef, useState } from "react";
import ChangeStatusDialog from "@/components/admin/learning/change-status-dialog";
import { Tag } from "@/components/overview/overview-ui";
import { Button } from "@/components/ui/button";
import { useConfirm } from "@/components/ui/confirm-dialog";
import { Skeleton, SkeletonRegion } from "@/components/ui/skeleton";
import { errorText } from "@/lib/approvals/requests";
import { formatDate, toLocalDateString } from "@/lib/date";
import {
  changeLearningStatus,
  learningHistoryPath,
  type LearningEvent,
  type LearningState,
} from "@/lib/learning/api";
import { LEARNING_LOOK, reasonText } from "@/lib/learning/text";
import { notify } from "@/lib/notify";
import { useGet } from "@/lib/paging/use-get";
import { useClassesStore } from "@/lib/stores/classes-store";
import { useUsersStore } from "@/lib/stores/users-store";

interface StudentLearningProps {
  student: { _id: string; name: string; studentCode?: string } & LearningState;
}

/** Trạng thái học và quá trình học trong hồ sơ học sinh. Máy chủ cũ chưa có thì không hiện. */
export default function StudentLearning({ student }: StudentLearningProps) {
  /** Vừa đổi ở đây: hồ sơ đang mở vẫn giữ dữ liệu lúc mở. */
  const [changed, setChanged] = useState<LearningState | null>(null);
  const [version, setVersion] = useState(0);
  const [isChanging, setIsChanging] = useState(false);
  const [isReturning, setIsReturning] = useState(false);
  const returning = useRef(false);
  const confirm = useConfirm();
  const history = useGet<{ items: LearningEvent[] }>(learningHistoryPath(student._id), {}, version);
  if (history.noRoute) return null;

  const state = changed ?? student;
  const status = state.learningStatus ?? "active";
  const look = LEARNING_LOOK[status];
  const since = [
    state.learningStatusAt && status !== "active" && `Từ ${formatDate(state.learningStatusAt)}`,
    status === "paused" && state.expectedReturnAt && `hẹn quay lại ${formatDate(state.expectedReturnAt)}`,
  ].filter(Boolean);

  const apply = (next: LearningState) => {
    setChanged(next);
    setVersion((n) => n + 1);
    useUsersStore.getState().markChanged();
    useClassesStore.getState().markChanged();
  };

  const bringBack = async () => {
    if (returning.current) return;
    returning.current = true;
    try {
      const agreed = await confirm({
        title: `Cho ${student.name} học lại?`,
        description: "Trạng thái về Đang học. Em chưa ở lớp nào, hãy thêm em vào lớp ở mục Lớp học.",
        confirmLabel: "Cho học lại",
      });
      if (!agreed) return;
      setIsReturning(true);
      const today = toLocalDateString();
      await changeLearningStatus(student._id, { status: "active", effectiveAt: today });
      apply({ learningStatus: "active", learningStatusAt: today, expectedReturnAt: null });
      notify.success(`${student.name} đã về trạng thái Đang học.`);
    } catch (err) {
      notify.error(errorText(err, "Chưa đổi được trạng thái học. Vui lòng thử lại."));
    } finally {
      returning.current = false;
      setIsReturning(false);
    }
  };

  return (
    <section aria-label="Quá trình học" className="space-y-3 rounded-xl bg-gray-50 p-4 text-sm text-gray-900">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="min-w-0">
          <h4 className="flex flex-wrap items-center gap-2 font-semibold">
            Trạng thái học <Tag tone={look.tone}>{look.label}</Tag>
          </h4>
          {since.length > 0 && <p className="mt-0.5 text-[13px] text-gray-600">{since.join(", ")}</p>}
        </div>
        {status === "active" ? (
          <Button type="button" variant="outline" className="min-h-10 bg-white" onClick={() => setIsChanging(true)}>
            Đổi trạng thái
          </Button>
        ) : (
          <Button type="button" className="min-h-10" onClick={bringBack} disabled={isReturning}>
            {isReturning ? "Đang lưu..." : "Cho học lại"}
          </Button>
        )}
      </div>

      <h4 className="font-semibold">Quá trình học</h4>
      {history.error ? (
        <p role="alert" className="text-red-700">
          Chưa tải được quá trình học.{" "}
          <button type="button" onClick={history.retry} className="min-h-8 font-semibold underline">
            Thử lại
          </button>
        </p>
      ) : !history.data ? (
        <SkeletonRegion label="Đang tải quá trình học..." className="space-y-2">
          <Skeleton className="h-4 w-3/4" />
          <Skeleton className="h-4 w-1/2" />
        </SkeletonRegion>
      ) : history.data.items.length === 0 ? (
        <p className="text-gray-600">Chưa ghi nhận lần vào lớp, rời lớp nào.</p>
      ) : (
        <ol className="space-y-3 border-l-2 border-gray-200 pl-4">
          {history.data.items.map((event, index) => (
            <li key={`${event.at}-${event.type}-${event.classId ?? index}`}>
              <p className="wrap-break-word font-semibold">{eventTitle(event)}</p>
              <p className="wrap-break-word text-[13px] text-gray-600">{eventDetail(event)}</p>
            </li>
          ))}
        </ol>
      )}

      {isChanging && (
        <ChangeStatusDialog
          student={student}
          onClose={() => setIsChanging(false)}
          onDone={(next) => {
            setIsChanging(false);
            apply(next);
            notify.success(
              `Đã chuyển ${student.name} sang ${LEARNING_LOOK[next.learningStatus ?? "active"].label}.`,
            );
          }}
        />
      )}
    </section>
  );
}

function eventTitle({ type, className, status }: LearningEvent): string {
  if (type === "joined") return `Vào lớp ${className ?? ""}`.trim();
  if (type === "left_class") return `Rời lớp ${className ?? ""}`.trim();
  return status === "active" ? "Học lại" : LEARNING_LOOK[status ?? "active"].label;
}

function eventDetail(event: LearningEvent): string {
  const reason = reasonText(event);
  return [
    formatDate(event.at),
    event.type === "left_class" && event.joinedAt && `Học từ ${formatDate(event.joinedAt)}`,
    reason && `Lý do: ${reason}`,
    event.expectedReturnAt && `Hẹn quay lại ${formatDate(event.expectedReturnAt)}`,
  ]
    .filter(Boolean)
    .join(" · ");
}
