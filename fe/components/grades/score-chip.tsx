import { gradeLevel } from "@/lib/grades/progress";
import { cn } from "@/lib/utils";

const TONE = {
  green: "bg-green-100 text-green-600",
  blue: "bg-blue-50 text-blue-700",
  amber: "bg-amber-100 text-amber-700",
  red: "bg-red-100 text-red-600",
};

/** Nhãn xếp loại: Tốt, Khá, Trung bình, Yếu. */
export function LevelTag({ score }: { score: number }) {
  const { label, tone } = gradeLevel(score);
  return <span className={cn("shrink-0 rounded-md px-2 py-0.5 text-xs font-bold", TONE[tone])}>{label}</span>;
}

/** Màu ô điểm theo xếp loại. */
export const scoreTone = (score: number) => TONE[gradeLevel(score).tone];
