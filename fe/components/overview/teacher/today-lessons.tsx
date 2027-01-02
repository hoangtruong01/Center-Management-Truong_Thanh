"use client";

import { useCallback } from "react";
import {
  ActionButton,
  FooterLink,
  LoadFailed,
  OverviewCard,
  OverviewLoading,
  OverviewNote,
  OverviewRow,
  Tag,
} from "@/components/overview/overview-ui";
import type { OpenLesson } from "@/components/teacher/schedule/teacher-week-grid";
import { SubjectTile } from "@/components/ui/icon";
import { clockText } from "@/lib/attendance/marking";
import { useMarkingRules } from "@/lib/attendance/use-rules";
import { pathOf } from "@/lib/navigation";
import { lessonTag, type DatedLesson } from "@/lib/overview/lessons";
import { fetchMarkedSessions } from "@/lib/overview/marked-lessons";
import { roomName } from "@/lib/overview/today";
import { useLoad, useOnChange } from "@/lib/overview/use-load";
import { useNow } from "@/lib/overview/use-now";
import { localDateKey } from "@/lib/schedule/cancelled-slots";
import { lessonWindows, markingTime } from "@/lib/schedule/class-time";
import { canOpenAttendance, substituteOf } from "@/lib/schedule/substitute";
import type { Lesson } from "@/lib/schedule/week-schedule";
import type { Class } from "@/lib/stores/classes-store";

const isStarted = (lesson: Lesson) => canOpenAttendance(lesson) && lesson.phase !== "upcoming";

/** Buổi dạy hôm nay và nút Điểm danh cho buổi đang mở điểm danh mà chưa điểm danh. */
export default function TeacherLessonsCard({
  lessons,
  isReady,
  failed,
  onRetry,
  classes,
  teacherId,
  version,
  onAttend,
}: {
  lessons: DatedLesson[];
  isReady: boolean;
  /** Chỉ tải được lịch cố định. */
  failed: boolean;
  onRetry: () => void;
  classes: Class[];
  teacherId: string;
  version: number;
  onAttend: (open: OpenLesson) => void;
}) {
  // Buổi theo lịch cố định chưa mở thì chưa thể có điểm danh, không cần hỏi server
  const classIds = lessons
    .filter(({ lesson }) => lesson.sessionId && isStarted(lesson))
    .map(({ lesson }) => lesson.classId)
    .join();
  const day = lessons[0] && localDateKey(lessons[0].date);
  const load = useCallback(() => fetchMarkedSessions(classIds.split(","), day), [classIds, day]);
  const marked = useLoad(classIds ? load : null);
  useOnChange(version, marked.retry);
  const rules = useMarkingRules();
  const now = useNow();

  return (
    <OverviewCard
      title="Buổi dạy hôm nay"
      footer={<FooterLink href={pathOf("teacher", "schedule")}>Xem lịch cả tuần</FooterLink>}
    >
      {failed && (
        <LoadFailed onRetry={onRetry}>
          Chưa tải được buổi học bù, kiểm tra và buổi nghỉ của hôm nay.
        </LoadFailed>
      )}
      {!isReady && !failed ? (
        <OverviewLoading>Đang tải lịch dạy...</OverviewLoading>
      ) : lessons.length === 0 ? (
        <OverviewNote>Hôm nay bạn không có buổi dạy.</OverviewNote>
      ) : (
        <ul>
          {lessons.map(({ date, lesson }) => {
            const classData = classes.find((c) => c._id === lesson.classId);
            const tag = lessonTag(lesson);
            const substitute = substituteOf(lesson, teacherId);
            const isKnown = !lesson.sessionId || !!marked.data || marked.failed;
            const isMarked = !!lesson.sessionId && !!marked.data?.has(lesson.sessionId);
            const canAttend = canOpenAttendance(lesson);
            const marking = markingTime(lessonWindows(date, lesson, rules), now);
            // Nhãn nằm dưới tên lớp: đặt ở mép phải thì trên điện thoại bị nút chat che
            const status = !canAttend ? null : !isStarted(lesson) ? (
              <Tag tone="gray">Sắp tới</Tag>
            ) : isMarked ? (
              <Tag tone="green">Đã điểm danh</Tag>
            ) : !isKnown ? null : marking.state === "paused" ? (
              <Tag tone="amber">Chưa điểm danh, mở lại lúc {clockText(marking.until)}</Tag>
            ) : marking.state === "locked" ? (
              <Tag tone="gray">Đã khóa điểm danh</Tag>
            ) : null;
            return (
              <OverviewRow
                key={lesson.key}
                lead={<SubjectTile subject={classData?.subject || lesson.className} />}
                title={`${lesson.startTime}, ${lesson.className}`}
                detail={[
                  lesson.room && roomName(lesson.room),
                  classData && `${classData.studentIds?.length ?? 0} học sinh`,
                  substitute === "me" && "dạy thay",
                  substitute === "other" && `${lesson.teacherName} dạy thay`,
                ]
                  .filter(Boolean)
                  .join(", ")}
                tag={
                  (tag || status) && (
                    <span className="flex flex-wrap gap-1.5">
                      {tag && <Tag tone={tag.tone}>{tag.text}</Tag>}
                      {status}
                    </span>
                  )
                }
              >
                {canAttend && !status && isKnown && (
                  <ActionButton
                    label="Điểm danh"
                    target={`${lesson.className} ${lesson.startTime}`}
                    onClick={() => onAttend({ lesson, classData, date })}
                  />
                )}
              </OverviewRow>
            );
          })}
        </ul>
      )}
    </OverviewCard>
  );
}
