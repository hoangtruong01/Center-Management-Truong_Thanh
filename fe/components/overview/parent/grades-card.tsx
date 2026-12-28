import { Award } from "lucide-react";
import {
  FooterLink,
  LoadFailed,
  OverviewCard,
  OverviewLoading,
  OverviewNote,
  OverviewRow,
  Tag,
} from "@/components/overview/overview-ui";
import { IconTile } from "@/components/ui/icon";
import { decimal } from "@/lib/decimal";
import type { ChildGrades } from "@/lib/grades/use-child-grades";
import { pathOf } from "@/lib/navigation";
import type { TagTone } from "@/lib/overview/lessons";
import { vnClock } from "@/lib/overview/vn-clock";
import { GRADE_CATEGORY_LABELS } from "@/lib/services/teacher-grading.service";
import type { StudentGradeRecord } from "@/lib/services/student-grading.service";

const MAX_ROWS = 3;

type Score = Pick<StudentGradeRecord, "score" | "maxScore">;

/** "8,5"; bài không chấm theo thang 10 thì ghi cả thang: "18/20". */
const scoreText = ({ score, maxScore }: Score) =>
  maxScore > 0 && maxScore !== 10 ? `${decimal(score)}/${decimal(maxScore)}` : decimal(score);

function scoreTone({ score, maxScore }: Score): TagTone {
  const part = score / (maxScore || 10);
  return part >= 0.8 ? "green" : part >= 0.5 ? "gray" : "amber";
}

/** Tên bài; bài không đặt tên thì ghi loại: "Bài giữa kỳ". */
const titleOf = ({ gradingSheetId, assignmentId, category }: StudentGradeRecord): string =>
  gradingSheetId?.title ||
  assignmentId?.title ||
  (GRADE_CATEGORY_LABELS as Record<string, string>)[category] ||
  "Bài kiểm tra";

const newestFirst = (grades: readonly StudentGradeRecord[]) =>
  [...grades].sort((a, b) => new Date(b.gradedAt).getTime() - new Date(a.gradedAt).getTime());

/** Các điểm vừa chấm của con đang chọn. */
export default function ChildGradesCard({ name, grades }: { name: string; grades: ChildGrades }) {
  const rows = newestFirst(grades.grades).slice(0, MAX_ROWS);

  return (
    <OverviewCard
      title={`Điểm mới của ${name}`}
      footer={<FooterLink href={pathOf("parent", "progress")}>Xem tiến độ học tập</FooterLink>}
    >
      {grades.failed ? (
        <LoadFailed onRetry={grades.retry}>Chưa tải được điểm.</LoadFailed>
      ) : grades.isLoading ? (
        <OverviewLoading>Đang tải điểm...</OverviewLoading>
      ) : rows.length === 0 ? (
        <OverviewNote>Chưa có điểm nào.</OverviewNote>
      ) : (
        <ul>
          {rows.map((grade) => (
            <OverviewRow
              key={grade._id}
              lead={<IconTile icon={Award} tone="violet" />}
              title={titleOf(grade)}
              detail={`${grade.classId?.name ?? "Lớp học"}, ${vnClock(grade.gradedAt).toLocaleDateString("vi-VN")}`}
            >
              <Tag tone={scoreTone(grade)}>{scoreText(grade)}</Tag>
            </OverviewRow>
          ))}
        </ul>
      )}
    </OverviewCard>
  );
}
