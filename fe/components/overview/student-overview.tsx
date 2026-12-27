"use client";

import {
  ActionLink,
  FooterLink,
  LoadFailed,
  OverviewCard,
  OverviewColumns,
  OverviewNote,
  OverviewRow,
  StatStrip,
} from "@/components/overview/overview-ui";
import UpcomingLessons from "@/components/overview/upcoming-lessons";
import { formatAttendanceRate } from "@/lib/attendance-rate";
import { pathOf } from "@/lib/navigation";
import { remainingThisWeek, upcomingLessons, type LessonSource } from "@/lib/overview/lessons";
import { joinText, scoreText } from "@/lib/overview/text";
import { useLoad } from "@/lib/overview/use-load";
import { formatDayMonth } from "@/lib/schedule/week";
import {
  groupOf,
  sortForGroup,
  studentAssignmentService,
} from "@/lib/services/student-assignment.service";

const MAX_ASSIGNMENTS = 4;
const loadAssignments = () => studentAssignmentService.getMine();

/** Phần đầu Tổng quan của học sinh: số liệu, buổi học sắp tới, bài cần nộp (UXW-08). */
export default function StudentOverview({
  source,
  averageScore,
  attendanceRate,
}: {
  source: LessonSource;
  /** Thang 10; null khi chưa có điểm. */
  averageScore: number | null;
  attendanceRate: number | null | undefined;
}) {
  const assignments = useLoad(loadAssignments);
  const todo = sortForGroup(
    (assignments.data?.items ?? []).filter((item) => groupOf(item) === "todo"),
    "todo",
  );
  const all = pathOf("student", "assignments");

  return (
    <div className="space-y-4">
      <StatStrip
        stats={[
          { label: "Buổi còn lại tuần này", value: remainingThisWeek(source) },
          { label: "Bài chưa nộp", value: assignments.data ? todo.length : "—" },
          { label: "Điểm trung bình", value: scoreText(averageScore) },
          { label: "Chuyên cần", value: formatAttendanceRate(attendanceRate) },
        ]}
      />
      <OverviewColumns>
        <UpcomingLessons
          title="Buổi học sắp tới"
          lessons={upcomingLessons(source)}
          scheduleHref={pathOf("student", "schedule")}
        />
        <OverviewCard
          title="Bài cần nộp"
          footer={
            <FooterLink href={all}>
              {todo.length > MAX_ASSIGNMENTS ? `Xem cả ${todo.length} bài cần nộp` : "Xem mọi bài tập"}
            </FooterLink>
          }
        >
          {assignments.failed ? (
            <LoadFailed onRetry={assignments.retry}>Chưa tải được bài tập.</LoadFailed>
          ) : !assignments.data ? (
            <OverviewNote loading>Đang tải bài tập...</OverviewNote>
          ) : todo.length === 0 ? (
            <OverviewNote>Không còn bài nào cần nộp.</OverviewNote>
          ) : (
            <ul>
              {todo.slice(0, MAX_ASSIGNMENTS).map(({ assignment, state }) => (
                <OverviewRow
                  key={assignment._id}
                  title={assignment.title}
                  detail={
                    <>
                      {joinText(assignment.className, `hạn ${formatDayMonth(new Date(assignment.dueDate))}`)}
                      {state === "overdue" && (
                        <span className="whitespace-nowrap font-bold text-red-700"> · Quá hạn</span>
                      )}
                    </>
                  }
                >
                  <ActionLink
                    label="Làm bài"
                    target={assignment.title}
                    href={`${all}?bai=${assignment._id}`}
                  />
                </OverviewRow>
              ))}
            </ul>
          )}
        </OverviewCard>
      </OverviewColumns>
    </div>
  );
}
