import { Injectable } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model } from 'mongoose';
import { Counter, CounterDocument } from '../common/counters/counter.schema';
import { retryOnDuplicateKey } from '../common/mongo/duplicate-key';
import { User, UserDocument } from './schemas/user.schema';

export type UserCodeField = 'studentCode' | 'teacherCode' | 'parentCode';

const PREFIX: Record<UserCodeField, string> = {
  studentCode: 'HS',
  teacherCode: 'GV',
  parentCode: 'PH',
};

/**
 * Cấp số cho mã HS/GV/PH bằng bộ đếm nguyên tử (DAT-06). Mã có ít nhất 4 chữ số:
 * HS0001 ... HS9999, HS10000. Số bị bỏ qua khi tạo tài khoản lỗi thì không dùng lại.
 */
@Injectable()
export class UserCodesService {
  constructor(
    @InjectModel(Counter.name)
    private readonly counterModel: Model<CounterDocument>,
    @InjectModel(User.name) private readonly userModel: Model<UserDocument>,
  ) {}

  /** Mã tiếp theo. Lần đầu dùng thì bắt đầu từ mã lớn nhất đang có. */
  async next(field: UserCodeField): Promise<string> {
    let seq = await this.increment(field);
    if (seq === null) {
      await this.syncWithExisting(field);
      seq = await this.increment(field);
    }
    return `${PREFIX[field]}${String(seq).padStart(4, '0')}`;
  }

  /**
   * Đưa bộ đếm lên ít nhất bằng mã lớn nhất đang có, không bao giờ lùi. Dùng khi khởi tạo và khi
   * mã vừa cấp đã có người dùng (dữ liệu nhập thẳng vào database).
   */
  async syncWithExisting(field: UserCodeField): Promise<void> {
    const max = await this.maxExisting(field);
    await retryOnDuplicateKey(() =>
      this.counterModel
        .updateOne({ _id: field }, { $max: { seq: max } }, { upsert: true })
        .exec(),
    );
  }

  private async increment(field: UserCodeField): Promise<number | null> {
    const doc = await this.counterModel
      .findOneAndUpdate({ _id: field }, { $inc: { seq: 1 } }, { new: true })
      .lean<{ seq: number } | null>()
      .exec();
    return doc?.seq ?? null;
  }

  /** So theo số, không theo chuỗi ("HS9999" < "HS10000"). Mã PH có thể có đuôi: PH0001-2. */
  private async maxExisting(field: UserCodeField): Promise<number> {
    const prefix = PREFIX[field];
    const [row] = await this.userModel
      .aggregate<{ max: number }>([
        { $match: { [field]: { $regex: `^${prefix}\\d{1,12}(-\\d+)?$` } } },
        {
          $group: {
            _id: null,
            max: {
              $max: {
                $toLong: {
                  $arrayElemAt: [
                    {
                      $split: [
                        { $substrCP: [`$${field}`, prefix.length, 30] },
                        '-',
                      ],
                    },
                    0,
                  ],
                },
              },
            },
          },
        },
      ])
      .exec();
    return Number(row?.max ?? 0);
  }
}
