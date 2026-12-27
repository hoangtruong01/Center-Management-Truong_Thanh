// API service for teacher assignments and grading

import { apiErrorCode, apiRequest } from '@/lib/api';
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
  /** Chỉ có ở GET /assignments/:id cho GV/admin. */
  submissionCount?: number;
  gradedCount?: number;
  /** Số bài đã nộp mà chưa chấm, ở danh sách GET /assignments. Bản API cũ không có. */
  ungradedCount?: number;
}

/** Mã lỗi khi giao/sửa/xoá bài (BE: src/assignments/assignment-errors.ts). */
export const ASSIGNMENT_ERROR_TEXT: Record<string, string> = {
  ASSIGNMENT_DUE_IN_PAST: 'Hạn nộp phải sau thời điểm hiện tại',
  ASSIGNMENT_HAS_SUBMISSIONS: 'Bài đã có học sinh nộp nên không xoá hoặc chuyển lớp được',
  ASSIGNMENT_HAS_GRADES: 'Bài đã có điểm nên không đổi được điểm tối đa',
};

/**
 * Câu báo lỗi tiếng Việt cho thao tác giao/sửa/xoá bài.
 * Ưu tiên câu của BE (đã là tiếng Việt và cụ thể theo thao tác); không có thì tra theo mã.
 */
export function assignmentErrorMessage(error: unknown, fallback: string): string {
  const code = apiErrorCode(error);
  const message = error instanceof Error ? error.message : '';
  if (code && ASSIGNMENT_ERROR_TEXT[code]) {
    return /[À-ỹ]/.test(message) ? message : ASSIGNMENT_ERROR_TEXT[code];
  }
  return message && !message.startsWith('Request failed') ? message : fallback;
}

export interface Submission {
  _id: string;
  /** null khi tài khoản học sinh đã bị xoá. */
  studentId: {
    _id: string;
    name: string;
    email: string;
  } | null;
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

  // Chi tiết bài (GV/admin nhận thêm submissionCount, gradedCount)
  async getAssignment(id: string): Promise<Assignment> {
    return this.request(`/assignments/${id}`);
  }

  // Sửa bài. Lỗi có mã: ASSIGNMENT_DUE_IN_PAST (400), ASSIGNMENT_HAS_SUBMISSIONS,
  // ASSIGNMENT_HAS_GRADES (409). Dùng assignmentErrorMessage để hiện câu báo.
  async updateAssignment(id: string, data: Partial<CreateAssignmentDto>): Promise<Assignment> {
    return this.request(`/assignments/${id}`, {
      method: 'PATCH',
      body: JSON.stringify(data),
    });
  }

  // Xoá bài. Đã có bài nộp thì 409 ASSIGNMENT_HAS_SUBMISSIONS.
  async deleteAssignment(id: string): Promise<{ message: string; id: string }> {
    return this.request(`/assignments/${id}`, { method: 'DELETE' });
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
