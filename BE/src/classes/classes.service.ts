import {
  Injectable,
  NotFoundException,
  BadRequestException,
  Logger,
} from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model, Types } from 'mongoose';
import { Cron, CronExpression } from '@nestjs/schedule';
import { ClassEntity, ClassDocument } from './schemas/class.schema';
import { exactEnrollment } from './enrollment-dates';
import { CreateClassDto } from './dto/create-class.dto';
import { UpdateClassDto } from './dto/update-class.dto';
import { UserRole } from '../common/enums/role.enum';
import { User, UserDocument } from '../users/schemas/user.schema';
import { Session, SessionDocument } from '../sessions/schemas/session.schema';
import {
  AccessPolicyService,
  Actor,
  NOT_FOUND_MESSAGE,
  idVariants,
  isObjectIdString,
} from '../common/authz';

/** Admin/GV: đủ thông tin để quản lý lớp. */
const FULL_POPULATE = [
  { path: 'teacherId', select: 'name email' },
  { path: 'branchId', select: 'name' },
  { path: 'studentIds', select: 'name email role branchId' },
];
/** HS/PH: chỉ tên, không lộ email bạn cùng lớp hay GV (G2-8, G2-15). */
const LIMITED_POPULATE = [
  { path: 'teacherId', select: 'name' },
  { path: 'branchId', select: 'name' },
  { path: 'studentIds', select: 'name' },
];

type ScheduleConflictDetail = {
  classId: string;
  className: string;
  subject?: string;
  dayOfWeek: number;
  startTime: string;
  endTime: string;
};

type ScheduleConflictResult = {
  hasConflict: boolean;
  conflictingClasses: string[];
  conflicts: ScheduleConflictDetail[];
};

@Injectable()
export class ClassesService {
  private readonly logger = new Logger(ClassesService.name);

  constructor(
    @InjectModel(ClassEntity.name)
    private readonly classModel: Model<ClassDocument>,
    @InjectModel(Session.name)
    private readonly sessionModel: Model<SessionDocument>,
    @InjectModel(User.name)
    private readonly userModel: Model<UserDocument>,
    private readonly authz: AccessPolicyService,
  ) {}

  private populateFor(actor: Actor) {
    return actor.role === UserRole.Admin || actor.role === UserRole.Teacher
      ? FULL_POPULATE
      : LIMITED_POPULATE;
  }

  /** Chỉ ghi danh tài khoản học sinh (G2-14). */
  private async assertAllStudents(studentIds: string[]): Promise<void> {
    const unique = [...new Set(studentIds)];
    if (unique.length === 0) return;
    const count = await this.userModel
      .countDocuments({
        _id: { $in: unique.map((id) => new Types.ObjectId(id)) },
        role: UserRole.Student,
      })
      .exec();
    if (count !== unique.length) {
      throw new BadRequestException('Chỉ ghi danh được tài khoản học sinh');
    }
  }

  /**
   * Gỡ học sinh khỏi lớp, khớp cả id lưu dạng chuỗi (dữ liệu cũ, G2-V2).
   * Dùng thẳng collection vì Mongoose ép kiểu điều kiện $pull về ObjectId.
   */
  private async pullStudent(classId: string, studentId: string): Promise<void> {
    // Bỏ cả dòng ngày vào lớp: vào lại sau thì nhận ngày mới.
    await this.classModel.collection.updateOne(
      { _id: new Types.ObjectId(classId) },
      {
        $pull: {
          studentIds: { $in: idVariants(studentId) },
          enrollments: { studentId: { $in: idVariants(studentId) } },
        },
      } as Record<string, unknown>,
    );
  }

  /** HS đã có trong lớp (khớp cả id lưu dạng chuỗi). */
  private memberIds(classDoc: { studentIds?: unknown[] }): Set<string> {
    return new Set((classDoc.studentIds ?? []).map((id) => String(id)));
  }

  /**
   * Ghi ngày vào lớp (nguồn exact) cho HS VỪA được thêm (nơi gọi chỉ truyền HS chưa có
   * trong lớp). Dòng cũ còn sót của HS đó (bị gỡ bằng đường khác) được thay bằng dòng mới.
   */
  private async recordEnrollments(
    classId: string,
    studentIds: string[],
    at: Date = new Date(),
  ): Promise<void> {
    const unique = [...new Set(studentIds)];
    if (unique.length === 0) return;
    const _id = new Types.ObjectId(classId);
    await this.classModel.collection.bulkWrite(
      unique.flatMap((sid) => [
        {
          updateOne: {
            filter: { _id },
            update: {
              $pull: { enrollments: { studentId: { $in: idVariants(sid) } } },
            },
          },
        },
        {
          updateOne: {
            filter: { _id },
            update: { $push: { enrollments: exactEnrollment(sid, at) } },
          },
        },
      ]) as never,
      { ordered: true },
    );
  }

  // ---------- Đọc theo quyền người gọi (SEC-04) ----------

  /** Admin: tất cả; GV: lớp mình dạy; HS: lớp mình học; PH: rỗng (dùng ?studentId=). */
  async findAllForActor(actor: Actor): Promise<ClassEntity[]> {
    let ids: ReadonlySet<string>;
    switch (actor.role) {
      case UserRole.Admin:
        return this.classModel.find().populate(FULL_POPULATE).exec();
      case UserRole.Teacher:
        ids = await this.authz.getTaughtClassIds(actor);
        break;
      case UserRole.Student:
        ids = await this.authz.getEnrolledClassIds(actor.id);
        break;
      default:
        return [];
    }
    if (ids.size === 0) return [];
    return this.classModel
      .find({ _id: { $in: [...ids].map((id) => new Types.ObjectId(id)) } })
      .populate(this.populateFor(actor))
      .exec();
  }

  /** Lớp của một học sinh: người xem phải xem được HS đó; GV chỉ thấy lớp mình dạy. */
  async findByStudentForActor(
    actor: Actor,
    studentId: string,
  ): Promise<ClassEntity[]> {
    if (!isObjectIdString(studentId)) {
      throw new NotFoundException(NOT_FOUND_MESSAGE);
    }
    await this.authz.assertCanViewStudent(actor, studentId);
    let ids = [...(await this.authz.getEnrolledClassIds(studentId))];
    if (actor.role === UserRole.Teacher) {
      const taught = await this.authz.getTaughtClassIds(actor);
      ids = ids.filter((id) => taught.has(id));
    }
    if (ids.length === 0) return [];
    return this.classModel
      .find({ _id: { $in: ids.map((id) => new Types.ObjectId(id)) } })
      .populate(this.populateFor(actor))
      .exec();
  }

  /** Chi tiết lớp: chỉ thành viên lớp (admin, GV của lớp, HS trong lớp, PH có con trong lớp). */
  async findOneForActor(actor: Actor, id: string): Promise<ClassEntity> {
    if (!isObjectIdString(id)) throw new NotFoundException(NOT_FOUND_MESSAGE);
    await this.authz.assertClassMember(actor, id);
    const doc = await this.classModel
      .findById(id)
      .populate(this.populateFor(actor))
      .exec();
    if (!doc) throw new NotFoundException(NOT_FOUND_MESSAGE);
    return doc;
  }

  /**
   * Tự động chuyển trạng thái các khoá học đã kết thúc sang "completed".
   * Chạy mỗi ngày lúc 2:00 sáng.
   */
  @Cron(CronExpression.EVERY_DAY_AT_2AM)
  async handleExpiredClasses(): Promise<void> {
    if (process.env.DISABLE_CRON === 'true') return;
    const twoDaysAgo = new Date();
    twoDaysAgo.setDate(twoDaysAgo.getDate() - 2);
    twoDaysAgo.setHours(23, 59, 59, 999);

    const expiredClasses = await this.classModel
      .find({
        endDate: { $exists: true, $lte: twoDaysAgo },
        status: 'active',
      })
      .exec();

    if (expiredClasses.length === 0) return;

    this.logger.log(
      `Tìm thấy ${expiredClasses.length} khoá học hết hạn quá 2 ngày, đang chuyển sang trạng thái "đã kết thúc"...`,
    );

    for (const cls of expiredClasses) {
      try {
        const classId = (cls as any)._id.toString();
        await this.classModel
          .findByIdAndUpdate(classId, { status: 'completed' })
          .exec();
        this.logger.log(
          `Đã chuyển trạng thái khoá học: ${cls.name} (${classId}) → completed`,
        );
      } catch (error) {
        this.logger.error(
          `Lỗi khi cập nhật khoá học ${cls.name}: ${error.message}`,
        );
      }
    }

    this.logger.log(
      `Hoàn tất cập nhật ${expiredClasses.length} khoá học hết hạn.`,
    );
  }

  async create(dto: CreateClassDto): Promise<ClassEntity> {
    await this.assertAllStudents(dto.studentIds ?? []);
    // Convert string IDs to ObjectId
    const data: any = { ...dto };
    if (dto.teacherId) {
      data.teacherId = new Types.ObjectId(dto.teacherId);
    }
    if (dto.branchId) {
      data.branchId = new Types.ObjectId(dto.branchId);
    }
    if (dto.studentIds && dto.studentIds.length > 0) {
      data.studentIds = dto.studentIds.map((id) => new Types.ObjectId(id));
    }
    // Ngày vào lớp do server ghi, không nhận từ client.
    const now = new Date();
    data.enrollments = [...new Set(dto.studentIds ?? [])].map((id) =>
      exactEnrollment(id, now),
    );

    const doc = new this.classModel(data);
    await doc.save();
    await doc.populate([
      { path: 'teacherId', select: 'name email' },
      { path: 'branchId', select: 'name' },
      { path: 'studentIds', select: 'name email role branchId' },
    ]);
    return doc;
  }

  /** Dùng nội bộ (approvals, imports...), không kiểm quyền. Route dùng findOneForActor. */
  async findOne(id: string): Promise<ClassEntity> {
    if (!isObjectIdString(id)) throw new NotFoundException('Class not found');
    const doc = await this.classModel
      .findById(id)
      .populate('teacherId', 'name email')
      .populate('branchId', 'name')
      .populate('studentIds', 'name email role branchId')
      .exec();
    if (!doc) throw new NotFoundException('Class not found');
    return doc;
  }

  async update(id: string, dto: UpdateClassDto): Promise<ClassEntity> {
    if (!isObjectIdString(id)) throw new NotFoundException('Class not found');
    await this.assertAllStudents(dto.studentIds ?? []);
    // Convert string IDs to ObjectId
    const data: any = { ...dto };
    if (dto.teacherId) {
      data.teacherId = new Types.ObjectId(dto.teacherId);
    }
    if (dto.branchId) {
      data.branchId = new Types.ObjectId(dto.branchId);
    }
    if (dto.studentIds && dto.studentIds.length > 0) {
      data.studentIds = dto.studentIds.map((sid) => new Types.ObjectId(sid));
    }
    delete data.enrollments;
    if (dto.studentIds !== undefined) {
      // Thay cả danh sách: HS mới nhận ngày hôm nay, HS giữ nguyên giữ ngày cũ (dữ liệu cũ
      // chưa có dòng thì để trống, vẫn suy như trước), HS bị bỏ ra thì xoá dòng.
      const current = await this.classModel
        .findById(id)
        .select('studentIds +enrollments')
        .lean()
        .exec();
      if (!current) throw new NotFoundException('Class not found');
      const before = this.memberIds(current);
      const rowOf = new Map(
        (current.enrollments ?? []).map((r) => [String(r.studentId), r]),
      );
      const now = new Date();
      const enrollments: ClassEntity['enrollments'] = [];
      for (const sid of new Set(dto.studentIds)) {
        if (!before.has(sid)) enrollments.push(exactEnrollment(sid, now));
        else if (rowOf.has(sid)) enrollments.push(rowOf.get(sid)!);
      }
      data.enrollments = enrollments;
    }

    const updated = await this.classModel
      .findByIdAndUpdate(id, data, { new: true })
      .populate('teacherId', 'name email')
      .populate('branchId', 'name')
      .populate('studentIds', 'name email role branchId')
      .exec();
    if (!updated) throw new NotFoundException('Class not found');
    return updated;
  }

  async remove(id: string): Promise<void> {
    const res = await this.classModel.findByIdAndDelete(id).exec();
    if (!res) throw new NotFoundException('Class not found');

    // Xóa tất cả sessions liên quan đến lớp này
    await this.sessionModel
      .deleteMany({ classId: new Types.ObjectId(id) })
      .exec();
  }

  // Kiểm tra xung đột lịch học của học sinh
  async checkStudentScheduleConflict(
    studentId: string,
    classId: string,
    excludeClassId?: string,
  ): Promise<ScheduleConflictResult> {
    // Lấy lớp đang muốn thêm học sinh vào
    const targetClass = await this.classModel.findById(classId).exec();
    if (
      !targetClass ||
      !targetClass.schedule ||
      targetClass.schedule.length === 0
    ) {
      return { hasConflict: false, conflictingClasses: [], conflicts: [] };
    }

    // Lấy tất cả các lớp mà học sinh này đang học
    const studentClasses = await this.classModel
      .find({ studentIds: { $in: [new Types.ObjectId(studentId)] } })
      .exec();

    const conflictingClasses: string[] = [];
    const conflicts: ScheduleConflictDetail[] = [];

    const excludedId = excludeClassId?.toString();
    const targetClassId = targetClass._id.toString();

    // Kiểm tra xung đột lịch
    for (const existingClass of studentClasses) {
      const existingClassId = existingClass._id.toString();
      if (existingClassId === targetClassId) continue;
      if (excludedId && existingClassId === excludedId) continue;
      if (!existingClass.schedule) continue;

      for (const targetSchedule of targetClass.schedule) {
        for (const existingSchedule of existingClass.schedule) {
          // Check if same day
          if (targetSchedule.dayOfWeek === existingSchedule.dayOfWeek) {
            // Parse times
            const targetStart = this.parseTime(targetSchedule.startTime);
            const targetEnd = this.parseTime(targetSchedule.endTime);
            const existingStart = this.parseTime(existingSchedule.startTime);
            const existingEnd = this.parseTime(existingSchedule.endTime);

            // Check overlap
            if (targetStart < existingEnd && targetEnd > existingStart) {
              conflictingClasses.push(existingClass.name);
              conflicts.push({
                classId: existingClassId,
                className: existingClass.name,
                subject: existingClass.subject,
                dayOfWeek: existingSchedule.dayOfWeek,
                startTime: existingSchedule.startTime,
                endTime: existingSchedule.endTime,
              });
            }
          }
        }
      }
    }

    const uniqueClassNames = [...new Set(conflictingClasses)];
    const uniqueConflicts = Array.from(
      new Map(
        conflicts.map((item) => [
          `${item.classId}-${item.dayOfWeek}-${item.startTime}-${item.endTime}`,
          item,
        ]),
      ).values(),
    );

    return {
      hasConflict: uniqueConflicts.length > 0,
      conflictingClasses: uniqueClassNames,
      conflicts: uniqueConflicts,
    };
  }

  private parseTime(timeStr: string): number {
    const [hours, minutes] = timeStr.split(':').map(Number);
    return hours * 60 + minutes;
  }

  // Thêm học sinh vào lớp
  async addStudentToClass(
    classId: string,
    studentId: string,
  ): Promise<ClassEntity> {
    if (!isObjectIdString(classId)) throw new NotFoundException('Class not found');
    const classDoc = await this.classModel.findById(classId).exec();
    if (!classDoc) throw new NotFoundException('Class not found');
    await this.assertAllStudents([studentId]);

    const studentObjectId = new Types.ObjectId(studentId);

    // Kiểm tra học sinh đã trong lớp chưa
    const isAlreadyInClass = classDoc.studentIds?.some(
      (id) => id.toString() === studentId,
    );

    if (isAlreadyInClass) {
      throw new BadRequestException('Học sinh đã có trong lớp này');
    }

    // Kiểm tra xung đột lịch học
    const conflictCheck = await this.checkStudentScheduleConflict(
      studentId,
      classId,
    );
    if (conflictCheck.hasConflict) {
      const dayNames = [
        'Chủ nhật',
        'Thứ 2',
        'Thứ 3',
        'Thứ 4',
        'Thứ 5',
        'Thứ 6',
        'Thứ 7',
      ];
      const conflictDetails = conflictCheck.conflicts
        .map((item) => {
          const dayLabel = dayNames[item.dayOfWeek] || `Thứ ${item.dayOfWeek}`;
          const subjectPart = item.subject ? ` - ${item.subject}` : '';
          return `${item.className}${subjectPart} (${dayLabel} ${item.startTime}-${item.endTime})`;
        })
        .join('; ');

      throw new BadRequestException(
        `Học sinh bị trùng lịch, vui lòng kiểm tra lại: ${conflictDetails}`,
      );
    }

    await this.classModel
      .findByIdAndUpdate(
        classId,
        { $addToSet: { studentIds: studentObjectId } },
        { new: true },
      )
      .exec();
    await this.recordEnrollments(classId, [studentId]);

    return this.findOne(classId);
  }

  // Xóa học sinh khỏi lớp
  async removeStudentFromClass(
    classId: string,
    studentId: string,
  ): Promise<ClassEntity> {
    if (!isObjectIdString(classId)) throw new NotFoundException('Class not found');
    const classDoc = await this.classModel.findById(classId).exec();
    if (!classDoc) throw new NotFoundException('Class not found');

    await this.pullStudent(classId, studentId);

    return this.findOne(classId);
  }

  // Thêm nhiều học sinh vào lớp
  async addStudentsToClass(
    classId: string,
    studentIds: string[],
  ): Promise<ClassEntity> {
    if (!isObjectIdString(classId)) throw new NotFoundException('Class not found');
    const classDoc = await this.classModel.findById(classId).exec();
    if (!classDoc) throw new NotFoundException('Class not found');
    await this.assertAllStudents(studentIds);

    const studentObjectIds = studentIds.map((id) => new Types.ObjectId(id));

    await this.classModel
      .findByIdAndUpdate(
        classId,
        { $addToSet: { studentIds: { $each: studentObjectIds } } },
        { new: true },
      )
      .exec();
    // Chỉ HS thật sự mới vào; HS đã trong lớp (kể cả dữ liệu cũ chưa có dòng) giữ nguyên.
    const before = this.memberIds(classDoc);
    await this.recordEnrollments(
      classId,
      studentIds.filter((sid) => !before.has(sid)),
    );

    return this.findOne(classId);
  }

  async getStudentScheduleConflicts(
    classId: string,
    studentId: string,
    excludeClassId?: string,
  ) {
    return this.checkStudentScheduleConflict(
      studentId,
      classId,
      excludeClassId,
    );
  }

  async transferStudentBetweenClasses(
    fromClassId: string,
    toClassId: string,
    studentId: string,
  ): Promise<ClassEntity> {
    const fromClass = await this.classModel.findById(fromClassId).exec();
    if (!fromClass) throw new NotFoundException('Lớp hiện tại không tồn tại');

    const toClass = await this.classModel.findById(toClassId).exec();
    if (!toClass) throw new NotFoundException('Lớp chuyển đến không tồn tại');

    const inFromClass = fromClass.studentIds?.some(
      (id) => id.toString() === studentId,
    );
    if (!inFromClass) {
      throw new BadRequestException('Học sinh không thuộc lớp hiện tại');
    }

    const conflictCheck = await this.checkStudentScheduleConflict(
      studentId,
      toClassId,
      fromClassId,
    );
    if (conflictCheck.hasConflict) {
      const dayNames = [
        'Chủ nhật',
        'Thứ 2',
        'Thứ 3',
        'Thứ 4',
        'Thứ 5',
        'Thứ 6',
        'Thứ 7',
      ];
      const conflictDetails = conflictCheck.conflicts
        .map((item) => {
          const dayLabel = dayNames[item.dayOfWeek] || `Thứ ${item.dayOfWeek}`;
          const subjectPart = item.subject ? ` - ${item.subject}` : '';
          return `${item.className}${subjectPart} (${dayLabel} ${item.startTime}-${item.endTime})`;
        })
        .join('; ');

      throw new BadRequestException(
        `Học sinh bị trùng lịch, vui lòng kiểm tra lại: ${conflictDetails}`,
      );
    }

    await this.pullStudent(fromClassId, studentId);

    await this.classModel
      .findByIdAndUpdate(
        toClassId,
        { $addToSet: { studentIds: new Types.ObjectId(studentId) } },
        { new: true },
      )
      .exec();
    if (!this.memberIds(toClass).has(studentId)) {
      await this.recordEnrollments(toClassId, [studentId]);
    }

    return this.findOne(toClassId);
  }
}
