import { Tag } from "@/components/overview/overview-ui";
import type { LearningState } from "@/lib/learning/api";
import { isLearning } from "@/lib/learning/family";
import { LEARNING_LOOK } from "@/lib/learning/text";

/** Nhãn "Bảo lưu", "Đã nghỉ", "Hoàn thành". Em đang học thì không có nhãn. */
export default function LearningTag(state: Pick<LearningState, "learningStatus">) {
  if (!state.learningStatus || isLearning(state)) return null;
  const { label, tone } = LEARNING_LOOK[state.learningStatus];
  return <Tag tone={tone}>{label}</Tag>;
}
