/** Huy hiệu động viên của học sinh: tính từ chuỗi điểm danh và điểm trung bình. */
import { BicepsFlexed, Crown, Footprints, Star, Target, Trophy, type LucideIcon } from "lucide-react";
import { averageText, type GradeSummary } from "@/lib/grades/grade-summary";

/** GET /attendance/streak */
export interface AttendanceStreak {
  currentStreak: number;
  bestStreak: number;
  totalPresent: number;
  totalSessions: number;
}

export interface Badge {
  title: string;
  desc: string;
  icon: LucideIcon;
  earned: boolean;
  howTo: string;
  progress: string;
  /** 0 đến 100. */
  percent: number;
}

const percentOf = (value: number, goal: number) => Math.min((value / goal) * 100, 100);

export function studentBadges(streak: AttendanceStreak, grades: GradeSummary | null): Badge[] {
  const { bestStreak, totalPresent, totalSessions } = streak;
  const average = grades?.average10 ?? null;
  const rate = totalSessions > 0 ? (totalPresent / totalSessions) * 100 : null;
  const count = `${totalPresent}/${totalSessions} buổi`;

  const streakBadge = (title: string, goal: number, icon: LucideIcon, howTo: string): Badge => ({
    title,
    desc: `Điểm danh ${goal} buổi liên tục`,
    icon,
    earned: bestStreak >= goal,
    howTo,
    progress: `${Math.min(bestStreak, goal)}/${goal} buổi`,
    percent: percentOf(bestStreak, goal),
  });

  return [
    streakBadge(
      "Chăm chỉ",
      5,
      Footprints,
      "Đi học liên tục 5 buổi không vắng. Mỗi buổi được giáo viên điểm danh có mặt hoặc đi muộn đều được tính.",
    ),
    streakBadge(
      "Kiên trì",
      10,
      BicepsFlexed,
      "Đi học liên tục 10 buổi không vắng. Giữ chuỗi điểm danh bằng cách tham gia đầy đủ các buổi học.",
    ),
    streakBadge(
      "Siêu sao",
      20,
      Star,
      "Đi học liên tục 20 buổi không vắng. Đây là huy hiệu cao nhất về chuỗi điểm danh!",
    ),
    {
      title: "Điểm cao",
      desc: "Điểm TB ≥ 8",
      icon: Target,
      earned: average !== null && average >= 8,
      howTo:
        "Đạt điểm trung bình từ 8 trở lên trên tất cả các bài kiểm tra và bài tập được chấm điểm.",
      progress: `Điểm TB hiện tại: ${averageText(grades)}`,
      percent: average === null ? 0 : percentOf(average, 8),
    },
    {
      title: "Chuyên cần",
      desc: "Tỷ lệ có mặt ≥ 90%",
      icon: Trophy,
      earned: rate !== null && rate >= 90,
      howTo:
        "Duy trì tỷ lệ có mặt từ 90% trở lên trong tổng số buổi học. Cố gắng không vắng quá nhiều buổi.",
      progress: rate === null ? "Chưa có dữ liệu" : `${Math.round(rate)}% (${count})`,
      percent: rate === null ? 0 : percentOf(rate, 90),
    },
    {
      title: "Hoàn hảo",
      desc: "100% điểm danh",
      icon: Crown,
      earned: totalSessions > 0 && totalPresent === totalSessions,
      howTo:
        "Tham gia 100% tất cả các buổi học, không vắng buổi nào. Đây là huy hiệu danh giá nhất!",
      progress: rate === null ? "Chưa có dữ liệu" : count,
      percent: rate ?? 0,
    },
  ];
}

/** Câu động viên theo chuỗi hiện tại. */
export function streakAdvice({ currentStreak, bestStreak }: AttendanceStreak): string {
  if (currentStreak <= 0) return "Hãy đi học đều đặn để xây dựng chuỗi điểm danh!";
  if (currentStreak >= bestStreak) return "Tuyệt vời! Bạn đang ở kỷ lục mới!";
  return `Giữ vững thêm ${bestStreak - currentStreak} buổi để phá kỷ lục!`;
}
