/**
 * BE-15: chặn tái phát lỗi @Prop({ type: Types.ObjectId }) bị @nestjs/mongoose hiểu thành Mixed
 * (query bằng chuỗi không khớp bản ghi ObjectId và ngược lại).
 * Dùng @Prop({ type: MongooseSchema.Types.ObjectId }) (import { Schema as MongooseSchema } from 'mongoose').
 */
import { findMixedIdPaths } from '../utils/ref-paths';
import { MODEL_REGISTRY } from './model-registry';

/**
 * Ngoại lệ tạm thời, phải có lý do + người phụ trách. Xoá dòng khi đã sửa.
 * (Payments đã chuẩn hoá xong, không còn ngoại lệ.)
 */
const PENDING: Record<string, string> = {};

describe('model registry: field tham chiếu phải là ObjectId thật', () => {
  it.each(MODEL_REGISTRY.map((m) => [m.name, m.schema] as const))(
    '%s không có field ...Id/...Ids kiểu Mixed',
    (name, schema) => {
      const offenders = findMixedIdPaths(schema)
        .map((p) => `${name}.${p}`)
        .filter((p) => !PENDING[p]);
      expect(offenders).toEqual([]);
    },
  );
});
