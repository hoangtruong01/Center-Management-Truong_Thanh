import { Injectable, NotFoundException } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import type * as ExcelJS from 'exceljs';
import { Model, Types } from 'mongoose';
import { NOT_FOUND_MESSAGE, type Actor } from '../common/authz';
import { ClassEntity, ClassDocument } from '../classes/schemas/class.schema';
import { Branch, BranchDocument } from '../branches/schemas/branch.schema';
import { User, UserDocument } from '../users/schemas/user.schema';
import {
  StudentPaymentRequest,
  StudentPaymentRequestDocument,
  StudentPaymentRequestStatus,
} from '../payment-requests/schemas/student-payment-request.schema';
import {
  ClassPaymentRequest,
  ClassPaymentRequestDocument,
  ClassPaymentRequestStatus,
} from '../payment-requests/schemas/class-payment-request.schema';
import { isOverdueDebt, UNPAID_STATUSES } from '../payment-requests/overdue-debt';
import { branchIdVariants } from '../utils/branch-id';
import { addDaysToDateKey, vnDateKey, vnDateTime } from '../utils/vn-time';
import {
  asciiSlug,
  assertDateFilter,
  assertRowLimit,
  REPORT_DATE_ERROR,
  borderRow,
  fill,
  MONEY_FORMAT,
  newWorkbook,
  PERCENT_FORMAT,
  toXlsxFile,
  vnDateLabel,
  writeColumnHeader,
  writeReportHeader,
} from './excel.util';
import {
  TuitionDebtReportQueryDto,
  TuitionDebtStatusFilter,
} from './dto/tuition-debt-report.dto';

export const TUITION_DEBT_ERROR = REPORT_DATE_ERROR;

const STATUS_LABEL: Record<TuitionDebtStatusFilter, string> = {
  all: 'Tất cả',
  unpaid: 'Còn nợ',
  overdue: 'Quá hạn',
  paid: 'Đã đóng',
};

const UNKNOWN_BRANCH = '(Chưa gán cơ sở)';
const OVERDUE_FILL = 'FFFDE2E2';
const SUBTOTAL_FILL = 'FFF3F6FB';
const TOTAL_FILL = 'FFE8F0FF';
const DAY_MS = 24 * 60 * 60 * 1000;

type ItemLite = {
  _id: Types.ObjectId;
  classPaymentRequestId: Types.ObjectId;
  classId: Types.ObjectId;
  studentId: Types.ObjectId;
  studentName?: string;
  studentCode?: string;
  className?: string;
  classSubject?: string;
  title?: string;
  dueDate?: Date;
  baseAmount?: number;
  scholarshipPercent?: number;
  discountAmount?: number;
  finalAmount?: number;
  status: StudentPaymentRequestStatus;
  paidAt?: Date;
  adjusted?: boolean;
};

type Totals = {
  due: number;
  paid: number;
  overdue: number;
  students: Set<string>;
  overdueStudents: Set<string>;
};

type ClassGroup = Totals & {
  branchName: string;
  className: string;
  subject: string;
};

const emptyTotals = (): Totals => ({
  due: 0,
  paid: 0,
  overdue: 0,
  students: new Set(),
  overdueStudents: new Set(),
});

function mergeInto(target: Totals, src: Totals) {
  target.due += src.due;
  target.paid += src.paid;
  target.overdue += src.overdue;
  src.students.forEach((s) => target.students.add(s));
  src.overdueStudents.forEach((s) => target.overdueStudents.add(s));
}

/** Khoản được miễn vẫn nằm trong danh sách nhưng không phải đóng. */
const dueAmountOf = (i: ItemLite) =>
  i.status === StudentPaymentRequestStatus.WAIVED ? 0 : (i.finalAmount ?? 0);

const rateOf = (t: Totals) =>
  t.due > 0 ? Math.round((t.paid / t.due) * 1000) / 10 : null;

const money = (n: number) => `${n.toLocaleString('vi-VN')}đ`;

/** Số ngày từ hạn nộp đến hôm nay (theo ngày VN). */
export function daysOverdue(dueDate: Date, todayKey: string): number {
  const diff = vnDateTime(todayKey).getTime() - vnDateTime(vnDateKey(dueDate)).getTime();
  return Math.max(0, Math.round(diff / DAY_MS));
}

@Injectable()
export class TuitionDebtReportService {
  constructor(
    @InjectModel(ClassEntity.name) private readonly classModel: Model<ClassDocument>,
    @InjectModel(Branch.name) private readonly branchModel: Model<BranchDocument>,
    @InjectModel(User.name) private readonly userModel: Model<UserDocument>,
    @InjectModel(StudentPaymentRequest.name)
    private readonly studentRequestModel: Model<StudentPaymentRequestDocument>,
    @InjectModel(ClassPaymentRequest.name)
    private readonly classRequestModel: Model<ClassPaymentRequestDocument>,
  ) {}

  async export(actor: Actor, query: TuitionDebtReportQueryDto, now = new Date()) {
    const status: TuitionDebtStatusFilter = query.status ?? 'all';
    assertDateFilter(query.dueFrom, query.dueTo, {
      from: 'Hạn nộp từ ngày',
      to: 'Hạn nộp đến ngày',
    });

    const todayKey = vnDateKey(now);
    const todayStart = vnDateTime(todayKey);

    // ----- Phạm vi cơ sở / lớp -----
    const branch = query.branchId
      ? await this.branchModel.findById(query.branchId).select('name').lean().exec()
      : null;
    if (query.branchId && !branch) throw new NotFoundException(NOT_FOUND_MESSAGE);

    let classScope: Types.ObjectId[] | null = null;
    let scopedClassName: string | null = null;
    if (query.classId) {
      const cls = await this.classModel
        .findById(query.classId)
        .select('name branchId')
        .lean()
        .exec();
      const inBranch =
        !query.branchId ||
        (cls?.branchId != null &&
          branchIdVariants(query.branchId).some(
            (v) => v.toString() === cls.branchId!.toString(),
          ));
      if (!cls || !inBranch) throw new NotFoundException(NOT_FOUND_MESSAGE);
      classScope = [cls._id as Types.ObjectId];
      scopedClassName = cls.name;
    } else if (query.branchId) {
      const ids = await this.classModel
        .find({ branchId: { $in: branchIdVariants(query.branchId) } })
        .distinct('_id')
        .exec();
      classScope = ids as Types.ObjectId[];
    }

    // ----- Bộ lọc khoản phí -----
    const cancelledParents = await this.classRequestModel
      .find({ status: ClassPaymentRequestStatus.CANCELLED })
      .distinct('_id')
      .exec();

    const filter: Record<string, unknown> = {};
    if (status === 'paid') filter.status = StudentPaymentRequestStatus.PAID;
    else if (status === 'unpaid' || status === 'overdue') filter.status = { $in: UNPAID_STATUSES };
    else filter.status = { $ne: StudentPaymentRequestStatus.CANCELLED };
    // Khoản thu của lớp đã huỷ: tiền đã nhận vẫn phải có trong báo cáo, phần còn lại thì bỏ.
    if (cancelledParents.length) {
      filter.$or = [
        { classPaymentRequestId: { $nin: cancelledParents } },
        { status: StudentPaymentRequestStatus.PAID, finalAmount: { $gt: 0 } },
      ];
    }
    if (classScope) filter.classId = { $in: classScope };

    const due: Record<string, Date> = {};
    if (query.dueFrom) due.$gte = vnDateTime(query.dueFrom);
    if (query.dueTo) due.$lt = vnDateTime(addDaysToDateKey(query.dueTo, 1));
    if (status === 'overdue' && (!due.$lt || todayStart < due.$lt)) due.$lt = todayStart;
    if (Object.keys(due).length) filter.dueDate = due;

    assertRowLimit(await this.studentRequestModel.countDocuments(filter).exec());

    const [items, exporter] = await Promise.all([
      this.studentRequestModel
        .find(filter)
        .select(
          'classPaymentRequestId classId studentId studentName studentCode className classSubject title dueDate baseAmount scholarshipPercent discountAmount finalAmount status paidAt adjusted',
        )
        .lean()
        .exec() as Promise<ItemLite[]>,
      this.userModel.findById(actor.id).select('name').lean().exec(),
    ]);

    // ----- Tra lớp và cơ sở hiện tại -----
    const classIds = [...new Set(items.map((i) => i.classId.toString()))].map(
      (id) => new Types.ObjectId(id),
    );
    const classes = classIds.length
      ? await this.classModel
          .find({ _id: { $in: classIds } })
          .select('name subject branchId')
          .lean()
          .exec()
      : [];
    const branchIds = [
      ...new Set(classes.map((c) => c.branchId?.toString()).filter(Boolean)),
    ] as string[];
    const branches = branchIds.length
      ? await this.branchModel
          .find({ _id: { $in: branchIds.filter((id) => Types.ObjectId.isValid(id)) } })
          .select('name')
          .lean()
          .exec()
      : [];
    const branchName = new Map(branches.map((b) => [b._id.toString(), b.name]));
    const classInfo = new Map(
      classes.map((c) => [
        c._id.toString(),
        {
          name: c.name,
          subject: c.subject ?? '',
          branchName: (c.branchId && branchName.get(c.branchId.toString())) || UNKNOWN_BRANCH,
        },
      ]),
    );

    // ----- Tính số liệu -----
    const cancelledIds = new Set(cancelledParents.map(String));
    const groups = new Map<string, ClassGroup>();
    const rows = items.map((i) => {
      const key = i.classId.toString();
      const info = classInfo.get(key);
      const g =
        groups.get(key) ??
        ({
          ...emptyTotals(),
          branchName: info?.branchName ?? UNKNOWN_BRANCH,
          className: info?.name ?? i.className ?? '-',
          subject: info?.subject ?? i.classSubject ?? '',
        } as ClassGroup);
      groups.set(key, g);
      const amount = dueAmountOf(i);
      const sid = i.studentId.toString();
      const overdue = isOverdueDebt(i, now);
      g.due += amount;
      g.students.add(sid);
      if (i.status === StudentPaymentRequestStatus.PAID) g.paid += amount;
      if (overdue) {
        g.overdue += amount;
        g.overdueStudents.add(sid);
      }
      const cancelled = cancelledIds.has(String(i.classPaymentRequestId));
      return { item: i, group: g, overdue, cancelled };
    });

    const byBranchThenClass = (
      a: { branchName: string; className: string },
      b: { branchName: string; className: string },
    ) => {
      if (a.branchName !== b.branchName) {
        if (a.branchName === UNKNOWN_BRANCH) return 1;
        if (b.branchName === UNKNOWN_BRANCH) return -1;
        return a.branchName.localeCompare(b.branchName, 'vi');
      }
      return a.className.localeCompare(b.className, 'vi');
    };
    const classGroups = [...groups.values()].sort(byBranchThenClass);
    const grand = emptyTotals();
    classGroups.forEach((g) => mergeInto(grand, g));

    // ----- Workbook -----
    const wb = newWorkbook();
    const filters = [
      `Cơ sở: ${branch?.name ?? 'Tất cả'}`,
      ...(scopedClassName ? [`Lớp: ${scopedClassName}`] : []),
      `Trạng thái: ${STATUS_LABEL[status]}`,
      ...(query.dueFrom || query.dueTo
        ? [
            `Hạn nộp: ${query.dueFrom ? `từ ${vnDateLabel(vnDateTime(query.dueFrom))}` : ''}${
              query.dueFrom && query.dueTo ? ' ' : ''
            }${query.dueTo ? `đến ${vnDateLabel(vnDateTime(query.dueTo))}` : ''}`,
          ]
        : []),
      'Khoản thu đã huỷ: chỉ tính phần đã đóng',
    ];
    const meta = {
      title: 'BÁO CÁO CÔNG NỢ HỌC PHÍ',
      filters,
      exportedBy: exporter?.name ?? '-',
      exportedAt: now,
    };

    this.writeSummarySheet(
      wb.addWorksheet('Tổng hợp'),
      meta,
      classGroups,
      grand,
      status === 'all' ? undefined : STATUS_LABEL[status],
    );
    this.writeDetailSheet(
      wb.addWorksheet('Chi tiết'),
      meta,
      rows
        .sort(
          (a, b) =>
            byBranchThenClass(a.group, b.group) ||
            (a.item.studentName ?? '').localeCompare(b.item.studentName ?? '', 'vi') ||
            (a.item.dueDate?.getTime() ?? 0) - (b.item.dueDate?.getTime() ?? 0),
        ),
      todayKey,
    );

    const slug = branch ? asciiSlug(branch.name) : 'tat-ca-co-so';
    return toXlsxFile(wb, `cong-no-hoc-phi_${slug}_${todayKey}.xlsx`);
  }

  private writeSummarySheet(
    ws: ExcelJS.Worksheet,
    meta: Parameters<typeof writeReportHeader>[1],
    classGroups: ClassGroup[],
    grand: Totals,
    /** Nhãn trạng thái đang lọc; bỏ trống khi lấy tất cả. */
    statusLabel?: string,
  ) {
    const headers = [
      'Cơ sở',
      'Lớp',
      'Môn',
      'Số HS có khoản phí',
      'Phải thu',
      'Đã thu',
      'Còn nợ',
      'Trong đó quá hạn',
      'Số HS quá hạn',
      'Tỉ lệ thu (%)',
    ];
    let r = writeReportHeader(ws, meta, headers.length);

    // 3 dòng tóm tắt
    const grandRate = rateOf(grand);
    const top5 = [...classGroups]
      .filter((g) => g.due - g.paid > 0)
      .sort((a, b) => b.due - b.paid - (a.due - a.paid))
      .slice(0, 5);
    const summary = [
      `Tỉ lệ thu chung: ${grandRate === null ? '-' : `${grandRate.toLocaleString('vi-VN')}%`} (đã thu ${money(grand.paid)} / phải thu ${money(grand.due)})`,
      `Tổng nợ quá hạn: ${money(grand.overdue)} (${grand.overdueStudents.size} học sinh)`,
      `5 lớp nợ nhiều nhất: ${
        top5.length
          ? top5.map((g) => `${g.className} (${money(g.due - g.paid)})`).join(', ')
          : 'không có'
      }`,
    ];
    for (const line of summary) {
      const cell = ws.getRow(r).getCell(1);
      cell.value = line;
      cell.font = { bold: true };
      ws.mergeCells(r, 1, r, headers.length);
      r++;
    }
    // Lọc theo trạng thái thì tỉ lệ thu có thể là 0% (vd. chỉ lấy khoản quá hạn): ghi rõ để không hiểu nhầm.
    if (statusLabel) {
      const cell = ws.getRow(r).getCell(1);
      cell.value = `Số liệu chỉ tính trên các khoản thuộc bộ lọc: ${statusLabel}`;
      cell.font = { italic: true, color: { argb: 'FFB45309' } };
      ws.mergeCells(r, 1, r, headers.length);
      r++;
    }
    r++;

    writeColumnHeader(ws, r, headers);
    r++;

    const writeLine = (
      label: [string, string, string],
      t: Totals,
      style?: { bold: boolean; fill: string },
    ) => {
      const row = ws.getRow(r++);
      const values = [
        ...label,
        t.students.size,
        t.due,
        t.paid,
        t.due - t.paid,
        t.overdue,
        t.overdueStudents.size,
        rateOf(t),
      ];
      values.forEach((v, i) => {
        const cell = row.getCell(i + 1);
        cell.value = v as ExcelJS.CellValue;
        if (i >= 4 && i <= 7) cell.numFmt = MONEY_FORMAT;
        if (i === 9) cell.numFmt = PERCENT_FORMAT;
        if (style) {
          cell.font = { bold: style.bold };
          cell.fill = fill(style.fill);
        }
      });
      borderRow(row, headers.length);
    };

    const branchNames = [...new Set(classGroups.map((g) => g.branchName))];
    for (const name of branchNames) {
      const inBranch = classGroups.filter((g) => g.branchName === name);
      inBranch.forEach((g) => writeLine([g.branchName, g.className, g.subject], g));
      // Chỉ 1 cơ sở thì dòng cộng cơ sở trùng dòng tổng cộng, bỏ qua.
      if (branchNames.length > 1) {
        const sub = emptyTotals();
        inBranch.forEach((g) => mergeInto(sub, g));
        writeLine([`Cộng ${name}`, '', ''], sub, { bold: true, fill: SUBTOTAL_FILL });
      }
    }
    writeLine(['TỔNG CỘNG', '', ''], grand, { bold: true, fill: TOTAL_FILL });

    r++;
    const notes = [
      'Còn nợ = Phải thu − Đã thu. Quá hạn = chưa đóng và đã qua hạn nộp (tính theo ngày giờ Việt Nam).',
      'Số HS ở dòng cộng đếm mỗi học sinh 1 lần dù học nhiều lớp.',
    ];
    if (classGroups.length === 0) notes.unshift('Không có khoản phí nào khớp bộ lọc.');
    for (const n of notes) {
      const cell = ws.getRow(r++).getCell(1);
      cell.value = n;
      cell.font = { italic: true, color: { argb: 'FF555555' } };
    }

    [22, 24, 14, 12, 16, 16, 16, 16, 10, 12].forEach(
      (w, i) => (ws.getColumn(i + 1).width = w),
    );
  }

  private writeDetailSheet(
    ws: ExcelJS.Worksheet,
    meta: Parameters<typeof writeReportHeader>[1],
    rows: {
      item: ItemLite;
      group: ClassGroup;
      overdue: boolean;
      /** Khoản thu của lớp đã huỷ; em này đã đóng trước đó. */
      cancelled: boolean;
    }[],
    todayKey: string,
  ) {
    const headers = [
      'Cơ sở',
      'Lớp',
      'Mã HS',
      'Họ tên',
      'Khoản phí',
      'Hạn nộp',
      'Học phí gốc',
      'Học bổng (%)',
      'Giảm trừ',
      'Phải đóng',
      'Trạng thái',
      'Ngày đóng',
      'Số ngày quá hạn',
      'Điều chỉnh',
    ];
    const headerRow = writeReportHeader(ws, meta, headers.length);
    writeColumnHeader(ws, headerRow, headers);

    rows.forEach(({ item: i, group: g, overdue, cancelled }, idx) => {
      const row = ws.getRow(headerRow + 1 + idx);
      const paid = i.status === StudentPaymentRequestStatus.PAID;
      const waived = i.status === StudentPaymentRequestStatus.WAIVED;
      const due = dueAmountOf(i);
      const listed = Math.max((i.baseAmount ?? 0) - (i.discountAmount ?? 0), 0);
      const values: ExcelJS.CellValue[] = [
        g.branchName,
        g.className,
        i.studentCode ?? '',
        i.studentName ?? '',
        i.title ?? '',
        i.dueDate ? vnDateLabel(i.dueDate) : '-',
        i.baseAmount ?? 0,
        i.scholarshipPercent ?? 0,
        i.discountAmount ?? 0,
        due,
        waived
          ? 'Được miễn'
          : paid
            ? cancelled
              ? 'Đã đóng (khoản thu đã huỷ)'
              : 'Đã đóng'
            : overdue
              ? 'Quá hạn'
              : 'Chưa đóng',
        paid && i.paidAt ? vnDateLabel(i.paidAt) : '',
        overdue && i.dueDate ? daysOverdue(i.dueDate, todayKey) : null,
        // Học phí gốc trừ giảm trừ, cộng cột này, bằng số phải đóng.
        i.adjusted || waived ? due - listed : null,
      ];
      values.forEach((v, c) => {
        const cell = row.getCell(c + 1);
        cell.value = v;
        if (c === 6 || c === 8 || c === 9 || c === 13) cell.numFmt = MONEY_FORMAT;
        if (overdue) cell.fill = fill(OVERDUE_FILL);
      });
      borderRow(row, headers.length);
    });

    if (rows.length === 0) {
      const cell = ws.getRow(headerRow + 2).getCell(1);
      cell.value = 'Không có khoản phí nào khớp bộ lọc.';
      cell.font = { italic: true, color: { argb: 'FF555555' } };
    }

    [20, 22, 12, 26, 28, 12, 14, 12, 14, 14, 28, 12, 12, 14].forEach(
      (w, i) => (ws.getColumn(i + 1).width = w),
    );
  }
}
