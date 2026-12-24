import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model, Types } from 'mongoose';
import { Assessment, AssessmentDocument } from './schemas/assessment.schema';
import { CreateAssessmentDto } from './dto/create-assessment.dto';
import { UpdateAssessmentDto } from './dto/update-assessment.dto';
import { UserRole } from '../common/enums/role.enum';
import {
  AccessPolicyService,
  Actor,
  NOT_FOUND_MESSAGE,
  isObjectIdString,
  toIdString,
} from '../common/authz';

/** Mã lỗi cố định để app không dựa vào câu chữ. */
export const ASSESSMENT_ERROR = {
  /** Điểm lớn hơn điểm tối đa. 400 */
  SCORE_EXCEEDS_MAX: 'SCORE_EXCEEDS_MAX',
} as const;

const MAX_LIST_LIMIT = 100;

@Injectable()
export class AssessmentsService {
  constructor(
    @InjectModel(Assessment.name)
    private readonly model: Model<AssessmentDocument>,
    private readonly authz: AccessPolicyService,
  ) {}

  private notFound(): never {
    throw new NotFoundException(NOT_FOUND_MESSAGE);
  }

  private assertScore(score?: number, maxScore?: number) {
    if (score !== undefined && maxScore !== undefined && score > maxScore) {
      throw new BadRequestException({
        statusCode: 400,
        code: ASSESSMENT_ERROR.SCORE_EXCEEDS_MAX,
        message: `Điểm (${score}) không được lớn hơn điểm tối đa (${maxScore})`,
        maxScore,
      });
    }
  }

  /** G1-8: admin hoặc GV của lớp; học sinh phải thuộc lớp. Sai => 404. */
  async create(actor: Actor, dto: CreateAssessmentDto) {
    await this.authz.assertCanTeachClass(actor, dto.classId);
    await this.authz.assertStudentsInClass([dto.studentId], dto.classId, actor);
    this.assertScore(dto.score, dto.maxScore);

    const doc = new this.model({
      ...dto,
      classId: new Types.ObjectId(dto.classId),
      studentId: new Types.ObjectId(dto.studentId),
      teacherId: new Types.ObjectId(actor.id),
    });
    return doc.save();
  }

  /**
   * G1-2: GET /assessments.
   * - classId: phải thuộc lớp. Admin/GV của lớp thấy cả lớp; HS chỉ của mình; PH chỉ của con.
   * - studentId: phải xem được HS. GV chỉ thấy đánh giá ở lớp mình dạy.
   * - Không tham số: HS lấy của mình, PH lấy của các con; admin/GV trả [] như cũ.
   */
  async listForActor(
    actor: Actor,
    query: { classId?: string; studentId?: string; limit?: string },
  ) {
    const filter: Record<string, unknown> = {};
    const { classId, studentId } = query;

    if (classId !== undefined) {
      if (!isObjectIdString(classId)) this.notFound();
      await this.authz.assertClassMember(actor, classId);
      filter.classId = new Types.ObjectId(classId);
    }

    if (studentId !== undefined) {
      if (!isObjectIdString(studentId)) this.notFound();
      await this.authz.assertCanViewStudent(actor, studentId);
      filter.studentId = new Types.ObjectId(studentId);
      if (actor.role === UserRole.Teacher && classId === undefined) {
        const taught = [...(await this.authz.getTaughtClassIds(actor))];
        filter.classId = { $in: taught.map((id) => new Types.ObjectId(id)) };
      }
    } else if (
      actor.role === UserRole.Student ||
      actor.role === UserRole.Parent
    ) {
      // HS/PH không chỉ định HS: chỉ đánh giá của mình / của các con.
      const own =
        actor.role === UserRole.Student
          ? [actor.id]
          : [...(await this.authz.getChildIds(actor))];
      filter.studentId = { $in: own.map((id) => new Types.ObjectId(id)) };
    } else if (classId === undefined) {
      return [];
    }

    let q = this.model.find(filter).sort({ createdAt: -1, _id: -1 });
    const limit = Math.floor(Number(query.limit));
    if (Number.isFinite(limit) && limit > 0) {
      q = q.limit(Math.min(limit, MAX_LIST_LIMIT));
    }
    return q.exec();
  }

  /**
   * G1-5: admin, GV tạo bản ghi, hoặc GV đang dạy lớp của bản ghi. Sai => 404.
   * Không đổi được học sinh hay lớp của bản ghi (DTO đã bỏ 2 field này).
   */
  async update(actor: Actor, id: string, dto: UpdateAssessmentDto) {
    if (!isObjectIdString(id)) this.notFound();
    const current = await this.model
      .findById(id, { classId: 1, teacherId: 1, score: 1, maxScore: 1 })
      .lean<{
        classId?: unknown;
        teacherId?: unknown;
        score?: number;
        maxScore?: number;
      }>()
      .exec();
    if (!current) this.notFound();

    if (!this.authz.isAdmin(actor) && toIdString(current.teacherId) !== actor.id) {
      const classId = toIdString(current.classId);
      if (!classId || !(await this.authz.canTeachClass(actor, classId))) {
        this.notFound();
      }
    }
    this.assertScore(
      dto.score ?? current.score,
      dto.maxScore ?? current.maxScore,
    );

    const updated = await this.model
      .findByIdAndUpdate(id, dto, { new: true })
      .exec();
    if (!updated) this.notFound();
    return updated;
  }
}
