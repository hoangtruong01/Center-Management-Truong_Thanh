import { Injectable, Module } from '@nestjs/common';
import { InjectModel, MongooseModule } from '@nestjs/mongoose';
import { FilterQuery, Model, Types } from 'mongoose';
import {
  ClassDocument,
  ClassEntity,
  ClassSchema,
} from '../classes/schemas/class.schema';
import { sameId } from '../common/authz';
import {
  Session,
  SessionDocument,
  SessionSchema,
} from '../sessions/schemas/session.schema';
import { addDaysToDateKey, vnDateKey, vnDateTime } from '../utils/vn-time';
import {
  Lesson,
  LessonClass,
  findLeaveLesson,
  lessonsOf,
  loadLessonSessions,
} from './leave-lessons';
import {
  LeaveRequest,
  LeaveRequestDocument,
  LeaveRequestSchema,
  LeaveStatus,
} from './schemas/leave-request.schema';

export type LeaveRow = LeaveRequest & { _id: Types.ObjectId };

export interface SessionRef {
  _id: Types.ObjectId | string;
  classId?: Types.ObjectId | string | null;
  startTime?: Date;
}

export const leaveKey = (sessionId: unknown, studentId: unknown) =>
  `${String(sessionId)}_${String(studentId)}`;

const isActive = (leave: LeaveRow) =>
  leave.status === LeaveStatus.Pending || leave.status === LeaveStatus.Approved;

/** Tra đơn xin nghỉ theo buổi, dùng cho điểm danh. Chỉ đọc. */
@Injectable()
export class LeaveLookupService {
  constructor(
    @InjectModel(LeaveRequest.name)
    private readonly model: Model<LeaveRequestDocument>,
    @InjectModel(ClassEntity.name)
    private readonly classModel: Model<ClassDocument>,
    @InjectModel(Session.name)
    private readonly sessionModel: Model<SessionDocument>,
  ) {}

  /**
   * Đơn của từng (buổi, học sinh), khoá là leaveKey. Một buổi có nhiều đơn thì lấy đơn còn hiệu
   * lực, không có thì đơn mới nhất.
   */
  async forSessions(
    sessions: SessionRef[],
    opts: { statuses: LeaveStatus[]; studentIds?: string[] },
  ): Promise<Map<string, LeaveRow>> {
    const result = new Map<string, LeaveRow>();
    const refs = sessions.filter((s) => s.classId && s.startTime);
    if (refs.length === 0) return result;
    const days = refs.map((s) => vnDateKey(s.startTime!)).sort();
    const pairs = await this.matches({
      classId: {
        $in: [...new Set(refs.map((s) => String(s.classId)))].map(
          (id) => new Types.ObjectId(id),
        ),
      },
      status: { $in: opts.statuses },
      ...(opts.studentIds
        ? {
            studentId: {
              $in: opts.studentIds.map((id) => new Types.ObjectId(id)),
            },
          }
        : {}),
      lessons: { $elemMatch: { startTime: range(days[0], days.at(-1)!) } },
    });
    const wanted = new Set(refs.map((s) => String(s._id)));
    for (const { leave, lesson } of pairs) {
      const id = String(lesson.session?._id);
      if (!wanted.has(id)) continue;
      const key = leaveKey(id, leave.studentId);
      const current = result.get(key);
      if (!current || (isActive(leave) && !isActive(current))) {
        result.set(key, leave);
      }
    }
    return result;
  }

  /** Đơn chờ và đã duyệt của một lớp trong một ngày (giờ VN), kể cả buổi chưa có bản ghi. */
  async onDay(
    classId: string,
    dateKey: string,
  ): Promise<Array<{ leave: LeaveRow; lesson: Lesson }>> {
    const pairs = await this.matches({
      classId: new Types.ObjectId(classId),
      status: { $in: [LeaveStatus.Pending, LeaveStatus.Approved] },
      lessons: { $elemMatch: { startTime: range(dateKey, dateKey) } },
    });
    return pairs.filter(
      ({ lesson }) => vnDateKey(lesson.startTime) === dateKey,
    );
  }

  /** Các bản ghi buổi (còn học) mà đơn này áp dụng. */
  async sessionsOf(leave: LeaveRow): Promise<
    Array<{
      _id: Types.ObjectId;
      classId: Types.ObjectId;
      startTime: Date;
      endTime: Date;
      /** Giáo viên tạo buổi, admin chưa duyệt: hệ thống không tự ghi vắng. */
      unapproved: boolean;
    }>
  > {
    return (await this.matches({ _id: leave._id })).flatMap(({ lesson }) =>
      lesson.session
        ? [
            {
              _id: lesson.session._id,
              classId: leave.classId,
              startTime: lesson.startTime,
              endTime: lesson.endTime,
              unapproved: lesson.unapproved,
            },
          ]
        : [],
    );
  }

  /** Đơn duyệt từ `since` tới nay. */
  approvedSince(since: Date): Promise<LeaveRow[]> {
    return this.model
      .find({ status: LeaveStatus.Approved, reviewedAt: { $gte: since } })
      .lean<LeaveRow[]>()
      .exec();
  }

  /** Từng (đơn, buổi đang học) khớp nhau, đơn mới nhất trước. Buổi đã nghỉ thì bỏ. */
  private async matches(
    filter: FilterQuery<LeaveRequestDocument>,
  ): Promise<Array<{ leave: LeaveRow; lesson: Lesson }>> {
    const leaves = await this.model
      .find(filter)
      .sort({ createdAt: -1, _id: -1 })
      .lean<LeaveRow[]>()
      .exec();
    if (leaves.length === 0) return [];
    const classIds = [...new Set(leaves.map((l) => String(l.classId)))].map(
      (id) => new Types.ObjectId(id),
    );
    const days = leaves
      .flatMap((l) => l.lessons.map((x) => vnDateKey(x.startTime)))
      .sort();
    const [classes, sessions] = await Promise.all([
      this.classModel
        .find({ _id: { $in: classIds } })
        .select('schedule startDate endDate status')
        .lean<LessonClass[]>()
        .exec(),
      loadLessonSessions(this.sessionModel, classIds, days[0], days.at(-1)!),
    ]);
    const byDay = new Map<string, Lesson[]>();
    const lessonsOn = (cls: LessonClass, day: string) => {
      const key = `${String(cls._id)}|${day}`;
      const lessons = byDay.get(key) ?? lessonsOf(cls, sessions, day, day);
      byDay.set(key, lessons);
      return lessons;
    };
    return leaves.flatMap((leave) => {
      const cls = classes.find((c) => sameId(c._id, leave.classId));
      if (!cls) return [];
      return leave.lessons.flatMap((item) => {
        const lesson = findLeaveLesson(
          item,
          lessonsOn(cls, vnDateKey(item.startTime)),
        );
        return lesson && !lesson.off ? [{ leave, lesson }] : [];
      });
    });
  }
}

const range = (from: string, to: string) => ({
  $gte: vnDateTime(from),
  $lt: vnDateTime(addDaysToDateKey(to, 1)),
});

/** Module riêng để điểm danh dùng được mà không phụ thuộc vòng với LeaveRequestsModule. */
@Module({
  imports: [
    MongooseModule.forFeature([
      { name: LeaveRequest.name, schema: LeaveRequestSchema },
      { name: ClassEntity.name, schema: ClassSchema },
      { name: Session.name, schema: SessionSchema },
    ]),
  ],
  providers: [LeaveLookupService],
  exports: [LeaveLookupService],
})
export class LeaveLookupModule {}
