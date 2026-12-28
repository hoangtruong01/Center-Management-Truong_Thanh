import {
  FooterLink,
  LoadFailed,
  OverviewCard,
  OverviewLoading,
  OverviewNote,
  OverviewRow,
  Tag,
} from "@/components/overview/overview-ui";
import { SubjectTile } from "@/components/ui/icon";
import { pathOf } from "@/lib/navigation";
import { dueLabel, dueText } from "@/lib/overview/due";
import { vnClock } from "@/lib/overview/vn-clock";
import type { StudentAssignmentItem } from "@/lib/services/student-assignment.service";

const MAX_ROWS = 3;

/** `items` là các bài chưa nộp, đã xếp thứ tự; null khi chưa tải xong. */
export default function HomeworkCard({
  items,
  failed,
  onRetry,
  now,
}: {
  items: StudentAssignmentItem[] | null;
  failed: boolean;
  onRetry: () => void;
  now: Date;
}) {
  const all = pathOf("student", "assignments");
  return (
    <OverviewCard
      title="Bài cần nộp"
      footer={
        <FooterLink href={all}>
          {items && items.length > MAX_ROWS ? `Xem cả ${items.length} bài cần nộp` : "Xem mọi bài tập"}
        </FooterLink>
      }
    >
      {failed ? (
        <LoadFailed onRetry={onRetry}>Chưa tải được bài tập.</LoadFailed>
      ) : !items ? (
        <OverviewLoading>Đang tải bài tập...</OverviewLoading>
      ) : items.length === 0 ? (
        <OverviewNote>Bạn đã nộp hết bài.</OverviewNote>
      ) : (
        <ul>
          {items.slice(0, MAX_ROWS).map(({ assignment }) => {
            const due = vnClock(assignment.dueDate);
            const { text, tone } = dueLabel(due, now);
            return (
              <OverviewRow
                key={assignment._id}
                href={`${all}?bai=${assignment._id}`}
                lead={<SubjectTile subject={assignment.subjectName || assignment.className} />}
                title={assignment.title}
                detail={`${assignment.className}, ${dueText(due, now)}`}
              >
                <Tag tone={tone}>{text}</Tag>
              </OverviewRow>
            );
          })}
        </ul>
      )}
    </OverviewCard>
  );
}
