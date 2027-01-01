import { decimalText, fixedOrDash } from "@/lib/format/numbers";
import { isOwnRow, leaderboardRowKey, type LeaderboardResponse } from "@/lib/stores/leaderboard-store";

export type Board = "score" | "attendance";

interface Row {
  rank: number;
  name: string;
  /** First letter of the name, for the round picture. */
  initial: string;
}

/** Row for students, parents and teachers. */
export interface OwnRow extends Row {
  key: string;
  own: boolean;
  value: string;
  /** Under the podium: "4 bài KT", "9/10 buổi"; missing for students and parents. */
  short?: string;
  /** In the list: "4 bài kiểm tra", "9/10 buổi". */
  detail?: string;
}

export interface AdminRow extends Row {
  className: string;
  metric: string;
  detail: string;
}

const row = (item: { rank: number; studentName: string }): Row => ({
  rank: item.rank,
  name: item.studentName,
  initial: item.studentName?.charAt(0) || "?",
});

export function ownRows(data: LeaderboardResponse | null, board: Board, userId?: string): OwnRow[] {
  const base = (item: { rank: number; studentName: string; studentId?: string; isMe?: boolean }, i: number) => ({
    ...row(item),
    key: leaderboardRowKey(item, i),
    own: isOwnRow(item, userId),
  });
  if (board === "score") {
    return (data?.score || []).map((item, i) => ({
      ...base(item, i),
      value: fixedOrDash(item.averageScore, 1),
      ...(typeof item.totalGrades === "number" && {
        short: `${item.totalGrades} bài KT`,
        detail: `${item.totalGrades} bài kiểm tra`,
      }),
    }));
  }
  return (data?.attendance || []).map((item, i) => {
    const counted = typeof item.presentCount === "number" && typeof item.totalSessions === "number";
    const sessions = `${item.presentCount}/${item.totalSessions} buổi`;
    return {
      ...base(item, i),
      value: `${fixedOrDash(item.attendanceRate, 1)}%`,
      ...(counted && { short: sessions, detail: sessions }),
    };
  });
}

export function adminRows(data: LeaderboardResponse | null, board: Board): AdminRow[] {
  if (board === "score") {
    return (data?.score || []).map((item) => ({
      ...row(item),
      className: item.className || `${item.totalGrades} bài kiểm tra`,
      metric: decimalText(item.averageScore, 1),
      detail: "Top Điểm",
    }));
  }
  return (data?.attendance || []).map((item) => ({
    ...row(item),
    className: `${item.presentCount}/${item.totalSessions} buổi`,
    metric: `${decimalText(item.attendanceRate)}%`,
    detail: `Theo học ${item.daysEnrolled} ngày`,
  }));
}
