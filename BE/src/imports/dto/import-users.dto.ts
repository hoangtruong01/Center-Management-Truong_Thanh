import { Transform } from 'class-transformer';
import { IsIn, IsMongoId, IsOptional } from 'class-validator';
import { UserRole } from '../../common/enums/role.enum';

/** SEC-03 3.7: chỉ import được các vai trò này; admin phải tạo tay từng tài khoản. */
export const IMPORTABLE_ROLES = [
  UserRole.Student,
  UserRole.Teacher,
  UserRole.Parent,
] as const;
export type ImportableRole = (typeof IMPORTABLE_ROLES)[number];

const emptyToUndefined = ({ value }: { value: unknown }) =>
  value === '' || value === null ? undefined : value;

export class ImportUsersDto {
  @IsIn(IMPORTABLE_ROLES, {
    message: 'Vai trò chỉ được là học sinh, giáo viên hoặc phụ huynh',
  })
  role: ImportableRole;

  @IsMongoId({ message: 'Cơ sở không hợp lệ' })
  branchId: string;

  // Form gửi classId rỗng khi không chọn lớp: coi như không gửi.
  @Transform(emptyToUndefined)
  @IsOptional()
  @IsMongoId({ message: 'Lớp học không hợp lệ' })
  classId?: string;
}

// Row data từ Excel/CSV cho Student
export interface StudentRowData {
  name: string;
  email: string;
  phone?: string;
  dateOfBirth?: string;
  parentEmail?: string;
}

// Row data từ Excel/CSV cho Teacher
export interface TeacherRowData {
  name: string;
  email: string;
  phone?: string;
  dateOfBirth?: string;
  subject?: string;
}

// Row data từ Excel/CSV cho Parent
export interface ParentRowData {
  name: string;
  email: string;
  phone?: string;
  childrenEmails?: string; // comma-separated
}

export type ImportRowData = StudentRowData | TeacherRowData | ParentRowData;

export interface ImportResult {
  success: boolean;
  row: number;
  email?: string;
  name?: string;
  error?: string;
  tempPassword?: string;
}

export interface ImportResponse {
  total: number;
  successful: number;
  failed: number;
  results: ImportResult[];
  classId?: string; // ID lớp học đã thêm học sinh vào
  /** Số học sinh đã vào lớp (chỉ khi import học sinh kèm lớp). */
  enrolled?: number;
  /** Tài khoản đã tạo nhưng chưa vào được lớp: lý do. */
  classError?: string;
}
