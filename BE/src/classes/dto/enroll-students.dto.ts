import { ArrayMaxSize, ArrayNotEmpty, IsArray, IsMongoId } from 'class-validator';

/** POST /classes/:id/students */
export class AddStudentDto {
  @IsMongoId()
  studentId: string;
}

/** POST /classes/:id/students/bulk */
export class AddStudentsDto {
  @IsArray()
  @ArrayNotEmpty()
  @ArrayMaxSize(500)
  @IsMongoId({ each: true })
  studentIds: string[];
}
