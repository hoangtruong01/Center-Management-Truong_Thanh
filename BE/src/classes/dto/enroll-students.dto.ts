import { ArrayMaxSize, ArrayNotEmpty, IsArray, IsMongoId } from 'class-validator';

/** POST /classes/:id/students */
export class AddStudentDto {
  @IsMongoId({ message: 'Học sinh không hợp lệ' })
  studentId: string;
}

/** POST /classes/:id/students/bulk */
export class AddStudentsDto {
  @IsArray()
  @ArrayNotEmpty()
  @ArrayMaxSize(500)
  @IsMongoId({ each: true, message: 'Học sinh không hợp lệ' })
  studentIds: string[];
}
