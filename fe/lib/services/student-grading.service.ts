// API service for student grading

import { apiRequest } from "@/lib/api";
import type { GradeSummary } from "@/lib/grades/grade-summary";

export interface GradingSheetInfo {
  _id: string;
  title: string;
  category: string;
}

export interface StudentGradeRecord {
  _id: string;
  studentId: string;
  classId: {
    _id: string;
    name: string;
  };
  gradingSheetId?: GradingSheetInfo; // For new grading system
  assignmentId?: any; // For backward compatibility
  score: number;
  maxScore: number;
  type: string;
  category: string;
  gradedBy: {
    _id: string;
    name: string;
  };
  gradedAt: string;
  feedback?: string;
}

class StudentGradingService {
  // Đi qua api dùng chung: có token, tự refresh khi hết hạn, xử lý đổi mật khẩu bắt buộc.
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  private request(endpoint: string, options: RequestInit = {}): Promise<any> {
    return apiRequest(endpoint, options);
  }

  // Get my grades
  async getMyGrades(studentId: string): Promise<StudentGradeRecord[]> {
    return this.request(`/grades/student/${studentId}`);
  }

  // Get my stats
  async getMyStats(studentId: string): Promise<any> {
    return this.request(`/grades/student/${studentId}/stats`);
  }

  // Get class ranking
  async getClassRanking(classId: string): Promise<ClassRankingItem[]> {
    return this.request(`/grades/class/${classId}/ranking`);
  }

  /** Điểm trung bình chung, điểm trung bình và hạng từng lớp. */
  async getSummary(studentId: string): Promise<GradeSummary> {
    return this.request(`/grades/student/${studentId}/summary`);
  }
}

/**
 * Dòng xếp hạng trong lớp (GET /grades/class/:id/ranking). Học sinh/phụ huynh chỉ
 * nhận rank, studentName, averageScore, isMe; admin/giáo viên nhận thêm các trường còn lại.
 */
export interface ClassRankingItem {
  rank: number;
  studentName: string;
  averageScore: number;
  /** Chỉ HS/PH: dòng của chính mình (hoặc của con). */
  isMe?: boolean;
  studentId?: string;
  studentCode?: string;
  avatar?: string;
  totalGrades?: number;
}

export const studentGradingService = new StudentGradingService();
