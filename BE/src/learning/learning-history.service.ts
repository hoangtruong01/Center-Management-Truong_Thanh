import { Injectable, NotFoundException } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model, Types } from 'mongoose';
import {
  Attendance,
  type AttendanceDocument,
} from '../attendance/schemas/attendance.schema';
import {
  ClassEntity,
  ENROLLMENT_SOURCE,
  type ClassDocument,
} from '../classes/schemas/class.schema';
import {
  EnrollmentHistory,
  type EnrollmentHistoryDocument,
  type LeaveReason,
} from '../classes/schemas/enrollment-history.schema';
import {
  AccessPolicyService,
  NOT_FOUND_MESSAGE,
  idVariants,
  isObjectIdString,
  sameId,
  type Actor,
} from '../common/authz';
import { UserRole } from '../common/enums/role.enum';
import { SessionStatus } from '../sessions/dto/create-session.dto';
import { gradeAverage } from '../grades/grade-average';
import {
  Grade,
  GradeCategory,
  type GradeDocument,
} from '../grades/schemas/grade.schema';
import {
  Session,
  type SessionDocument,
} from '../sessions/schemas/session.schema';
import {
  User,
  type LearningStatus,
  type UserDocument,
} from '../users/schemas/user.schema';
import { vnDateKey, vnDateTime } from '../utils/vn-time';

export interface LearningHistoryItem {
  type: 'joined' | 'left_class' | 'status';
  at: Date;
  classId?: string;
  className?: string;
  joinedAt?: Date | null;
  status?: LearningStatus;
  expectedReturnAt?: Date;
  /** Chỉ admin. */
  reason?: LeaveReason;
  note?: string;
}

export interface PastClass {
  enrollmentId: string;
  classId: string;
  className: string;
  subject: string | null;
  joinedAt: Date | null;
  leftAt: Date;
}

export interface PastClassDetail {
  className: string;
  subject: string | null;
  joinedAt: Date | null;
  leftAt: Date;
  attendance: { present: number; total: number };
  averageGrade: number | null;
  grades: Array<{
    title: string;
    date: Date;
    score: number;
    maxScore: number;
  }>;
}

type Stint = EnrollmentHistory & { _id: Types.ObjectId; createdAt?: Date };
type CurrentClass = Pick<ClassEntity, 'name' | 'enrollments'> & {
  _id: Types.ObjectId;
};

const CATEGORY_TITLES: Record<GradeCategory, string> = {
  [GradeCategory.Test15Minutes]: 'Kiểm tra 15 phút',
  [GradeCategory.Test30Minutes]: 'Kiểm tra 30 phút',
  [GradeCategory.MidTerm]: 'Giữa kỳ',
  [GradeCategory.FinalTerm]: 'Cuối kỳ',
  [GradeCategory.Other]: 'Bài kiểm tra',
};

/** Ngày vào suy từ ngày tạo lớp không phải ngày thật nên không đưa ra. */
const knownJoin = (at?: Date | null, source?: string): Date | null =>
  at && source !== ENROLLMENT_SOURCE.CreatedAt ? at : null;

/**
 * ACC-06: lịch sử học và các lớp đã rời. Chỉ đọc dữ liệu của đúng một em, không mở quyền vào lớp.
 */
@Injectable()
export class LearningHistoryService {
  constructor(
    @InjectModel(User.name) private readonly users: Model<UserDocument>,
    @InjectModel(ClassEntity.name)
    private readonly classes: Model<ClassDocument>,
    @InjectModel(EnrollmentHistory.name)
    private readonly history: Model<EnrollmentHistoryDocument>,
    @InjectModel(Session.name)
    private readonly sessions: Model<SessionDocument>,
    @InjectModel(Attendance.name)
    private readonly attendance: Model<AttendanceDocument>,
    @InjectModel(Grade.name) private readonly grades: Model<GradeDocument>,
    private readonly authz: AccessPolicyService,
  ) {}

  /** Admin, chính em, phụ huynh đã liên kết. Không đạt thì 404. */
  private async assertCanRead(actor: Actor, studentId: string) {
    if (!isObjectIdString(studentId)) this.notFound();
    await this.authz.assertCanViewStudent(actor, studentId);
    const student = await this.users
      .findOne({ _id: studentId, role: UserRole.Student })
      .select('+learningStatusHistory')
      .lean();
    if (!student) this.notFound();
    return student;
  }

  private notFound(): never {
    throw new NotFoundException(NOT_FOUND_MESSAGE);
  }

  private currentClasses(studentId: string): Promise<CurrentClass[]> {
    return this.classes.collection
      .find<CurrentClass>(
        { studentIds: { $in: idVariants(studentId) } },
        { projection: { name: 1, enrollments: 1 } },
      )
      .toArray();
  }

  /**
   * Các lần học đã kết thúc. Dòng chưa `done` là lần rời lớp đang chạy hoặc dừng giữa chừng: chỉ
   * tính khi em không còn ở lớp với đúng ngày vào đó.
   */
  private async pastStints(
    studentId: string,
    current: CurrentClass[],
  ): Promise<Stint[]> {
    const rows = await this.history
      .find({ studentId: new Types.ObjectId(studentId) })
      .lean<Stint[]>();
    const classOf = new Map(current.map((c) => [String(c._id), c]));
    return rows.filter((row) => {
      const cls = classOf.get(String(row.classId));
      if (row.done || !cls) return true;
      const joined = cls.enrollments?.find((e) =>
        sameId(e.studentId, studentId),
      );
      return +(joined?.enrolledAt ?? 0) !== +(row.joinedAt ?? 0);
    });
  }

  async learningHistory(
    actor: Actor,
    studentId: string,
  ): Promise<{ items: LearningHistoryItem[] }> {
    const student = await this.assertCanRead(actor, studentId);
    const current = await this.currentClasses(studentId);
    const past = await this.pastStints(studentId, current);
    const admin = this.authz.isAdmin(actor);

    /** `recorded`: lúc ghi dòng đó, để xếp các dòng cùng `at`. */
    const rows: Array<{
      item: LearningHistoryItem;
      recorded: number;
      id: string;
    }> = [];
    const joined = (
      cls: { classId: string; className: string },
      at: Date | null,
      id: string,
    ) => {
      if (at) {
        rows.push({ item: { type: 'joined', at, ...cls }, recorded: +at, id });
      }
    };
    for (const cls of current) {
      const row = cls.enrollments?.find((e) => sameId(e.studentId, studentId));
      const classId = String(cls._id);
      joined(
        { classId, className: cls.name },
        knownJoin(row?.enrolledAt, row?.enrolledAtSource),
        classId,
      );
    }
    for (const p of past) {
      const cls = { classId: String(p.classId), className: p.className };
      const joinedAt = knownJoin(p.joinedAt, p.joinedAtSource);
      joined(cls, joinedAt, String(p._id));
      rows.push({
        item: {
          type: 'left_class',
          at: p.leftAt,
          ...cls,
          joinedAt,
          ...(admin ? { reason: p.reason, note: p.note } : {}),
        },
        recorded: +(p.createdAt ?? p.leftAt),
        id: String(p._id),
      });
    }
    (student.learningStatusHistory ?? []).forEach((s, index) => {
      rows.push({
        item: {
          type: 'status',
          at: s.at,
          status: s.status,
          ...(s.expectedReturnAt
            ? { expectedReturnAt: s.expectedReturnAt }
            : {}),
          ...(admin ? { reason: s.reason, note: s.note } : {}),
        },
        recorded: +s.recordedAt,
        id: String(index).padStart(6, '0'),
      });
    });

    const order = { joined: 0, left_class: 1, status: 2 };
    rows.sort(
      (a, b) =>
        +b.item.at - +a.item.at ||
        b.recorded - a.recorded ||
        // Cùng một thao tác: vào hoặc rời lớp trước, đổi trạng thái sau.
        order[b.item.type] - order[a.item.type] ||
        b.id.localeCompare(a.id),
    );
    return { items: rows.map((r) => r.item) };
  }

  async pastClasses(actor: Actor, studentId: string): Promise<PastClass[]> {
    await this.assertCanRead(actor, studentId);
    const past = await this.pastStints(
      studentId,
      await this.currentClasses(studentId),
    );
    return past
      .sort(
        (a, b) =>
          +b.leftAt - +a.leftAt ||
          +(b.createdAt ?? 0) - +(a.createdAt ?? 0) ||
          String(b._id).localeCompare(String(a._id)),
      )
      .map((p) => ({
        enrollmentId: String(p._id),
        classId: String(p.classId),
        className: p.className,
        subject: p.subject ?? null,
        joinedAt: knownJoin(p.joinedAt, p.joinedAtSource),
        leftAt: p.leftAt,
      }));
  }

  /** Chuyên cần và điểm của em trong đúng khoảng ngày học. */
  async pastClass(
    actor: Actor,
    studentId: string,
    enrollmentId: string,
  ): Promise<PastClassDetail> {
    await this.assertCanRead(actor, studentId);
    const past = await this.pastStints(
      studentId,
      await this.currentClasses(studentId),
    );
    const stint = past.find((p) => sameId(p._id, enrollmentId));
    if (!stint) this.notFound();

    const joinedAt = knownJoin(stint.joinedAt, stint.joinedAtSource);
    const within = {
      // Buổi trong ngày vào lớp tính từ đầu ngày.
      ...(joinedAt ? { $gte: vnDateTime(vnDateKey(joinedAt)) } : {}),
      $lte: stint.leftAt,
    };
    const own = {
      studentId: new Types.ObjectId(studentId),
      classId: stint.classId,
    };
    const [sessionIds, grades] = await Promise.all([
      this.sessions.distinct('_id', {
        classId: stint.classId,
        startTime: within,
        status: { $ne: SessionStatus.Cancelled },
      }),
      this.grades
        .find({ ...own, gradedAt: within })
        .populate('assignmentId', 'title')
        .populate('gradingSheetId', 'title')
        .sort({ gradedAt: -1, _id: -1 })
        .lean(),
    ]);
    const marks = await this.attendance
      .find(
        { studentId: own.studentId, sessionId: { $in: sessionIds } },
        { status: 1 },
      )
      .lean();
    const titleOf = (ref: unknown) =>
      (ref as { title?: string } | null | undefined)?.title;

    return {
      className: stint.className,
      subject: stint.subject ?? null,
      joinedAt,
      leftAt: stint.leftAt,
      attendance: {
        // Đi muộn vẫn là có đi học, như tỉ lệ chuyên cần ở các màn khác.
        present: marks.filter(
          (m) => m.status === 'present' || m.status === 'late',
        ).length,
        total: marks.length,
      },
      averageGrade: gradeAverage(
        grades.reduce((sum, g) => sum + g.score, 0),
        grades.reduce((sum, g) => sum + g.maxScore, 0),
      ).average10,
      grades: grades.map((g) => ({
        title:
          titleOf(g.assignmentId) ??
          titleOf(g.gradingSheetId) ??
          CATEGORY_TITLES[g.category ?? GradeCategory.Other],
        date: g.gradedAt,
        score: g.score,
        maxScore: g.maxScore,
      })),
    };
  }
}
