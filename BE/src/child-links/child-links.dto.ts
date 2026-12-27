import { ArrayMaxSize, IsArray, IsMongoId } from 'class-validator';

export class SetChildrenDto {
  /** Toàn bộ con do admin gán; [] = bỏ hết. Giới hạn nghiệp vụ (10) do service kiểm, để trả mã lỗi. */
  @IsArray()
  @ArrayMaxSize(100)
  @IsMongoId({ each: true })
  childIds: string[];
}
