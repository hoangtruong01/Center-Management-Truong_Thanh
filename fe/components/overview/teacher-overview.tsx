"use client";

import { useMemo } from "react";
import {
  ActionButton,
  ActionLink,
  FooterLink,
  LoadFailed,
  OverviewCard,
  OverviewColumns,
  OverviewLoading,
  OverviewNote,
  OverviewRow,
  StatStrip,
  Tag,
} from "@/components/overview/overview-ui";
import type { OpenLesson } from "@/components/teacher/schedule/teacher-week-grid";
import { pathOf } from "@/lib/navigation";
import {
  fetchThisWeekSessions,
  lessonTag,
  remainingThisWeek,
  roomText,
  todayLessons,
  type DatedLesson,
} from "@/lib/overview/lessons";
import { joinText } from "@/lib/overview/text";
import { useLoad, type Loaded } from "@/lib/overview/use-load";
import { canOpenAttendance, substituteOf } from "@/lib/schedule/substitute";
import {
  teacherAssignmentService,
  type Assignment,
} from "@/lib/services/teacher-assignment.service";
import type { Class } from "@/lib/stores/classes-store";

const MAX_ASSIGNMENTS = 5;
const loadAssignments = () => teacherAssignmentService.getMyAssignments();

interface TeacherOverviewProps {
  classes: Class[];
  teacherId: string;
  onAttend: (open: OpenLesson) => void;
}

/** Phần đầu Tổng quan của giáo viên: số liệu, buổi dạy hôm nay, bài chờ chấm (UXW-08). */
export default function TeacherOverview({ classes, teacherId, onAttend }: TeacherOverviewProps) {
  const week = useLoad(fetchThisWeekSessions);
  const assignments = useLoad(loadAssignments);
  const source = useMemo(
    () => ({
      classes: classes.map((c) => ({ ...c, teacherName: c.teacher?.name })),
      sessions: week.data ?? [],
    }),
    [classes, week.data],
  );
  const waiting = (assignments.data ?? []).filter((a) => (a.ungradedCount ?? 0) > 0);
  // API cũ chưa trả số bài chờ chấm: ẩn hẳn, không hiện nhầm số 0.
  const hasCounts = (assignments.data ?? []).every((a) => a.ungradedCount !== undefined);
  const papers = waiting.reduce((sum, a) => sum + (a.ungradedCount ?? 0), 0);

  return (
    <div className="space-y-4">
      <StatStrip
        stats={[
          {
            label: "Lớp đang dạy",
            value: classes.filter((c) => c.status === "active").length,
          },
          { label: "Buổi còn lại tuần này", value: week.data ? remainingThisWeek(source) : "—" },
          ...(hasCounts
            ? [{ label: "Bài chờ chấm", value: assignments.data ? papers : "—" }]
            : []),
        ]}
      />
      <OverviewColumns>
        <TodayLessons
          week={week}
          lessons={todayLessons(source)}
          classes={classes}
          teacherId={teacherId}
          onAttend={onAttend}
        />
        {hasCounts && <WaitingPapers assignments={assignments} waiting={waiting} />}
      </OverviewColumns>
    </div>
  );
}

function TodayLessons({
  week,
  lessons,
  classes,
  teacherId,
  onAttend,
}: TeacherOverviewProps & { week: Loaded<unknown>; lessons: DatedLesson[] }) {
  return (
    <OverviewCard
      title="Buổi dạy hôm nay"
      footer={<FooterLink href={pathOf("teacher", "schedule")}>Xem lịch cả tuần</FooterLink>}
    >
      {week.failed && (
        <LoadFailed onRetry={week.retry}>
          Chưa tải được buổi học bù, kiểm tra và buổi nghỉ của hôm nay.
        </LoadFailed>
      )}
      {!week.data && !week.failed ? (
        <OverviewLoading>Đang tải lịch dạy...</OverviewLoading>
      ) : lessons.length === 0 ? (
        <OverviewNote>Hôm nay không có buổi dạy nào.</OverviewNote>
      ) : (
        <ul>
          {lessons.map(({ date, lesson }) => {
            const classData = classes.find((c) => c._id === lesson.classId);
            const tag = lessonTag(lesson);
            const substitute = substituteOf(lesson, teacherId);
            return (
              <OverviewRow
                key={lesson.key}
                time={lesson.startTime}
                title={lesson.className}
                detail={joinText(
                  lesson.room && roomText(lesson.room),
                  classData && `${classData.studentIds?.length ?? 0} học sinh`,
                  substitute === "me" && "Dạy thay",
                  substitute === "other" && `${lesson.teacherName} dạy thay`,
                )}
              >
                {tag && <Tag tone={tag.tone}>{tag.text}</Tag>}
                {canOpenAttendance(lesson) && (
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

function WaitingPapers({
  assignments,
  waiting,
}: {
  assignments: Loaded<unknown>;
  waiting: Assignment[];
}) {
  const grading = pathOf("teacher", "grading");
  return (
    <OverviewCard
      title="Bài chờ chấm"
      footer={
        <FooterLink href={grading}>
          {waiting.length > MAX_ASSIGNMENTS ? `Xem cả ${waiting.length} bài tập` : "Xem mọi bài tập"}
        </FooterLink>
      }
    >
      {assignments.failed ? (
        <LoadFailed onRetry={assignments.retry}>Chưa tải được bài chờ chấm.</LoadFailed>
      ) : !assignments.data ? (
        <OverviewLoading>Đang tải bài tập...</OverviewLoading>
      ) : waiting.length === 0 ? (
        <OverviewNote>Không có bài nào chờ chấm.</OverviewNote>
      ) : (
        <ul>
          {waiting.slice(0, MAX_ASSIGNMENTS).map((assignment) => (
            <OverviewRow
              key={assignment._id}
              title={assignment.title}
              detail={joinText(assignment.classId?.name, `${assignment.ungradedCount} bài`)}
            >
              <ActionLink
                label="Chấm"
                target={assignment.title}
                href={`${grading}?bai=${assignment._id}`}
              />
            </OverviewRow>
          ))}
        </ul>
      )}
    </OverviewCard>
  );
}
