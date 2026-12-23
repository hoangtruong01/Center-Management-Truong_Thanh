// API service for student grading

import { apiRequest } from "@/lib/api";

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

  // Get student rank in class
  async getStudentRankInClass(
    studentId: string,
    classId: string,
  ): Promise<StudentRankInfo> {
    return this.request(`/grades/student/${studentId}/class/${classId}/rank`);
  }
}

export interface ClassRankingItem {
  studentId: string;
  studentName: string;
  studentCode?: string;
  avatar?: string;
  averageScore: number;
  totalGrades: number;
  rank: number;
}

export interface StudentRankInfo {
  rank: number | null;
  totalStudents: number;
  averageScore: number;
  totalGrades: number;
}

export const studentGradingService = new StudentGradingService();
