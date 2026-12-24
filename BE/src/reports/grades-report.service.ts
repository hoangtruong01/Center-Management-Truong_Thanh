import { Injectable } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import type * as ExcelJS from 'exceljs';
import { Model, Types } from 'mongoose';
import { AccessPolicyService, toIdString, type Actor } from '../common/authz';
import { ClassEntity, ClassDocument } from '../classes/schemas/class.schema';
import { Branch, BranchDocument } from '../branches/schemas/branch.schema';
import { User, UserDocument } from '../users/schemas/user.schema';
import {
  Grade,
  GradeCategory,
  GradeDocument,
} from '../grades/schemas/grade.schema';
import {
  GradingSheet,
  GradingSheetDocument,
} from '../grades/schemas/grading-sheet.schema';
import {
  Assignment,
  AssignmentDocument,
} from '../assignments/schemas/assignment.schema';
import { addDaysToDateKey, vnDateKey, vnDateTime } from '../utils/vn-time';
import {
  asciiSlug,
  assertDateFilter,
  assertRowLimit,
  borderRow,
  fill,
  newWorkbook,
  toXlsxFile,
  vnDateLabel,
  writeColumnHeader,
  writeReportHeader,
} from './excel.util';
import { GradesReportQueryDto } from './dto/grades-report.dto';

const SCORE_FORMAT = '0.0#';

const CATEGORY_LABEL: Record<GradeCategory, string> = {
  [GradeCategory.Test15Minutes]: 'KT 15 phút',
  [GradeCategory.Test30Minutes]: 'KT 1 tiết',
  [GradeCategory.MidTerm]: 'Giữa kỳ',
  [GradeCategory.FinalTerm]: 'Cuối kỳ',
  [GradeCategory.Other]: 'Khác',
};

/** Các cột trung bình theo loại, đúng thứ tự trên file. */
const CATEGORY_COLUMNS: { category: GradeCategory; header: string }[] = [
  { category: GradeCategory.Test15Minutes, header: 'TB 15 phút' },
  { category: GradeCategory.Test30Minutes, header: 'TB 1 tiết' },
  { category: GradeCategory.MidTerm, header: 'Giữa kỳ' },
  { category: GradeCategory.FinalTerm, header: 'Cuối kỳ' },
];

const AVG_FILL = 'FFF3F6FB';

type GradeLite = {
  _id: Types.ObjectId;
  studentId: Types.ObjectId;
  assignmentId?: Types.ObjectId;
  gradingSheetId?: Types.ObjectId;
  score: number;
  maxScore: number;
  category?: GradeCategory;
  gradedAt: Date;
  feedback?: string;
};

type Column = {
  key: string;
  title: string;
  maxScore: number;
  category?: GradeCategory;
  firstGradedAt: number;
  /** studentId → điểm mới nhất của học sinh ở bài này */
  byStudent: Map<string, GradeLite>;
};

type StudentLite = { _id: Types.ObjectId; name?: string; studentCode?: string };

/** Làm tròn 2 chữ số thập phân. */
const round2 = (n: number) => Math.round(n * 100) / 100;

const mean = (xs: number[]) =>
  xs.length ? round2(xs.reduce((s, x) => s + x, 0) / xs.length) : null;

/** Quy 1 điểm về thang 10. */
export const toScale10 = (score: number, maxScore: number) =>
  maxScore > 0 ? (score / maxScore) * 10 : 0;

const scoreText = (score: number, max: number) =>
  `${score.toLocaleString('vi-VN')}/${max.toLocaleString('vi-VN')}`;

@Injectable()
export class GradesReportService {
  constructor(
    private readonly policy: AccessPolicyService,
    @InjectModel(ClassEntity.name) private readonly classModel: Model<ClassDocument>,
    @InjectModel(Branch.name) private readonly branchModel: Model<BranchDocument>,
    @InjectModel(User.name) private readonly userModel: Model<UserDocument>,
    @InjectModel(Grade.name) private readonly gradeModel: Model<GradeDocument>,
    @InjectModel(GradingSheet.name)
    private readonly sheetModel: Model<GradingSheetDocument>,
    @InjectModel(Assignment.name)
    private readonly assignmentModel: Model<AssignmentDocument>,
  ) {}

  async export(actor: Actor, query: GradesReportQueryDto, now = new Date()) {
    // Admin: mọi lớp. Giáo viên: chỉ lớp mình dạy (lớp khác trả 404 như không tồn tại).
    await this.policy.assertCanTeachClass(actor, query.classId);
    assertDateFilter(query.from, query.to, {
      from: 'Ngày chấm từ',
      to: 'Ngày chấm đến',
    });

    const classId = new Types.ObjectId(query.classId);
    const [cls, exporter] = await Promise.all([
      this.classModel
        .findById(classId)
        .select('name subject branchId teacherId studentIds')
        .lean()
        .exec(),
      this.userModel.findById(actor.id).select('name').lean().exec(),
    ]);
    const [branch, teacher] = await Promise.all([
      cls?.branchId
        ? this.branchModel.findById(cls.branchId).select('name').lean().exec()
        : null,
      cls?.teacherId
        ? this.userModel.findById(cls.teacherId).select('name').lean().exec()
        : null,
    ]);

    const gradedAt: Record<string, Date> = {};
    if (query.from) gradedAt.$gte = vnDateTime(query.from);
    if (query.to) gradedAt.$lt = vnDateTime(addDaysToDateKey(query.to, 1));
    const filter: Record<string, unknown> = { classId };
    if (Object.keys(gradedAt).length) filter.gradedAt = gradedAt;

    assertRowLimit(await this.gradeModel.countDocuments(filter).exec());
    const grades = (await this.gradeModel
      .find(filter)
      .select('studentId assignmentId gradingSheetId score maxScore category gradedAt feedback')
      .sort({ gradedAt: 1, _id: 1 })
      .lean()
      .exec()) as GradeLite[];

    const columns = await this.buildColumns(grades);

    // Học sinh: đang trong lớp + học sinh đã rời lớp nhưng có điểm trong khoảng lọc.
    const studentIdSet = new Set<string>(
      (cls?.studentIds ?? [])
        .map((id) => toIdString(id))
        .filter((id): id is string => !!id),
    );
    grades.forEach((g) => studentIdSet.add(g.studentId.toString()));
    const students = (await this.userModel
      .find({ _id: { $in: [...studentIdSet].map((id) => new Types.ObjectId(id)) } })
      .select('name studentCode')
      .lean()
      .exec()) as StudentLite[];
    students.sort((a, b) => (a.name ?? '').localeCompare(b.name ?? '', 'vi'));

    const className = cls?.name ?? 'Lớp';
    const dateFilter =
      query.from || query.to
        ? `Ngày chấm: ${query.from ? `từ ${vnDateLabel(vnDateTime(query.from))}` : ''}${
            query.from && query.to ? ' ' : ''
          }${query.to ? `đến ${vnDateLabel(vnDateTime(query.to))}` : ''}`
        : 'Ngày chấm: toàn bộ';
    const meta = {
      title: `BẢNG ĐIỂM LỚP ${className.toUpperCase()}`,
      filters: [
        `Lớp: ${className}${cls?.subject ? ` (${cls.subject})` : ''}`,
        `Cơ sở: ${branch?.name ?? '-'}`,
        `Giáo viên: ${teacher?.name ?? '-'}`,
        dateFilter,
        `Số bài: ${columns.length}`,
      ],
      exportedBy: exporter?.name ?? '-',
      exportedAt: now,
    };

    const wb = newWorkbook();
    this.writeScoreSheet(wb.addWorksheet('Bảng điểm'), meta, columns, students);
    this.writeFeedbackSheet(wb.addWorksheet('Nhận xét'), meta, columns, students);

    return toXlsxFile(wb, `bang-diem_${asciiSlug(className)}_${vnDateKey(now)}.xlsx`);
  }

  /**
   * Gom điểm thành cột "bài":
   * - cùng bảng điểm (gradingSheetId) → 1 cột, tên + thang theo bảng điểm;
   * - cùng bài tập (assignmentId) → 1 cột, tên + thang theo bài tập;
   * - điểm nhập tay lẻ → gom theo loại + ngày chấm + thang; học sinh có nhiều điểm
   *   cùng nhóm thì tách "lần 2", "lần 3"... để không mất điểm nào.
   * Mỗi học sinh 1 ô / cột, lấy điểm chấm gần nhất. Cột xếp theo lần chấm đầu tiên.
   */
  private async buildColumns(grades: GradeLite[]): Promise<Column[]> {
    const sheetIds = [
      ...new Set(grades.map((g) => g.gradingSheetId?.toString()).filter(Boolean)),
    ] as string[];
    const assignmentIds = [
      ...new Set(grades.map((g) => g.assignmentId?.toString()).filter(Boolean)),
    ] as string[];
    type SheetLite = {
      _id: Types.ObjectId;
      title: string;
      maxScore: number;
      category?: GradeCategory;
    };
    type AssignmentLite = { _id: Types.ObjectId; title: string; maxScore: number };
    const [sheets, assignments] = await Promise.all([
      sheetIds.length
        ? this.sheetModel
            .find({ _id: { $in: sheetIds.map((id) => new Types.ObjectId(id)) } })
            .select('title maxScore category')
            .lean<SheetLite[]>()
            .exec()
        : Promise.resolve([] as SheetLite[]),
      assignmentIds.length
        ? this.assignmentModel
            .find({ _id: { $in: assignmentIds.map((id) => new Types.ObjectId(id)) } })
            .select('title maxScore')
            .lean<AssignmentLite[]>()
            .exec()
        : Promise.resolve([] as AssignmentLite[]),
    ]);
    const sheetById = new Map(sheets.map((s) => [s._id.toString(), s]));
    const assignmentById = new Map(assignments.map((a) => [a._id.toString(), a]));

    const columns = new Map<string, Column>();
    const manualCount = new Map<string, number>(); // `${groupKey}|${studentId}` → số lần
    const upsert = (key: string, init: () => Omit<Column, 'byStudent' | 'firstGradedAt'>) => {
      let col = columns.get(key);
      if (!col) {
        col = { ...init(), byStudent: new Map(), firstGradedAt: Number.POSITIVE_INFINITY };
        columns.set(key, col);
      }
      return col;
    };

    for (const g of grades) {
      const sid = g.studentId.toString();
      let col: Column;
      if (g.gradingSheetId) {
        const id = g.gradingSheetId.toString();
        const sheet = sheetById.get(id);
        col = upsert(`sheet:${id}`, () => ({
          key: `sheet:${id}`,
          title: sheet?.title ?? 'Bảng điểm đã xoá',
          maxScore: sheet?.maxScore ?? g.maxScore,
          category: sheet?.category ?? g.category,
        }));
      } else if (g.assignmentId) {
        const id = g.assignmentId.toString();
        const asg = assignmentById.get(id);
        col = upsert(`asg:${id}`, () => ({
          key: `asg:${id}`,
          title: asg?.title ?? 'Bài tập đã xoá',
          maxScore: asg?.maxScore ?? g.maxScore,
          category: g.category,
        }));
      } else {
        const day = vnDateKey(g.gradedAt);
        const group = `manual:${g.category ?? '-'}:${day}:${g.maxScore}`;
        const n = (manualCount.get(`${group}|${sid}`) ?? 0) + 1;
        manualCount.set(`${group}|${sid}`, n);
        const [, mm, dd] = day.split('-');
        const base = `${g.category ? CATEGORY_LABEL[g.category] : 'Điểm nhập tay'} ${dd}/${mm}`;
        col = upsert(`${group}#${n}`, () => ({
          key: `${group}#${n}`,
          title: n > 1 ? `${base} (lần ${n})` : base,
          maxScore: g.maxScore,
          category: g.category,
        }));
      }
      col.firstGradedAt = Math.min(col.firstGradedAt, new Date(g.gradedAt).getTime());
      const prev = col.byStudent.get(sid);
      if (!prev || new Date(prev.gradedAt).getTime() <= new Date(g.gradedAt).getTime()) {
        col.byStudent.set(sid, g);
      }
    }

    return [...columns.values()].sort(
      (a, b) => a.firstGradedAt - b.firstGradedAt || a.title.localeCompare(b.title, 'vi'),
    );
  }

  private writeScoreSheet(
    ws: ExcelJS.Worksheet,
    meta: Parameters<typeof writeReportHeader>[1],
    columns: Column[],
    students: StudentLite[],
  ) {
    const headers = [
      'STT',
      'Mã HS',
      'Họ tên',
      ...columns.map((c) => `${c.title} (/${c.maxScore.toLocaleString('vi-VN')})`),
      ...CATEGORY_COLUMNS.map((c) => c.header),
      'Điểm trung bình (chia đều)',
    ];
    const headerRow = writeReportHeader(ws, meta, headers.length);
    writeColumnHeader(ws, headerRow, headers);
    const firstAvgCol = 4 + columns.length;

    students.forEach((st, idx) => {
      const sid = st._id.toString();
      const row = ws.getRow(headerRow + 1 + idx);
      row.getCell(1).value = idx + 1;
      row.getCell(2).value = st.studentCode ?? '';
      row.getCell(3).value = st.name ?? '';

      const all: number[] = [];
      const byCategory = new Map<GradeCategory, number[]>();
      columns.forEach((col, i) => {
        const g = col.byStudent.get(sid);
        const cell = row.getCell(4 + i);
        cell.alignment = { horizontal: 'center' };
        if (!g) return;
        cell.value = g.score;
        cell.numFmt = SCORE_FORMAT;
        const v10 = toScale10(g.score, g.maxScore);
        all.push(v10);
        const cat = col.category;
        if (cat) byCategory.set(cat, [...(byCategory.get(cat) ?? []), v10]);
      });

      CATEGORY_COLUMNS.forEach((c, i) => {
        const cell = row.getCell(firstAvgCol + i);
        cell.value = mean(byCategory.get(c.category) ?? []);
        cell.numFmt = SCORE_FORMAT;
        cell.fill = fill(AVG_FILL);
        cell.alignment = { horizontal: 'center' };
      });
      const avg = row.getCell(firstAvgCol + CATEGORY_COLUMNS.length);
      avg.value = mean(all);
      avg.numFmt = SCORE_FORMAT;
      avg.font = { bold: true };
      avg.fill = fill(AVG_FILL);
      avg.alignment = { horizontal: 'center' };
      borderRow(row, headers.length);
    });

    let noteRow = headerRow + students.length + 3;
    const notes = [
      'Điểm trung bình (chia đều): quy từng bài về thang 10 rồi lấy trung bình cộng, mọi bài cùng trọng số.',
      'TB 15 phút, TB 1 tiết, Giữa kỳ, Cuối kỳ: trung bình (thang 10) các bài thuộc loại đó. Bài tập và bài loại "Khác" chỉ tính vào điểm trung bình chung.',
      'Ô trống = chưa có điểm. Bài được chấm lại thì lấy điểm mới nhất.',
    ];
    if (students.length === 0) notes.unshift('Lớp chưa có học sinh.');
    if (columns.length === 0) notes.unshift('Chưa có bài nào được chấm trong khoảng thời gian này.');
    for (const n of notes) {
      const cell = ws.getRow(noteRow++).getCell(1);
      cell.value = n;
      cell.font = { italic: true, color: { argb: 'FF555555' } };
    }

    ws.getColumn(1).width = 6;
    ws.getColumn(2).width = 12;
    ws.getColumn(3).width = 26;
    for (let i = 0; i < columns.length; i++) ws.getColumn(4 + i).width = 14;
    for (let i = 0; i <= CATEGORY_COLUMNS.length; i++) {
      ws.getColumn(firstAvgCol + i).width = i === CATEGORY_COLUMNS.length ? 16 : 11;
    }
  }

  private writeFeedbackSheet(
    ws: ExcelJS.Worksheet,
    meta: Parameters<typeof writeReportHeader>[1],
    columns: Column[],
    students: StudentLite[],
  ) {
    const headers = ['Mã HS', 'Họ tên', 'Bài', 'Điểm', 'Nhận xét'];
    const headerRow = writeReportHeader(ws, meta, headers.length);
    writeColumnHeader(ws, headerRow, headers);

    let r = headerRow + 1;
    for (const st of students) {
      const sid = st._id.toString();
      for (const col of columns) {
        const g = col.byStudent.get(sid);
        const feedback = g?.feedback?.trim();
        if (!g || !feedback) continue;
        const row = ws.getRow(r++);
        [st.studentCode ?? '', st.name ?? '', col.title, scoreText(g.score, g.maxScore), feedback]
          .forEach((v, i) => (row.getCell(i + 1).value = v));
        row.getCell(5).alignment = { wrapText: true, vertical: 'top' };
        borderRow(row, headers.length);
      }
    }
    if (r === headerRow + 1) {
      const cell = ws.getRow(r + 1).getCell(1);
      cell.value = 'Chưa có nhận xét nào.';
      cell.font = { italic: true, color: { argb: 'FF555555' } };
    }

    [12, 26, 28, 10, 60].forEach((w, i) => (ws.getColumn(i + 1).width = w));
  }
}
