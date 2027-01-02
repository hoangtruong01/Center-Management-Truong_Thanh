import ChoiceButtons from "@/components/admin/learning/choice-buttons";
import type { LearningStatus } from "@/lib/learning/api";
import { LEARNING_LOOK, LEARNING_STATUSES } from "@/lib/learning/text";
import { setUrlFilter } from "@/lib/paging/url-query";

export type LearningCounts = Partial<Record<LearningStatus, number>>;

interface LearningFilterProps {
  value: LearningStatus | "";
  counts: LearningCounts;
}

/** Lọc học sinh theo trạng thái học, kèm số em theo các bộ lọc khác đang chọn. */
export default function LearningFilter({ value, counts }: LearningFilterProps) {
  const of = (status: LearningStatus) => counts[status] ?? 0;
  const text = (label: string, count: number) => `${label} (${count.toLocaleString("vi-VN")})`;
  const total = LEARNING_STATUSES.reduce((sum, status) => sum + of(status), 0);
  return (
    <ChoiceButtons<LearningStatus | "">
      label="Lọc theo trạng thái học"
      options={[
        { value: "", label: text("Tất cả", total) },
        ...LEARNING_STATUSES.map((status) => ({
          value: status,
          label: text(LEARNING_LOOK[status].label, of(status)),
        })),
      ]}
      value={value}
      onChange={(status) => setUrlFilter({ learningStatus: status })}
    />
  );
}
