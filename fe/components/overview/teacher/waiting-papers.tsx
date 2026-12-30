import {
  FooterLink,
  LoadFailed,
  OverviewCard,
  OverviewLoading,
  OverviewNote,
  OverviewRow,
  ProgressBar,
} from "@/components/overview/overview-ui";
import { SubjectTile } from "@/components/ui/icon";
import { pathOf } from "@/lib/navigation";
import type { Loaded } from "@/lib/overview/use-load";
import type { Assignment } from "@/lib/services/teacher-assignment.service";

const MAX_ROWS = 5;

export const waitingOf = ({ ungradedCount }: Assignment) => ungradedCount ?? 0;

/** `waiting`: bài tập còn bài chưa chấm, nhiều nhất trước. */
export default function WaitingPapersCard({
  assignments,
  waiting,
  subjectOf,
}: {
  assignments: Loaded<unknown>;
  waiting: Assignment[];
  subjectOf: (classId: string | undefined) => string | undefined;
}) {
  const grading = pathOf("teacher", "grading");
  return (
    <OverviewCard
      title="Bài chờ chấm"
      footer={
        <FooterLink href={grading}>
          {waiting.length > MAX_ROWS ? `Xem cả ${waiting.length} bài tập` : "Xem mọi bài tập"}
        </FooterLink>
      }
    >
      {assignments.failed ? (
        <LoadFailed onRetry={assignments.retry}>Chưa tải được bài chờ chấm.</LoadFailed>
      ) : !assignments.data ? (
        <OverviewLoading>Đang tải bài tập...</OverviewLoading>
      ) : waiting.length === 0 ? (
        <OverviewNote>Không còn bài nào chờ chấm.</OverviewNote>
      ) : (
        <ul>
          {waiting.slice(0, MAX_ROWS).map((assignment) => {
            const { _id, title, classId, submissionCount: total } = assignment;
            // API cũ không trả số bài đã nộp: chỉ ghi số bài còn lại, không vẽ thanh
            const graded = total ? Math.max(0, total - waitingOf(assignment)) : null;
            return (
              <OverviewRow
                key={_id}
                href={`${grading}?bai=${_id}`}
                lead={<SubjectTile subject={subjectOf(classId?._id) || classId?.name || ""} />}
                title={title}
                detail={[
                  classId?.name,
                  graded === null
                    ? `còn ${waitingOf(assignment)} bài chưa chấm`
                    : `đã chấm ${graded} trên ${total} bài`,
                ]
                  .filter(Boolean)
                  .join(", ")}
                below={graded !== null && total ? <ProgressBar percent={(graded / total) * 100} /> : null}
              />
            );
          })}
        </ul>
      )}
    </OverviewCard>
  );
}
