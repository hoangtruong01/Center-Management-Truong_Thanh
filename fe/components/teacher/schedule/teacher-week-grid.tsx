"use client";

/** Lịch dạy một tuần của giáo viên. Bấm vào buổi, kể cả buổi dạy thay, để mở điểm danh. */
import { CircleCheck, ClipboardCheck, Clock, Lock, MapPin, Users } from "lucide-react";
import { Button } from "@/components/ui/button";
import { InlineIcon } from "@/components/ui/icon";
import { useMarkingRules } from "@/lib/attendance/use-rules";
import { clockText } from "@/lib/attendance/marking";
import { useNow } from "@/lib/overview/use-now";
import { cn } from "@/lib/utils";
import { cancelledSlotLabel, localDateKey } from "@/lib/schedule/cancelled-slots";
import { dayAnchor } from "@/lib/schedule/day-link";
import { hasEnded, hasStarted, lessonWindows, markingTime, type MarkingRules } from "@/lib/schedule/class-time";
import { formatDayMonth } from "@/lib/schedule/week";
import { canOpenAttendance, substituteOf } from "@/lib/schedule/substitute";
import { lessonKindText, type Lesson, type ScheduleDay } from "@/lib/schedule/week-schedule";
import type { Class } from "@/lib/stores/classes-store";

export interface OpenLesson {
  lesson: Lesson;
  /** Không có khi dạy thay (server không cho xem lớp của người khác) hoặc chưa tải được lớp. */
  classData: Class | undefined;
  date: Date;
}

interface TeacherWeekGridProps {
  days: ScheduleDay[];
  classes: Class[];
  teacherId: string;
  /** Chưa tải được buổi thật: lịch chỉ gồm giờ cố định. */
  failed: boolean;
  onRetry: () => void;
  onOpen: (open: OpenLesson) => void;
}

export default function TeacherWeekGrid({
  days,
  classes,
  teacherId,
  failed,
  onRetry,
  onOpen,
}: TeacherWeekGridProps) {
  const rules = useMarkingRules();
  const now = useNow();
  return (
    <div className="space-y-3">
      {failed && (
        <div
          role="alert"
          className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-amber-50 px-4 py-3 text-sm text-amber-900"
        >
          Chưa tải được buổi học bù, kiểm tra và buổi nghỉ của tuần này.
          <Button variant="outline" size="sm" onClick={onRetry}>
            Thử lại
          </Button>
        </div>
      )}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 xl:grid-cols-7 gap-3">
        {days.map((day) => (
          <div
            key={localDateKey(day.date)}
            {...dayAnchor(day.date)}
            className="outline-none focus:ring-2 focus:ring-blue-500 rounded-[20px] bg-white overflow-hidden flex flex-col"
          >
            <div className="bg-blue-600 text-white px-3 py-2 text-center">
              <p className="text-xs font-semibold leading-tight uppercase">
                {day.date.toLocaleDateString("vi-VN", { weekday: "long" })}
              </p>
              <p className="text-[11px] leading-tight">{formatDayMonth(day.date)}</p>
            </div>
            {day.lessons.length === 0 ? (
              <p className="flex-1 flex items-center justify-center text-sm text-gray-500 py-8">
                Không có lịch
              </p>
            ) : (
              <div className="flex-1 p-3 space-y-3">
                {day.lessons.map((lesson) => {
                  const classData = classes.find((c) => c._id === lesson.classId);
                  return (
                    <LessonCard
                      key={lesson.key}
                      lesson={lesson}
                      date={day.date}
                      classData={classData}
                      teacherId={teacherId}
                      rules={rules}
                      now={now}
                      onOpen={onOpen}
                    />
                  );
                })}
              </div>
            )}
          </div>
        ))}
      </div>
    </div>
  );
}

function LessonCard({
  lesson,
  date,
  classData,
  teacherId,
  rules,
  now,
  onOpen,
}: {
  lesson: Lesson;
  date: Date;
  classData: Class | undefined;
  teacherId: string;
  rules: MarkingRules;
  /** Đồng hồ Việt Nam. */
  now: Date;
  onOpen: (open: OpenLesson) => void;
}) {
  const isCancelled = lesson.attendance === "cancelled";
  const isOpenable = canOpenAttendance(lesson);
  // Ô lịch chỉ tính theo giờ buổi; hộp điểm danh mới hỏi máy chủ, gồm cả thời gian bảo trì.
  const marking = isOpenable ? markingTime(lessonWindows(date, lesson, rules), now) : null;
  const isNow =
    isOpenable && hasStarted(date, lesson.startTime, now) && !hasEnded(date, lesson.endTime, now);
  const kind = lessonKindText(lesson);
  const substitute = substituteOf(lesson, teacherId);

  return (
    <button
      type="button"
      disabled={!isOpenable}
      onClick={() => onOpen({ lesson, classData, date })}
      className={cn(
        "block w-full space-y-2 rounded-lg border border-gray-200 p-3 text-center shadow-sm transition-shadow focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500",
        isCancelled ? "bg-gray-50" : "bg-blue-50",
        isOpenable ? "cursor-pointer hover:shadow-md" : "cursor-default",
        isNow && "ring-2 ring-green-400",
      )}
    >
      <span
        className={cn(
          "block text-sm font-semibold",
          isCancelled ? "text-gray-500 line-through" : "text-blue-700",
        )}
      >
        {lesson.className}
      </span>
      {isCancelled && (
        <span className="block text-xs font-medium text-gray-700 bg-gray-200 rounded-md py-1 px-2">
          {cancelledSlotLabel(lesson.cancelReason)}
        </span>
      )}
      {kind && <span className="block text-xs font-semibold text-purple-700">{kind}</span>}
      {classData?.subject && (
        <span className="block text-xs text-gray-600">{classData.subject}</span>
      )}
      {substitute === "me" && (
        <span className="block text-xs font-medium text-amber-800">Dạy thay</span>
      )}
      {substitute === "other" && (
        <span className="block text-xs text-amber-800">{lesson.teacherName} dạy thay</span>
      )}
      {lesson.room && <span className="block text-xs text-gray-600"><InlineIcon icon={MapPin} />{lesson.room}</span>}
      <span className="block text-xs text-gray-800 font-medium bg-white rounded-md py-1 px-2">
        {lesson.startTime} - {lesson.endTime}
      </span>
      {classData && (
        <span className="block text-xs text-gray-600">
          <InlineIcon icon={Users} />
          {classData.studentIds?.length || 0} học sinh
        </span>
      )}
      {isNow && (
        <span className="block text-xs text-green-700 font-medium"><InlineIcon icon={CircleCheck} />Đang trong giờ học</span>
      )}
      {marking?.state === "open" && (
        <span className="block text-xs font-semibold text-blue-700">
          <InlineIcon icon={ClipboardCheck} />
          Điểm danh, đóng lúc {clockText(marking.until)}
        </span>
      )}
      {marking?.state === "paused" && (
        <span className="block text-xs font-medium text-gray-600">
          <InlineIcon icon={Clock} />
          Mở lại lúc {clockText(marking.until)} để sửa
        </span>
      )}
      {marking?.state === "locked" && (
        <span className="block text-xs font-medium text-gray-600">
          <InlineIcon icon={Lock} />
          Đã khóa sửa
        </span>
      )}
    </button>
  );
}
