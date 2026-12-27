import { ApiPropertyOptional } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import { IsOptional, IsString } from 'class-validator';

export const LEADERBOARD_DEFAULT_LIMIT = 10;
export const LEADERBOARD_MAX_LIMIT = 100;

/** Đưa limit về số nguyên trong [1, 100]; giá trị rác hoặc thiếu thì dùng mặc định 10. */
export function clampLeaderboardLimit(value: unknown): number {
  const n = Math.floor(Number(value));
  if (!Number.isFinite(n) || n < 1) return LEADERBOARD_DEFAULT_LIMIT;
  return Math.min(n, LEADERBOARD_MAX_LIMIT);
}

export class LeaderboardQueryDto {
  @ApiPropertyOptional({ description: 'Filter by branch ID' })
  @IsOptional()
  @IsString()
  branchId?: string;

  @ApiPropertyOptional({ description: 'Filter by class ID' })
  @IsOptional()
  @IsString()
  classId?: string;

  @ApiPropertyOptional({
    description: 'Limit number of results (1–100)',
    default: LEADERBOARD_DEFAULT_LIMIT,
    maximum: LEADERBOARD_MAX_LIMIT,
  })
  @IsOptional()
  // Kẹp thay vì báo lỗi 400 để client cũ gửi số lớn vẫn chạy, chỉ nhận tối đa 100.
  @Transform(({ value }) => clampLeaderboardLimit(value))
  limit?: number;
}

export interface ScoreLeaderboardItem {
  rank: number;
  studentId: string;
  studentName: string;
  studentCode?: string;
  avatarUrl?: string;
  averageScore: number;
  totalGrades: number;
  className?: string;
}

export interface AttendanceLeaderboardItem {
  rank: number;
  studentId: string;
  studentName: string;
  studentCode?: string;
  avatarUrl?: string;
  /** Tỉ lệ đi học = (có mặt + đi muộn) / tổng buổi, buổi có phép vẫn ở mẫu số. */
  attendanceRate: number;
  /** Số buổi đi học (có mặt + đi muộn), khớp với attendanceRate. */
  presentCount: number;
  totalSessions: number;
  daysEnrolled: number; // số ngày từ lúc tạo tài khoản đến hiện tại
}

export interface LeaderboardResponse {
  score: ScoreLeaderboardItem[];
  attendance: AttendanceLeaderboardItem[];
  summary: {
    /** HS có mặt trong ít nhất một bảng. */
    totalStudents: number;
    /** Số HS được xếp hạng ở từng bảng. */
    scoreStudents: number;
    attendanceStudents: number;
    averageScore: number;
    averageAttendanceRate: number;
  };
}

/** Số dòng tối đa HS/PH được xem (phương án B). */
export const PUBLIC_LEADERBOARD_LIMIT = 20;

/** Dòng bảng xếp hạng cho HS/PH: chỉ hạng, tên, điểm TB và cờ "của tôi/của con". */
export interface PublicScoreLeaderboardItem {
  rank: number;
  studentName: string;
  averageScore: number;
  isMe: boolean;
}

export interface PublicAttendanceLeaderboardItem {
  rank: number;
  studentName: string;
  attendanceRate: number;
  isMe: boolean;
}

export interface PublicLeaderboardResponse {
  score: PublicScoreLeaderboardItem[];
  attendance: PublicAttendanceLeaderboardItem[];
  summary: LeaderboardResponse['summary'];
}
