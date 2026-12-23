// API service for teacher assignments and grading

import { apiRequest } from '@/lib/api';
import type { SubmissionFileInfo } from '@/lib/services/submission-files';

export interface Assignment {
  _id: string;
  title: string;
  description?: string;
  classId: {
    _id: string;
    name: string;
  };
  subjectId?: {
    _id: string;
    name: string;
  };
  type: 'assignment' | 'test';
  dueDate: string;
  maxScore: number;
  createdBy: {
    _id: string;
    name: string;
  };
  createdAt: string;
}

export interface Submission {
  _id: string;
  studentId: {
    _id: string;
    name: string;
    email: string;
  };
  assignmentId: string;
  /** File đầu tiên (client cũ). Dùng fileUrls. */
  fileUrl?: string;
  /** Link http(s) hoặc "/submissions/files/<id>" (riêng tư, mở bằng openSubmissionFile). */
  fileUrls?: string[];
  /** Tên thật, loại, dung lượng của từng file (cùng thứ tự fileUrls). */
  files?: SubmissionFileInfo[];
  content?: string;
  submittedAt: string;
  status: 'submitted' | 'late';
  graded: boolean;
  grade?: number;
  maxScore?: number | null;
  /** Điểm + nhận xét giáo viên; null khi chưa chấm. */
  score?: number | null;
  feedback?: string | null;
  gradedAt?: string | null;
}

export interface CreateAssignmentDto {
  title: string;
  description?: string;
  classId: string;
  subjectId?: string;
  type: 'assignment' | 'test';
  dueDate: string;
  maxScore: number;
}

export interface GradeSubmissionDto {
  submissionId: string;
  score: number;
  feedback?: string;
}

class TeacherAssignmentService {
  // Đi qua api dùng chung: có token, tự refresh khi hết hạn, xử lý đổi mật khẩu bắt buộc.
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  private request(endpoint: string, options: RequestInit = {}): Promise<any> {
    return apiRequest(endpoint, options);
  }

  // Get assignments created by current teacher
  async getMyAssignments(classId?: string): Promise<Assignment[]> {
    const params = new URLSearchParams();
    if (classId) params.append('classId', classId);
    
    const endpoint = `/assignments${params.toString() ? `?${params}` : ''}`;
    return this.request(endpoint);
  }

  // Create new assignment
  async createAssignment(data: CreateAssignmentDto): Promise<Assignment> {
    return this.request('/assignments', {
      method: 'POST',
      body: JSON.stringify(data),
    });
  }

  // Get submissions for an assignment
  async getSubmissions(assignmentId: string): Promise<Submission[]> {
    return this.request(`/submissions/assignment/${assignmentId}`);
  }

  // Grade a submission
  async gradeSubmission(data: GradeSubmissionDto): Promise<any> {
    return this.request('/grades/assignment', {
      method: 'POST',
      body: JSON.stringify(data),
    });
  }

  // Get teacher's classes (for filter)
  async getMyClasses(): Promise<any[]> {
    return this.request('/classes');
  }
}

export const teacherAssignmentService = new TeacherAssignmentService();
