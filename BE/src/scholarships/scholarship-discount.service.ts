import { Injectable } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model, Types } from 'mongoose';
import {
  StudentScholarships,
  StudentScholarshipsDocument,
} from './schemas/student-scholarships.schema';
import {
  type LegacyScholarshipFields,
  type ScholarshipMode,
  appliesTo,
  discountOn,
} from './scholarship-rules';
import { ScholarshipSettingsService } from './scholarship-settings.service';
import { legacyItems } from './legacy-scholarship';

/** Học bổng áp dụng cho một khoản học phí. */
export interface ChargeDiscount {
  scholarshipId: Types.ObjectId;
  mode: ScholarshipMode;
  value: number;
  discountAmount: number;
  typeName?: string;
  legacyCode?: string;
}

/** FIN-13: học bổng của từng học sinh trong một kỳ, dùng khi tạo và tính lại khoản thu. */
@Injectable()
export class ScholarshipDiscountService {
  constructor(
    @InjectModel(StudentScholarships.name)
    private readonly model: Model<StudentScholarshipsDocument>,
    private readonly settings: ScholarshipSettingsService,
  ) {}

  /** Em chưa có bản ghi riêng thì vẫn giảm theo học bổng trên hồ sơ, ở mọi kỳ. */
  async forStudents(
    students: LegacyScholarshipFields[],
  ): Promise<
    (
      studentId: string,
      period: string,
      baseAmount: number,
    ) => ChargeDiscount | null
  > {
    const [settings, docs] = await Promise.all([
      this.settings.get(),
      this.model
        .find({ _id: { $in: students.map((s) => s._id) } })
        .select('-items.history')
        .lean<StudentScholarships[]>()
        .exec(),
    ]);
    const saved = new Map(docs.map((d) => [String(d._id), d.items]));
    const itemsOf = new Map(
      students.map((s) => [
        String(s._id),
        saved.get(String(s._id)) ?? legacyItems(s, settings),
      ]),
    );
    return (studentId, period, baseAmount) => {
      const item = itemsOf.get(studentId)?.find((i) => appliesTo(i, period));
      if (!item) return null;
      const type = settings.types.find(
        (t) => String(t._id) === String(item.typeId),
      );
      return {
        scholarshipId: item._id,
        mode: item.mode,
        value: item.value,
        discountAmount: discountOn(item, baseAmount),
        typeName: type?.name,
        legacyCode: type?.legacyCode ?? undefined,
      };
    };
  }
}
