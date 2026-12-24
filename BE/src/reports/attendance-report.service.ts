import { Injectable } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model, Types } from 'mongoose';
import { AccessPolicyService, type Actor } from '../common/authz';
import { ClassEntity, ClassDocument } from '../classes/schemas/class.schema';
import { Branch, BranchDocument } from '../branches/schemas/branch.schema';
import { User, UserDocument } from '../users/schemas/user.schema';
import { Session, SessionDocument } from '../sessions/schemas/session.schema';
import { SessionStatus } from '../sessions/dto/create-session.dto';
import {
  Attendance,
  AttendanceDocument,
  AttendanceSource,
  AUTO_ABSENT_NOTES,
} from '../attendance/schemas/attendance.schema';
import { AttendanceStatus } from '../attendance/dto/create-attendance.dto';
import { vnDateKey, vnDateTime, vnTimeKey } from '../utils/vn-time';
import {
  asciiSlug,
  borderRow,
  fill,
  newWorkbook,
  PERCENT_FORMAT,
  toXlsxFile,
  writeColumnHeader,
  writeReportHeader,
} from './excel.util';
import { AttendanceReportQueryDto } from './dto/attendance-report.dto';

const CODE: Record<AttendanceStatus, string> = {
  [AttendanceStatus.Present]: 'C',
  [AttendanceStatus.Late]: 'M',
  [AttendanceStatus.Excused]: 'P',
  [AttendanceStatus.Absent]: 'V',
};

const CELL_FILL: Partial<Record<AttendanceStatus, string>> = {
  [AttendanceStatus.Absent]: 'FFFDE2E2',
  [AttendanceStatus.Late]: 'FFFFF4CC',
  [AttendanceStatus.Excused]: 'FFEFEFEF',
};

type StudentLite = { _id: Types.ObjectId; name?: string; studentCode?: string };

/** Tháng hiện tại theo giờ VN, "YYYY-MM". */
export function currentVnMonth(now = new Date()): string {
  return vnDateKey(now).slice(0, 7);
}

/** [start, end) của 1 tháng theo giờ VN. */
export function vnMonthRange(month: string): { start: Date; end: Date } {
  const [y, m] = month.split('-').map(Number);
  const next = m === 12 ? `${y + 1}-01` : `${y}-${String(m + 1).padStart(2, '0')}`;
  return { start: vnDateTime(`${month}-01`), end: vnDateTime(`${next}-01`) };
}

function isAutoAbsent(r: { source?: AttendanceSource; note?: string }): boolean {
  return (
    r.source === AttendanceSource.Auto ||
    (!!r.note && AUTO_ABSENT_NOTES.includes(r.note))
  );
}

@Injectable()
export class AttendanceReportService {
  constructor(
    private readonly policy: AccessPolicyService,
    @InjectModel(ClassEntity.name) private readonly classModel: Model<ClassDocument>,
    @InjectModel(Branch.name) private readonly branchModel: Model<BranchDocument>,
    @InjectModel(User.name) private readonly userModel: Model<UserDocument>,
    @InjectModel(Session.name) private readonly sessionModel: Model<SessionDocument>,
    @InjectModel(Attendance.name)
    private readonly attendanceModel: Model<AttendanceDocument>,
  ) {}

  async export(actor: Actor, query: AttendanceReportQueryDto) {
    // Admin: mọi lớp. Giáo viên: chỉ lớp mình dạy (lớp khác trả 404 như không tồn tại).
    await this.policy.assertCanTeachClass(actor, query.classId);

    const month = query.month ?? currentVnMonth();
    const { start, end } = vnMonthRange(month);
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

    const sessions = await this.sessionModel
      .find({
        classId,
        startTime: { $gte: start, $lt: end },
        status: { $ne: SessionStatus.Cancelled },
      })
      .select('startTime')
      .sort({ startTime: 1 })
      .lean()
      .exec();
    const sessionIds = sessions.map((s) => s._id);

    const records = sessionIds.length
      ? await this.attendanceModel
          .find({ sessionId: { $in: sessionIds } })
          .select('sessionId studentId status source note')
          .lean()
          .exec()
      : [];

    // Học sinh: đang trong lớp + học sinh đã rời lớp nhưng có điểm danh trong tháng.
    const studentIdSet = new Set<string>(
      (cls?.studentIds ?? []).map((id) => id.toString()),
    );
    records.forEach((r) => studentIdSet.add(r.studentId.toString()));
    const students = (await this.userModel
      .find({ _id: { $in: [...studentIdSet].map((id) => new Types.ObjectId(id)) } })
      .select('name studentCode')
      .lean()
      .exec()) as StudentLite[];
    students.sort((a, b) => (a.name ?? '').localeCompare(b.name ?? '', 'vi'));

    const byKey = new Map<string, (typeof records)[number]>();
    records.forEach((r) => byKey.set(`${r.studentId}_${r.sessionId}`, r));

    // Tiêu đề cột buổi: dd/MM, ngày có nhiều buổi thì kèm giờ.
    const perDay = new Map<string, number>();
    sessions.forEach((s) => {
      const k = vnDateKey(s.startTime);
      perDay.set(k, (perDay.get(k) ?? 0) + 1);
    });
    const sessionHeaders = sessions.map((s) => {
      const [, mm, dd] = vnDateKey(s.startTime).split('-');
      const label = `${dd}/${mm}`;
      return (perDay.get(vnDateKey(s.startTime)) ?? 0) > 1
        ? `${label} ${vnTimeKey(s.startTime)}`
        : label;
    });

    const headers = [
      'STT',
      'Mã HS',
      'Họ tên',
      ...sessionHeaders,
      'Tổng buổi',
      'Có mặt',
      'Muộn',
      'Vắng có phép',
      'Vắng',
      'Tỉ lệ chuyên cần (%)',
    ];

    const wb = newWorkbook();
    const ws = wb.addWorksheet('Điểm danh');
    const [yy, mm] = month.split('-');
    const className = cls?.name ?? 'Lớp';
    const headerRow = writeReportHeader(
      ws,
      {
        title: `BÁO CÁO ĐIỂM DANH THÁNG ${mm}/${yy}`,
        filters: [
          `Lớp: ${className}${cls?.subject ? ` (${cls.subject})` : ''}`,
          `Cơ sở: ${branch?.name ?? '-'}`,
          `Giáo viên: ${teacher?.name ?? '-'}`,
          `Số buổi trong tháng: ${sessions.length}`,
        ],
        exportedBy: exporter?.name ?? '-',
      },
      headers.length,
    );
    writeColumnHeader(ws, headerRow, headers);

    let autoAbsentCount = 0;
    const firstSessionCol = 4;
    students.forEach((st, idx) => {
      const counts = { present: 0, late: 0, excused: 0, absent: 0 };
      const row = ws.getRow(headerRow + 1 + idx);
      row.getCell(1).value = idx + 1;
      row.getCell(2).value = st.studentCode ?? '';
      row.getCell(3).value = st.name ?? '';
      sessions.forEach((s, i) => {
        const r = byKey.get(`${st._id.toString()}_${s._id.toString()}`);
        const cell = row.getCell(firstSessionCol + i);
        cell.alignment = { horizontal: 'center' };
        if (!r) return;
        const status = r.status as AttendanceStatus;
        cell.value = CODE[status] ?? '';
        const color = CELL_FILL[status];
        if (color) cell.fill = fill(color);
        if (status === AttendanceStatus.Present) counts.present++;
        else if (status === AttendanceStatus.Late) counts.late++;
        else if (status === AttendanceStatus.Excused) counts.excused++;
        else if (status === AttendanceStatus.Absent) {
          counts.absent++;
          if (isAutoAbsent(r)) autoAbsentCount++;
        }
      });
      const marked = counts.present + counts.late + counts.excused + counts.absent;
      const c = firstSessionCol + sessions.length;
      row.getCell(c).value = marked;
      row.getCell(c + 1).value = counts.present;
      row.getCell(c + 2).value = counts.late;
      row.getCell(c + 3).value = counts.excused;
      row.getCell(c + 4).value = counts.absent;
      const rate = row.getCell(c + 5);
      rate.value = marked
        ? Math.round(((counts.present + counts.late) / marked) * 1000) / 10
        : null;
      rate.numFmt = PERCENT_FORMAT;
      borderRow(row, headers.length);
    });

    // Chú thích
    let noteRow = headerRow + students.length + 3;
    const notes = [
      'Ký hiệu: C = có mặt · M = muộn · P = vắng có phép · V = vắng · để trống = chưa điểm danh.',
      'Tỉ lệ chuyên cần = (có mặt + muộn) / số buổi đã điểm danh.',
      `Số lượt hệ thống tự đánh vắng do giáo viên không điểm danh: ${autoAbsentCount}.`,
    ];
    if (students.length === 0) notes.unshift('Lớp chưa có học sinh.');
    if (sessions.length === 0) notes.unshift('Không có buổi học nào trong tháng này.');
    for (const n of notes) {
      ws.getRow(noteRow).getCell(1).value = n;
      ws.getRow(noteRow).getCell(1).font = { italic: true, color: { argb: 'FF555555' } };
      noteRow++;
    }

    ws.getColumn(1).width = 6;
    ws.getColumn(2).width = 12;
    ws.getColumn(3).width = 26;
    for (let i = 0; i < sessions.length; i++) {
      ws.getColumn(firstSessionCol + i).width = sessionHeaders[i].length > 5 ? 11 : 7;
    }
    for (let i = 0; i < 6; i++) {
      ws.getColumn(firstSessionCol + sessions.length + i).width = i === 5 ? 14 : 10;
    }

    const filename = `diem-danh_${asciiSlug(className)}_${month}.xlsx`;
    return toXlsxFile(wb, filename);
  }
}
