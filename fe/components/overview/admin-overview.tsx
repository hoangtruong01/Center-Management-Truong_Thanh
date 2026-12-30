"use client";

import { useMemo } from "react";
import { Banknote, BookOpen, UserRound, UsersRound } from "lucide-react";
import AdminCharts from "@/components/overview/admin/charts";
import NearlyFullCard from "@/components/overview/admin/nearly-full";
import { TodosCard, useAdminTodos } from "@/components/overview/admin/todos";
import { OverviewColumns } from "@/components/overview/overview-ui";
import StatGrid from "@/components/overview/stat-grid";
import TodayStrip from "@/components/overview/today-strip";
import PageHeading from "@/components/shell/page-heading";
import { logWarn } from "@/lib/log";
import { pathOf } from "@/lib/navigation";
import { adminGreeting, branchShifts, nextShiftLine } from "@/lib/overview/admin-day";
import { fetchTwoWeekSessions, todayLessons, upcomingLessons } from "@/lib/overview/lessons";
import { shortMoney } from "@/lib/overview/text";
import { minutesOf, nearestLesson, toDayLessons } from "@/lib/overview/today";
import { useLoad } from "@/lib/overview/use-load";
import { useNow, useOnNewDay } from "@/lib/overview/use-now";
import { onVnClock } from "@/lib/overview/vn-clock";
import { scheduleDayHref } from "@/lib/schedule/day-link";
import { useAdminStatsStore } from "@/lib/stores/admin-stats-store";
import { useBranchesStore } from "@/lib/stores/branches-store";
import { useClassesStore } from "@/lib/stores/classes-store";

const SCHEDULE = pathOf("admin", "schedule");
const USERS = pathOf("admin", "users");

/** Tổng quan của quản trị (UXW-10). */
export default function AdminOverview({ name }: { name: string }) {
  const now = useNow();
  const minute = minutesOf(now);
  const schedule = useLoad(fetchTwoWeekSessions);
  useOnNewDay(now, schedule.retry);
  const todos = useAdminTodos();
  const { branches } = useBranchesStore();
  const { classes, isLoaded, error: classesError, fetchClasses } = useClassesStore();
  const { dashboardData, error: statsError, fetchDashboardOverview } = useAdminStatsStore();

  const source = useMemo(
    () => onVnClock({ classes, sessions: schedule.data ?? [] }),
    [classes, schedule.data],
  );
  const isReady = isLoaded && !!schedule.data;
  const lessons = todayLessons(source, now).flatMap(({ lesson }) =>
    toDayLessons([lesson]).map((l) => ({ ...l, classId: lesson.classId })),
  );
  const nearest = nearestLesson(isReady ? upcomingLessons(source, now) : [], now);

  const classesFailed = !isLoaded && !!classesError;
  const retryClasses = () => {
    fetchClasses().catch((err: unknown) => logWarn("Không tải được danh sách lớp:", err));
  };
  const retryStats = () => {
    fetchDashboardOverview().catch((err: unknown) => logWarn("Không tải được số liệu:", err));
  };
  const stats = dashboardData?.overview;

  return (
    <div className="space-y-4">
      <PageHeading text={adminGreeting(name, todos.waiting)} />
      <TodayStrip
        title="Số lớp học theo ca"
        groups={isReady ? branchShifts(lessons, classes, branches) : null}
        failed={classesFailed || schedule.failed}
        onRetry={() => {
          if (classesFailed) retryClasses();
          if (schedule.failed) schedule.retry();
        }}
        line={nextShiftLine(lessons, minute)}
        empty={{ text: nearest.text, href: scheduleDayHref(SCHEDULE, nearest.day) }}
        href={scheduleDayHref(SCHEDULE, now)}
        now={minute}
      />
      <StatGrid
        items={[
          { icon: UsersRound, tone: "blue", value: stats?.students.total ?? "—", label: "Học sinh", href: USERS },
          { icon: UserRound, tone: "teal", value: stats?.teachers.total ?? "—", label: "Giáo viên", href: `${USERS}?role=teacher` },
          {
            icon: BookOpen,
            tone: "violet",
            value: stats?.classes.active ?? "—",
            label: "Lớp đang mở",
            href: pathOf("admin", "classes"),
          },
          {
            icon: Banknote,
            tone: "green",
            value: stats ? shortMoney(stats.revenue.thisMonth) : "—",
            label: "Đã thu tháng này",
            href: pathOf("admin", "finance"),
          },
        ]}
      />
      <OverviewColumns>
        <TodosCard items={todos.items} />
        <NearlyFullCard
          classes={isLoaded ? classes : null}
          failed={classesFailed}
          onRetry={retryClasses}
        />
      </OverviewColumns>
      <AdminCharts data={dashboardData} failed={!!statsError} onRetry={retryStats} />
    </div>
  );
}
