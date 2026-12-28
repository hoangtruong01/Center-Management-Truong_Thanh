"use client";

import { useMemo } from "react";
import {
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
import { pathOf } from "@/lib/navigation";
import {
  loadOverdueTodo,
  loadPendingCashTodo,
  loadPendingSessionTodo,
  loadRequestTodo,
} from "@/lib/overview/admin-todos";
import { fetchTodaySessions, lessonTag, roomText, todayLessons } from "@/lib/overview/lessons";
import { joinText, shortMoney } from "@/lib/overview/text";
import { useLoad } from "@/lib/overview/use-load";
import type { OverviewStats } from "@/lib/stores/admin-stats-store";
import type { Class } from "@/lib/stores/classes-store";

const MAX_LESSONS = 6;

/** Phần đầu Tổng quan của quản trị: số liệu, lịch hôm nay, việc cần làm (UXW-08). */
export default function AdminOverview({
  stats,
  classes,
}: {
  /** null khi chưa tải được số liệu. */
  stats: OverviewStats | null;
  classes: Class[];
}) {
  return (
    <div className="space-y-4">
      <StatStrip
        stats={[
          { label: "Học sinh", value: stats?.students.total ?? "—" },
          { label: "Giáo viên", value: stats?.teachers.total ?? "—" },
          { label: "Lớp đang mở", value: stats?.classes.active ?? "—" },
          { label: "Đã thu tháng này", value: stats ? shortMoney(stats.revenue.thisMonth) : "—" },
        ]}
      />
      <OverviewColumns>
        <TodaySchedule classes={classes} />
        <Todos />
      </OverviewColumns>
    </div>
  );
}

function TodaySchedule({ classes }: { classes: Class[] }) {
  const { data: sessions, failed, retry } = useLoad(fetchTodaySessions);
  const lessons = useMemo(
    () =>
      todayLessons({
        classes: classes.map((c) => ({ ...c, teacherName: c.teacher?.name })),
        sessions: sessions ?? [],
      }).map(({ lesson }) => lesson),
    [classes, sessions],
  );
  // Trung tâm nhiều lớp: bắt đầu từ buổi chưa kết thúc, vẫn hiện đủ số dòng.
  const next = lessons.findIndex((l) => l.phase !== "past");
  const from = Math.min(next < 0 ? lessons.length : next, Math.max(0, lessons.length - MAX_LESSONS));
  const shown = lessons.slice(from, from + MAX_LESSONS);
  const students = (classId: string) =>
    classes.find((c) => c._id === classId)?.studentIds?.length;

  return (
    <OverviewCard
      title="Lịch hôm nay"
      footer={
        <FooterLink href={pathOf("admin", "schedule")}>
          {lessons.length > shown.length ? `Xem cả ${lessons.length} buổi hôm nay` : "Xem lịch cả tuần"}
        </FooterLink>
      }
    >
      {failed && (
        <LoadFailed onRetry={retry}>
          Chưa tải được buổi học bù, kiểm tra và buổi nghỉ của hôm nay.
        </LoadFailed>
      )}
      {!sessions && !failed ? (
        <OverviewLoading>Đang tải lịch...</OverviewLoading>
      ) : shown.length === 0 ? (
        <OverviewNote>Hôm nay không có buổi học nào.</OverviewNote>
      ) : (
        <ul>
          {shown.map((lesson) => {
            const tag = lessonTag(lesson);
            const count = students(lesson.classId);
            return (
              <OverviewRow
                key={lesson.key}
                time={lesson.startTime}
                title={lesson.className}
                detail={joinText(lesson.teacherName, lesson.room && roomText(lesson.room))}
              >
                {tag ? (
                  <Tag tone={tag.tone}>{tag.text}</Tag>
                ) : (
                  count !== undefined && <Tag tone="gray">{count} học sinh</Tag>
                )}
              </OverviewRow>
            );
          })}
        </ul>
      )}
    </OverviewCard>
  );
}

function Todos() {
  const items = [
    {
      what: "yêu cầu chờ xử lý",
      button: "Mở",
      href: pathOf("admin", "requests"),
      todo: useLoad(loadRequestTodo),
    },
    {
      what: "buổi học chờ duyệt",
      button: "Duyệt",
      href: pathOf("admin", "schedule"),
      todo: useLoad(loadPendingSessionTodo),
    },
    {
      what: "giao dịch tiền mặt chờ xác nhận",
      button: "Xác nhận",
      href: `${pathOf("admin", "payments")}?tab=cash`,
      todo: useLoad(loadPendingCashTodo),
    },
    {
      what: "khoản thu quá hạn",
      button: "Xem",
      href: pathOf("admin", "payments"),
      todo: useLoad(loadOverdueTodo),
    },
  ];
  const failed = items.filter(({ todo }) => todo.failed);
  const loading = items.some(({ todo }) => !todo.data && !todo.failed);
  const waiting = items.filter(({ todo }) => (todo.data?.count ?? 0) > 0);

  return (
    <OverviewCard title="Việc cần làm">
      {failed.length > 0 && (
        <LoadFailed onRetry={() => failed.forEach(({ todo }) => todo.retry())}>
          Chưa tải được số {failed.map(({ what }) => what).join(", ")}.
        </LoadFailed>
      )}
      {waiting.length > 0 && (
        <ul>
          {waiting.map(({ what, button, href, todo }) => {
            const title = `${todo.data!.count} ${what}`;
            return (
              <OverviewRow key={what} title={title} detail={todo.data!.detail}>
                <ActionLink label={button} target={title} href={href} />
              </OverviewRow>
            );
          })}
        </ul>
      )}
      {loading ? (
        <OverviewLoading>Đang tải...</OverviewLoading>
      ) : (
        waiting.length === 0 &&
        failed.length === 0 && <OverviewNote>Không có việc nào đang chờ.</OverviewNote>
      )}
    </OverviewCard>
  );
}
