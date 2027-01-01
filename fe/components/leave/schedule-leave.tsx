"use client";

import { createContext, useContext, useState, type ReactNode } from "react";
import { FileText } from "lucide-react";
import LeaveDetailDialog from "@/components/leave/leave-detail";
import LeaveFormDialog from "@/components/leave/leave-form";
import LeaveListDialog from "@/components/leave/leave-list";
import { Tag } from "@/components/overview/overview-ui";
import { Button } from "@/components/ui/button";
import { isLearning } from "@/lib/learning/family";
import type { LeaveLesson } from "@/lib/leave/api";
import { closeLeave, openLeave, useOpenedLeave } from "@/lib/leave/open-leave";
import { lessonBadge, lessonText } from "@/lib/leave/text";
import { leaveChanged, useLeaveNotices, useLeaveVersion } from "@/lib/leave/updates";
import { useWeekLeaves } from "@/lib/leave/use-week-leaves";
import type { Lesson } from "@/lib/schedule/week-schedule";
import type { ChildInfo } from "@/lib/stores/parent-dashboard-store";

type View = { kind: "list" } | { kind: "form"; lesson?: LeaveLesson };

const LeaveContext = createContext<{
  lessonAt: (lesson: Lesson, date: Date) => LeaveLesson | undefined;
  open: (view: View) => void;
  canSend: boolean;
} | null>(null);

interface ScheduleLeaveProps {
  studentId: string | undefined;
  weekStart: Date;
  /** Các con của phụ huynh. Học sinh chỉ xem nên không truyền. */
  family?: ChildInfo[];
  children: ReactNode;
}

/** Bọc màn Lịch học: gắn đơn xin nghỉ vào từng buổi, mở hộp gửi đơn, danh sách và chi tiết đơn. */
export function ScheduleLeave({ studentId, weekStart, family, children }: ScheduleLeaveProps) {
  const version = useLeaveVersion();
  const [view, setView] = useState<View | null>(null);
  const openedId = useOpenedLeave();
  const lessonAt = useWeekLeaves(studentId, weekStart, version);
  const learners = family?.filter((child) => !child.archivedAt && isLearning(child)) ?? [];

  useLeaveNotices();

  return (
    <LeaveContext.Provider value={{ lessonAt, open: setView, canSend: learners.length > 0 }}>
      {children}
      {view?.kind === "list" && (
        <LeaveListDialog
          onNew={learners.length > 0 ? () => setView({ kind: "form" }) : undefined}
          onClose={() => setView(null)}
        />
      )}
      {view?.kind === "form" && (
        <LeaveFormDialog
          family={learners}
          childId={studentId}
          lesson={view.lesson}
          onStale={leaveChanged}
          onSent={() => {
            leaveChanged();
            setView({ kind: "list" });
          }}
          onClose={() => setView(null)}
        />
      )}
      {openedId && <LeaveDetailDialog key={openedId} id={openedId} onClose={closeLeave} />}
    </LeaveContext.Provider>
  );
}

function useLeave() {
  const context = useContext(LeaveContext);
  if (!context) throw new Error("useLeave must be used within ScheduleLeave");
  return context;
}

/** Hai nút ở đầu Lịch học của phụ huynh. */
export function LeaveActions() {
  const { open, canSend } = useLeave();
  return (
    <>
      <Button variant="outline" size="sm" className="min-h-10 text-sm" onClick={() => open({ kind: "list" })}>
        Đơn xin nghỉ
      </Button>
      {canSend && (
        <Button size="sm" className="min-h-10 text-sm" onClick={() => open({ kind: "form" })}>
          Xin nghỉ
        </Button>
      )}
    </>
  );
}

interface LessonLeaveProps {
  lesson: Lesson;
  date: Date;
  /** Nhãn của buổi khi không có đơn. */
  children: ReactNode;
}

/** Nhãn của một buổi chưa điểm danh: có đơn thì hiện trạng thái đơn thay cho nhãn thường. */
export function LessonLeaveBadge({ lesson, date, children }: LessonLeaveProps) {
  const badge = lessonBadge(useLeave().lessonAt(lesson, date)?.leave?.status);
  return badge ? (
    <Tag tone={badge.tone} className="block text-center">
      {badge.label}
    </Tag>
  ) : (
    children
  );
}

const LESSON_BUTTON = "min-h-10 w-full px-2 text-xs bg-white";

/** Nút "Xin nghỉ", "Xem đơn" dưới một buổi. */
export function LessonLeaveButtons({ lesson, date }: Omit<LessonLeaveProps, "children">) {
  const { lessonAt, open } = useLeave();
  const found = lessonAt(lesson, date);
  if (!found?.canRequest && !found?.leave) return null;
  const { leave, canRequest } = found;
  const about = `${found.className}, ${lessonText(found.startTime)}`;
  return (
    <div className="space-y-1.5 pt-1">
      {leave && (
        <Button
          variant="outline"
          size="sm"
          className={LESSON_BUTTON}
          aria-label={`Xem đơn xin nghỉ ${about}`}
          onClick={() => openLeave(leave.requestId)}
        >
          <FileText aria-hidden className="h-3.5 w-3.5 shrink-0" />
          Xem đơn
        </Button>
      )}
      {canRequest && (
        <Button
          variant="outline"
          size="sm"
          className={LESSON_BUTTON}
          aria-label={`${leave ? "Xin nghỉ lại" : "Xin nghỉ"} ${about}`}
          onClick={() => open({ kind: "form", lesson: found })}
        >
          {leave ? "Xin nghỉ lại" : "Xin nghỉ"}
        </Button>
      )}
    </div>
  );
}
