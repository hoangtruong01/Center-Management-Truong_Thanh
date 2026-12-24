import { IsMongoId, IsOptional } from 'class-validator';

export class MyAssignmentsQueryDto {
  /**
   * Học sinh: bỏ trống (hoặc chính mình). Phụ huynh: mã của con; bỏ trống nếu chỉ có 1 con.
   * Admin: bắt buộc.
   */
  @IsOptional()
  @IsMongoId({ message: 'Mã học sinh không hợp lệ' })
  studentId?: string;
}
