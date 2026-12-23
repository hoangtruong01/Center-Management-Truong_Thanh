import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model, Types } from 'mongoose';
import { Assignment, AssignmentDocument, AssignmentType } from './schemas/assignment.schema';
import { ClassEntity, ClassDocument } from '../classes/schemas/class.schema';
import {
  Submission,
  SubmissionDocument,
  SubmissionStatus,
  submissionFiles,
} from '../submissions/schemas/submission.schema';
import { Grade, GradeDocument } from '../grades/schemas/grade.schema';
import {
  SubmissionFile,
  SubmissionFileDocument,
} from '../submissions/schemas/submission-file.schema';
import {
  SubmissionFileInfo,
  describeFiles,
  loadUploadedFileInfos,
} from '../submissions/submission-file-info';
import { UserRole } from '../common/enums/role.enum';
import {
  AccessPolicyService,
  Actor,
  NOT_FOUND_MESSAGE,
  idVariantsOf,
  toIdString,
} from '../common/authz';
import { vnDateKey } from '../utils/vn-time';

/** Mã lỗi cố định của GET /assignments/my: app dựa vào mã, không dựa vào câu chữ. */
export const ASSIGNMENT_ERROR = {
  NO_LINKED_CHILD: 'NO_LINKED_CHILD',
  CHILD_REQUIRED: 'CHILD_REQUIRED',
  STUDENT_REQUIRED: 'STUDENT_REQUIRED',
} as const;

export type StudentAssignmentState =
  | 'open'
  | 'due_today'
  | 'overdue'
  | 'submitted'
  | 'late'
  | 'graded';

export interface StudentAssignmentItem {
  assignment: {
    _id: string;
    title: string;
    description?: string;
    type: AssignmentType;
    dueDate: Date;
    maxScore: number;
    attachments: string[];
    classId: string;
    className: string;
    subjectName?: string;
    teacherName?: string;
  };
  state: StudentAssignmentState;
  submission: {
    _id: string;
    submittedAt: Date;
    status: SubmissionStatus;
    content?: string;
    fileUrls: string[];
    files: SubmissionFileInfo[];
  } | null;
  grade: {
    score: number;
    maxScore: number;
    feedback?: string;
    gradedAt: Date;
  } | null;
}

export interface StudentAssignmentsView {
  studentId: string;
  classes: { _id: string; name: string }[];
  counts: Record<StudentAssignmentState, number> & { total: number };
  items: StudentAssignmentItem[];
}

interface AssignmentRow {
  _id: Types.ObjectId;
  title: string;
  description?: string;
  type: AssignmentType;
  dueDate: Date;
  maxScore: number;
  attachments?: string[];
  classId: unknown;
  subjectId?: { name?: string } | null;
  createdBy?: { name?: string } | null;
}

/**
 * Danh sách bài tập của một học sinh kèm trạng thái nộp, điểm và nhận xét (GET /assignments/my).
 * Gồm bài tập của các lớp học sinh đang học, và bài tập học sinh đã nộp ở lớp cũ.
 * Quyền: học sinh xem của mình, phụ huynh xem của con, admin xem bất kỳ.
 */
@Injectable()
export class StudentAssignmentsService {
  constructor(
    @InjectModel(Assignment.name)
    private readonly assignmentModel: Model<AssignmentDocument>,
    @InjectModel(ClassEntity.name)
    private readonly classModel: Model<ClassDocument>,
    @InjectModel(Submission.name)
    private readonly submissionModel: Model<SubmissionDocument>,
    @InjectModel(Grade.name)
    private readonly gradeModel: Model<GradeDocument>,
    @InjectModel(SubmissionFile.name)
    private readonly fileModel: Model<SubmissionFileDocument>,
    private readonly authz: AccessPolicyService,
  ) {}

  /** Học sinh được xem: tự suy ra nếu không truyền, kiểm quyền nếu có truyền. */
  private async resolveStudentId(actor: Actor, requested?: string): Promise<string> {
    switch (actor.role) {
      case UserRole.Student:
        if (requested && requested !== actor.id) {
          throw new NotFoundException(NOT_FOUND_MESSAGE);
        }
        return actor.id;
      case UserRole.Parent: {
        if (requested) {
          await this.authz.assertCanViewStudent(actor, requested);
          return requested;
        }
        const children = [...(await this.authz.getChildIds(actor))];
        if (children.length === 1) return children[0];
        if (children.length === 0) {
          throw new NotFoundException({
            statusCode: 404,
            code: ASSIGNMENT_ERROR.NO_LINKED_CHILD,
            message: 'Tài khoản chưa được liên kết với học sinh nào',
          });
        }
        throw new BadRequestException({
          statusCode: 400,
          code: ASSIGNMENT_ERROR.CHILD_REQUIRED,
          message: 'Phụ huynh có nhiều con: cần chọn con (studentId)',
        });
      }
      case UserRole.Admin:
        if (!requested) {
          throw new BadRequestException({
            statusCode: 400,
            code: ASSIGNMENT_ERROR.STUDENT_REQUIRED,
            message: 'Thiếu mã học sinh (studentId)',
          });
        }
        return requested;
      default:
        throw new NotFoundException(NOT_FOUND_MESSAGE);
    }
  }

  async listForStudent(
    actor: Actor,
    requestedStudentId?: string,
    now = new Date(),
  ): Promise<StudentAssignmentsView> {
    const studentId = await this.resolveStudentId(actor, requestedStudentId);
    const studentOid = new Types.ObjectId(studentId);

    const [enrolledIds, submissions] = await Promise.all([
      this.authz.getEnrolledClassIds(studentId),
      this.submissionModel
        .find({ studentId: studentOid })
        .sort({ submittedAt: -1 })
        .lean<(Submission & { _id: Types.ObjectId })[]>()
        .exec(),
    ]);

    const submittedAssignmentIds = submissions.map((s) => s.assignmentId);
    const assignments = await this.assignmentModel
      .find({
        $or: [
          { classId: { $in: idVariantsOf(enrolledIds) } },
          { _id: { $in: submittedAssignmentIds } },
        ],
      })
      .populate('subjectId', 'name')
      .populate('createdBy', 'name')
      .sort({ dueDate: -1 })
      .lean<AssignmentRow[]>()
      .exec();

    const assignmentIds = assignments.map((a) => a._id);
    const classIds = new Set<string>(enrolledIds);
    for (const a of assignments) {
      const id = toIdString(a.classId);
      if (id) classIds.add(id);
    }

    const [classRows, grades, uploaded] = await Promise.all([
      this.classModel
        .find({ _id: { $in: idVariantsOf(classIds) } }, { name: 1 })
        .lean<{ _id: Types.ObjectId; name?: string }[]>()
        .exec(),
      this.gradeModel
        .find({ studentId: studentOid, assignmentId: { $in: assignmentIds } })
        .sort({ gradedAt: -1 })
        .lean<(Grade & { _id: Types.ObjectId })[]>()
        .exec(),
      loadUploadedFileInfos(
        this.fileModel,
        submissions.flatMap((s) => submissionFiles(s)),
      ),
    ]);

    const classNames = new Map(classRows.map((c) => [c._id.toString(), c.name || 'Lớp học']));
    // Mỗi bài tập lấy bài nộp mới nhất và điểm mới nhất
    const submissionByAssignment = new Map<string, (typeof submissions)[number]>();
    for (const s of submissions) {
      const key = toIdString(s.assignmentId);
      if (key && !submissionByAssignment.has(key)) submissionByAssignment.set(key, s);
    }
    const gradeByAssignment = new Map<string, (typeof grades)[number]>();
    for (const g of grades) {
      const key = toIdString(g.assignmentId);
      if (key && !gradeByAssignment.has(key)) gradeByAssignment.set(key, g);
    }

    const todayKey = vnDateKey(now);
    const counts: StudentAssignmentsView['counts'] = {
      total: 0,
      open: 0,
      due_today: 0,
      overdue: 0,
      submitted: 0,
      late: 0,
      graded: 0,
    };

    const items: StudentAssignmentItem[] = assignments.map((a) => {
      const id = a._id.toString();
      const classId = toIdString(a.classId) ?? '';
      const sub = submissionByAssignment.get(id);
      const grade = gradeByAssignment.get(id);
      const state = stateOf(a.dueDate, sub, grade, now, todayKey);
      counts.total += 1;
      counts[state] += 1;
      return {
        assignment: {
          _id: id,
          title: a.title,
          description: a.description || undefined,
          type: a.type,
          dueDate: a.dueDate,
          maxScore: a.maxScore,
          attachments: a.attachments ?? [],
          classId,
          className: classNames.get(classId) ?? 'Lớp học',
          subjectName: a.subjectId?.name || undefined,
          teacherName: a.createdBy?.name || undefined,
        },
        state,
        submission: sub
          ? {
              _id: sub._id.toString(),
              submittedAt: sub.submittedAt,
              status: sub.status,
              content: sub.content || undefined,
              fileUrls: submissionFiles(sub),
              files: describeFiles(submissionFiles(sub), uploaded),
            }
          : null,
        grade: grade
          ? {
              score: grade.score,
              maxScore: grade.maxScore,
              feedback: grade.feedback || undefined,
              gradedAt: grade.gradedAt,
            }
          : sub?.graded && typeof sub.grade === 'number'
            ? // Bài nộp cũ đã chấm nhưng mất bản ghi điểm
              {
                score: sub.grade,
                maxScore: sub.maxScore ?? a.maxScore,
                gradedAt: sub.submittedAt,
              }
            : null,
      };
    });

    return {
      studentId,
      classes: [...enrolledIds].map((id) => ({
        _id: id,
        name: classNames.get(id) ?? 'Lớp học',
      })),
      counts,
      items,
    };
  }
}

function stateOf(
  dueDate: Date,
  sub: { status: SubmissionStatus; graded?: boolean } | undefined,
  grade: unknown,
  now: Date,
  todayKey: string,
): StudentAssignmentState {
  if (grade || sub?.graded) return 'graded';
  if (sub) return sub.status === SubmissionStatus.Late ? 'late' : 'submitted';
  if (now.getTime() > new Date(dueDate).getTime()) return 'overdue';
  if (vnDateKey(dueDate) === todayKey) return 'due_today';
  return 'open';
}
