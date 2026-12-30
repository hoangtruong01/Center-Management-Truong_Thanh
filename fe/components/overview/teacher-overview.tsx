"use client";

import { useMemo } from "react";
import { BookOpen, CalendarDays, NotebookPen, Star } from "lucide-react";
import { OverviewColumns } from "@/components/overview/overview-ui";
import StatGrid, { type StatItem } from "@/components/overview/stat-grid";
import TeacherLessonsCard from "@/components/overview/teacher/today-lessons";
import WaitingPapersCard, { waitingOf } from "@/components/overview/teacher/waiting-papers";
import TodayStrip from "@/components/overview/today-strip";
import PageHeading from "@/components/shell/page-heading";
import type { OpenLesson } from "@/components/teacher/schedule/teacher-week-grid";
import { decimalFixed } from "@/lib/decimal";
import { pathOf } from "@/lib/navigation";
import {
  fetchTwoWeekSessions,
  remainingThisWeek,
  todayLessons,
  upcomingLessons,
} from "@/lib/overview/lessons";
import { lessonGreeting, minutesOf, nearestLesson, nextLine, toDayLessons } from "@/lib/overview/today";
import { useLoad, useOnChange } from "@/lib/overview/use-load";
import { useNow, useOnNewDay } from "@/lib/overview/use-now";
import { onVnClock } from "@/lib/overview/vn-clock";
import { scheduleDayHref } from "@/lib/schedule/day-link";
import { substituteOf } from "@/lib/schedule/substitute";
import type { Lesson } from "@/lib/schedule/week-schedule";
import { feedbackService } from "@/lib/services/feedback.service";
import { teacherAssignmentService } from "@/lib/services/teacher-assignment.service";
import type { Class } from "@/lib/stores/classes-store";

const loadAssignments = () => teacherAssignmentService.getMyAssignments();
const loadRatings = () => feedbackService.getMyRatings();
const SCHEDULE = pathOf("teacher", "schedule");

/** Tổng quan của giáo viên (UXW-10). */
export default function TeacherOverview({
  name,
  classes,
  teacherId,
  version,
  onAttend,
}: {
  name: string;
  classes: Class[];
  teacherId: string;
  /** Đổi khi vừa lưu điểm danh hoặc lịch đã cũ: tải lại lịch, giữ các thẻ khác. */
  version: number;
  onAttend: (open: OpenLesson) => void;
}) {
  const now = useNow();
  const minute = minutesOf(now);
  const schedule = useLoad(fetchTwoWeekSessions);
  useOnNewDay(now, schedule.retry);
  useOnChange(version, schedule.retry);
  const assignments = useLoad(loadAssignments);
  const ratings = useLoad(loadRatings);

  const source = useMemo(
    () =>
      onVnClock({
        classes: classes.map((c) => ({ ...c, teacherName: c.teacher?.name })),
        sessions: schedule.data ?? [],
      }),
    [classes, schedule.data],
  );
  const subjectOf = (classId: string | undefined) => classes.find((c) => c._id === classId)?.subject;
  const isMine = (lesson: Lesson) => substituteOf(lesson, teacherId) !== "other";
  const lessons = todayLessons(source, now);
  const today = schedule.data
    ? toDayLessons(
        lessons.map(({ lesson }) => lesson),
        subjectOf,
        (lesson) => substituteOf(lesson, teacherId),
      )
    : null;
  const nearest = nearestLesson(
    schedule.data ? upcomingLessons(source, now).filter(({ lesson }) => isMine(lesson)) : [],
    now,
    "dạy",
  );

  const waiting = (assignments.data ?? [])
    .filter((assignment) => waitingOf(assignment) > 0)
    .sort((a, b) => waitingOf(b) - waitingOf(a));
  // API cũ chưa trả số bài chờ chấm: ẩn hẳn, không hiện nhầm số 0
  const hasCounts = (assignments.data ?? []).every((a) => a.ungradedCount !== undefined);
  // Dưới 3 lượt thì server trả null để giữ kín người đánh giá
  const rating = ratings.data?.stats.averageRating;
  const stats: StatItem[] = [
    {
      icon: BookOpen,
      tone: "blue",
      value: classes.filter((c) => c.status === "active").length,
      label: "Lớp đang dạy",
      href: pathOf("teacher", "classes"),
    },
    {
      icon: CalendarDays,
      tone: "green",
      value: schedule.data ? remainingThisWeek(source, now, isMine) : "—",
      label: "Buổi còn lại tuần này",
      href: SCHEDULE,
    },
  ];
  if (hasCounts) {
    stats.push({
      icon: NotebookPen,
      tone: "amber",
      value: assignments.data ? waiting.reduce((sum, a) => sum + waitingOf(a), 0) : "—",
      label: "Bài chờ chấm",
      href: pathOf("teacher", "grading"),
    });
  }
  if (rating) {
    stats.push({
      icon: Star,
      tone: "violet",
      value: decimalFixed(rating),
      label: "Điểm đánh giá",
      href: pathOf("teacher", "ratings"),
    });
  }

  return (
    <div className="space-y-4">
      <PageHeading text={lessonGreeting("dạy", name, today, minute)} />
      <TodayStrip
        title="Hôm nay"
        groups={today && [{ lessons: today }]}
        failed={schedule.failed}
        onRetry={schedule.retry}
        line={nextLine(today ?? [], minute, "dạy")}
        empty={{ text: nearest.text, href: scheduleDayHref(SCHEDULE, nearest.day) }}
        href={scheduleDayHref(SCHEDULE, now)}
        now={minute}
      />
      <StatGrid items={stats} />
      <OverviewColumns>
        <TeacherLessonsCard
          lessons={lessons}
          isReady={!!schedule.data}
          failed={schedule.failed}
          onRetry={schedule.retry}
          classes={classes}
          teacherId={teacherId}
          version={version}
          onAttend={onAttend}
        />
        {hasCounts && (
          <WaitingPapersCard assignments={assignments} waiting={waiting} subjectOf={subjectOf} />
        )}
      </OverviewColumns>
    </div>
  );
}
