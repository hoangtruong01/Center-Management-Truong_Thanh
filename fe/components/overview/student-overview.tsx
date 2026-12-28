"use client";

import { useCallback, useEffect, useMemo, useRef } from "react";
import { CalendarDays, CircleCheck, NotebookPen, Star } from "lucide-react";
import {
  FooterLink,
  LoadFailed,
  OverviewCard,
  OverviewColumns,
  OverviewLoading,
} from "@/components/overview/overview-ui";
import StatGrid from "@/components/overview/stat-grid";
import BadgesCard from "@/components/overview/student/badges-card";
import StudentFeesCard from "@/components/overview/student/fees-card";
import HomeworkCard from "@/components/overview/student/homework-card";
import StreakCard from "@/components/overview/student/streak-card";
import TodayStrip from "@/components/overview/today-strip";
import WeekAttendance from "@/components/overview/week-attendance";
import PageHeading from "@/components/shell/page-heading";
import api from "@/lib/api";
import { formatAttendanceRate } from "@/lib/attendance-rate";
import { decimal } from "@/lib/decimal";
import type { GradeSummary } from "@/lib/grades/grade-summary";
import { pathOf } from "@/lib/navigation";
import type { AttendanceStreak } from "@/lib/overview/badges";
import { remainingThisWeek, todayLessons, upcomingLessons } from "@/lib/overview/lessons";
import {
  lessonGreeting,
  minutesOf,
  nearestLesson,
  nextLine,
  remaining,
  toDayLessons,
} from "@/lib/overview/today";
import { useLoad } from "@/lib/overview/use-load";
import { useNow } from "@/lib/overview/use-now";
import { onVnClock } from "@/lib/overview/vn-clock";
import { weekMarks } from "@/lib/overview/week-marks";
import { localDateKey } from "@/lib/schedule/cancelled-slots";
import { scheduleDayHref } from "@/lib/schedule/day-link";
import { nearestDueFirst, studentAssignmentService } from "@/lib/services/student-assignment.service";
import { useAttendanceStore } from "@/lib/stores/attendance-store";
import { useStudentDashboardStore } from "@/lib/stores/student-dashboard-store";

const loadAssignments = () => studentAssignmentService.getMine();
const SCHEDULE = pathOf("student", "schedule");

/** Tổng quan của học sinh (UXW-10). */
export default function StudentOverview({
  studentId,
  name,
  grades,
}: {
  studentId: string;
  name: string;
  grades: GradeSummary | null;
}) {
  const now = useNow();
  const minute = minutesOf(now);
  const { data, isLoading, error, fetchDashboardData } = useStudentDashboardStore();
  const attendance = useAttendanceStore();
  const assignments = useLoad(loadAssignments);
  const streak = useLoad(
    useCallback(
      () =>
        api
          .get<AttendanceStreak>("/attendance/streak", { params: { studentId } })
          .then((response) => response.data),
      [studentId],
    ),
  );

  // fetchDashboardData đã ghi lỗi vào store, thẻ đọc từ đó
  const reload = useCallback(
    () => void fetchDashboardData(studentId).catch(() => {}),
    [fetchDashboardData, studentId],
  );
  useOnNewDay(now, reload);

  const failed = !isLoading && (!!error || !!data?.scheduleFailed);
  const isReady = !!data && !isLoading && !failed;
  const source = useMemo(
    () =>
      onVnClock({
        classes: data?.classes,
        sessions: data?.scheduleSessions,
        records: attendance.records,
      }),
    [data, attendance.records],
  );

  const subjectOf = (classId: string) => data?.classes.find((c) => c._id === classId)?.subject;
  const today = isReady
    ? toDayLessons(todayLessons(source, now).map(({ lesson }) => lesson), subjectOf)
    : null;
  const nearest = nearestLesson(isReady ? upcomingLessons(source, now) : [], now);
  const todo = assignments.data && nearestDueFirst(assignments.data.items, new Date());
  const average = grades?.average10 ?? null;

  return (
    <div className="space-y-4">
      <PageHeading text={lessonGreeting("học", name, today, minute)} />
      <TodayStrip
        title="Hôm nay"
        groups={today && [{ lessons: today }]}
        failed={failed}
        onRetry={reload}
        line={nextLine(today ?? [], minute)}
        empty={{ text: nearest.text, href: scheduleDayHref(SCHEDULE, nearest.day) }}
        href={scheduleDayHref(SCHEDULE, now)}
        now={minute}
      />
      <StatGrid
        items={[
          {
            icon: CalendarDays,
            tone: "blue",
            value: isReady ? remainingThisWeek(source, now) : "—",
            label: "Buổi còn lại tuần này",
            href: SCHEDULE,
          },
          {
            icon: NotebookPen,
            tone: "amber",
            value: todo ? todo.length : "—",
            label: "Bài chưa nộp",
            href: pathOf("student", "assignments"),
          },
          {
            icon: Star,
            tone: "violet",
            value: average === null ? "—" : decimal(average),
            label: "Điểm trung bình",
            href: pathOf("student", "grades"),
          },
          {
            icon: CircleCheck,
            tone: "green",
            value: formatAttendanceRate(data?.attendanceStats.rate),
            label: "Chuyên cần",
            href: SCHEDULE,
          },
        ]}
      />
      <OverviewColumns>
        <HomeworkCard
          items={todo}
          failed={assignments.failed}
          onRetry={assignments.retry}
          now={now}
        />
        <OverviewCard
          title="Chuyên cần tuần này"
          footer={<FooterLink href={SCHEDULE}>Xem điểm danh ở Lịch học</FooterLink>}
        >
          {attendance.error ? (
            <LoadFailed onRetry={() => void attendance.fetchAttendance({ studentId }).catch(() => {})}>
              Chưa tải được điểm danh.
            </LoadFailed>
          ) : attendance.isLoading || !data ? (
            <OverviewLoading>Đang tải điểm danh...</OverviewLoading>
          ) : (
            <WeekAttendance
              {...weekMarks(source.records ?? [], now, remaining(today ?? [], minute).length)}
            />
          )}
        </OverviewCard>
      </OverviewColumns>
      <OverviewColumns>
        <StudentFeesCard />
        <StreakCard streak={streak} />
      </OverviewColumns>
      <BadgesCard streak={streak} grades={grades} />
    </div>
  );
}

/** Để trang mở qua nửa đêm thì gọi `run` để tải lại lịch của ngày mới. */
function useOnNewDay(now: Date, run: () => void) {
  const today = localDateKey(now);
  const loaded = useRef(today);
  useEffect(() => {
    if (loaded.current === today) return;
    loaded.current = today;
    run();
  }, [today, run]);
}
