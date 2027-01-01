"use client";

import { useState, useEffect, useMemo } from "react";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  describeAlert,
  fetchAttendanceAlerts,
  fetchClassAttendanceSummary,
  type AttendanceAlertsResponse,
  type ClassAttendanceSummary,
  type StudentAttendanceSummary,
} from "@/lib/services/attendance-insights";
import { useClassesStore, type Class } from "@/lib/stores/classes-store";
import { useBranchesStore } from "@/lib/stores/branches-store";
import api from "@/lib/api";
import { AlertCircle, Phone, CheckCircle2, XCircle, Clock, UserCheck, CircleDashed, FileSpreadsheet, TriangleAlert } from "lucide-react";
import { toLocalDateString } from "@/lib/date";
import { BranchFilter, FILTER_SELECT, SearchBox } from "@/components/admin/filters";
import { ProgressBar, StatStrip, Tag } from "@/components/overview/overview-ui";
import { Icon, IconTile, SubjectTile } from "@/components/ui/icon";
import { fetchDayLeaves, leaveLabel, type DayLeave } from "@/lib/leave/attendance";
import ExportAttendanceDialog from "@/components/reports/export-attendance-dialog";
import { ATTENDANCE_RATE_HINT, formatAttendanceRate } from "@/lib/attendance-rate";
import { logError } from "@/lib/log";

interface AttendanceDetailModalProps {
  classData: Class;
  date: string;
  onClose: () => void;
  /** Mở hộp xuất Excel điểm danh của lớp này. */
  onExport: () => void;
}

type AttendanceStatus = "present" | "absent" | "late" | "excused";

interface StudentAttendance {
  studentId: string;
  studentName: string;
  studentCode: string;
  parentPhone?: string;
  /** null: chưa có bản ghi điểm danh cho ngày này. */
  status: AttendanceStatus | null;
  /** Vắng do hệ thống tự ghi khi buổi kết thúc mà chưa điểm danh (source "auto"), không do GV đánh. */
  autoAbsent: boolean;
  /** Đơn xin nghỉ của em trong ngày này, đang chờ hoặc đã duyệt. */
  leave?: DayLeave;
  /** Trong lớp này, 30 ngày gần nhất (GET /attendance/class-summary?perStudent=1); null = không tải được. */
  totalAbsences: number | null;
  totalSessions: number | null;
  checkInTime?: string;
  notes?: string;
}

/** Icon, màu và nhãn theo trạng thái; chưa điểm danh thì xám. */
const STATUS_VIEW: Record<
  AttendanceStatus | "unmarked",
  { label: string; icon: React.ReactNode; iconBox: string; pill: string }
> = {
  present: { label: "Có mặt", icon: <CheckCircle2 />, iconBox: "bg-emerald-100 text-emerald-600", pill: "bg-emerald-500 text-white" },
  absent: { label: "Vắng học", icon: <XCircle />, iconBox: "bg-red-100 text-red-600", pill: "bg-red-500 text-white" },
  late: { label: "Đi muộn", icon: <Clock />, iconBox: "bg-amber-100 text-amber-600", pill: "bg-amber-500 text-white" },
  excused: { label: "Có phép", icon: <Clock />, iconBox: "bg-sky-100 text-sky-600", pill: "bg-sky-500 text-white" },
  unmarked: { label: "Chưa điểm danh", icon: <CircleDashed />, iconBox: "bg-gray-100 text-gray-500", pill: "bg-gray-200 text-gray-600" },
};

const ATTENDANCE_STATUSES: readonly string[] = ["present", "absent", "late", "excused"];
const toStatus = (value: unknown): AttendanceStatus | null =>
  typeof value === "string" && ATTENDANCE_STATUSES.includes(value)
    ? (value as AttendanceStatus)
    : null;

function AttendanceDetailModal({
  classData,
  date,
  onClose,
  onExport,
}: AttendanceDetailModalProps) {
  const [attendanceData, setAttendanceData] = useState<StudentAttendance[]>([]);
  const [isLoading, setIsLoading] = useState(true);

  useEffect(() => {
    const fetchAttendanceData = async () => {
      try {
        // 2 lệnh gọi cho cả lớp (trước đây mỗi HS 1 lệnh /attendance/statistics, lại tính mọi lớp).
        const [recordsRes, summaryRes, leavesRes] = await Promise.allSettled([
          api.get("/attendance/by-class-date", {
            params: { classId: classData._id, date },
          }),
          fetchClassAttendanceSummary({ classId: classData._id, perStudent: true }),
          fetchDayLeaves(classData._id, date),
        ]);
        if (leavesRes.status === "rejected") {
          logError("Error fetching leave requests:", leavesRes.reason);
        }
        const leaves = leavesRes.status === "fulfilled" ? leavesRes.value : [];
        if (recordsRes.status === "rejected") throw recordsRes.reason;
        const existingRecords = recordsRes.value.data || [];
        if (summaryRes.status === "rejected") {
          logError("Error fetching per-student summary:", summaryRes.reason);
        }
        const statsByStudent = new Map<string, StudentAttendanceSummary>(
          summaryRes.status === "fulfilled"
            ? (summaryRes.value.items[0]?.studentStats ?? []).map((s) => [s.studentId, s])
            : [],
        );
        const summaryLoaded = summaryRes.status === "fulfilled";

        const studentsWithStats: StudentAttendance[] = (classData.students || []).map((student) => {
          const stats = statsByStudent.get(student._id);
          const record = existingRecords.find(
            (r: any) => (r.studentId?._id || r.studentId) === student._id
          );

          const leave = leaves.find((l) => l.studentId === student._id);

          return {
            studentId: student._id,
            studentName: student.name,
            studentCode: (student as any).studentCode || "—",
            parentPhone: (student as any).parentPhone,
            // Buổi chưa điểm danh mà đơn đã duyệt thì tính là có phép.
            status: toStatus(record?.status) ?? (leave?.status === "approved" ? "excused" : null),
            leave,
            autoAbsent: record?.status === "absent" && record?.source === "auto",
            totalAbsences: summaryLoaded ? (stats?.absent ?? 0) : null,
            totalSessions: summaryLoaded ? (stats?.total ?? 0) : null,
            checkInTime: record?.createdAt ? new Date(record.createdAt).toLocaleTimeString("vi-VN") : undefined,
          };
        });

        setAttendanceData(studentsWithStats);
      } catch (error) {
        logError("Error fetching attendance details:", error);
      } finally {
        setIsLoading(false);
      }
    };

    fetchAttendanceData();
  }, [classData, date]);

  return (
    <div className="fixed inset-0 bg-black/60 backdrop-blur-sm flex items-center justify-center z-50 p-4 animate-in fade-in duration-200">
      <Card className="bg-white rounded-3xl shadow-2xl w-full max-w-3xl overflow-hidden animate-in zoom-in-95 duration-200">
        <div className="bg-linear-to-r from-emerald-600 to-teal-600 px-8 py-6 text-white">
          <div className="flex justify-between items-center">
            <div>
              <h2 className="text-2xl font-bold">Chi tiết điểm danh</h2>
              <p className="opacity-90">{classData.name} • {new Date(date).toLocaleDateString("vi-VN")}</p>
            </div>
            <div className="flex items-center gap-2">
              <button
                onClick={onExport}
                className="flex items-center gap-2 px-3 py-2 rounded-full bg-white/15 hover:bg-white/25 text-sm font-semibold transition-colors"
              >
                <FileSpreadsheet size={18} /> Xuất tháng này
              </button>
              <button onClick={onClose} aria-label="Đóng" className="p-2 hover:bg-white/20 rounded-full transition-colors">
                <XCircle size={28} />
              </button>
            </div>
          </div>
        </div>

        <div className="p-8 overflow-y-auto max-h-[70vh]">
          {isLoading ? (
            <div className="flex flex-col items-center py-20 gap-4">
              <div className="w-12 h-12 border-4 border-emerald-500 border-t-transparent rounded-full animate-spin"></div>
              <p className="text-gray-500 font-medium">Đang tải dữ liệu học sinh...</p>
            </div>
          ) : (
            <div className="space-y-4">
              {attendanceData.map((student) => {
                const absenceRate =
                  student.totalSessions && student.totalAbsences !== null
                    ? (student.totalAbsences / student.totalSessions) * 100
                    : 0;
                const isHighRisk = absenceRate >= 20;
                const view = STATUS_VIEW[student.status ?? "unmarked"];

                return (
                  <div key={student.studentId} className={`group relative flex flex-col md:flex-row md:items-center justify-between p-5 rounded-2xl border-2 transition-all ${
                    student.status === "absent" ? "bg-red-50 border-red-100" : "bg-white border-gray-100 hover:border-emerald-200 shadow-xs"
                  }`}>
                    <div className="flex items-center gap-4 flex-1">
                      <div className={`w-12 h-12 rounded-2xl flex items-center justify-center text-xl shadow-sm ${view.iconBox}`}>
                        {view.icon}
                      </div>
                      <div>
                        <div className="flex items-center gap-2">
                          <h4 className="font-bold text-gray-900">{student.studentName}</h4>
                          <span className="text-xs text-gray-500 bg-gray-100 px-2 py-0.5 rounded-full">{student.studentCode}</span>
                        </div>
                        <div className="flex flex-wrap gap-x-4 mt-1">
                          <p className="text-xs text-gray-500 flex items-center gap-1">
                             <Phone size={12} className="text-gray-500" /> {student.parentPhone || "Không có SĐT"}
                          </p>
                          <p className={`text-xs font-medium ${isHighRisk ? "text-red-600" : "text-gray-500"}`}>
                            Tỷ lệ nghỉ trong lớp này, 30 ngày gần nhất:{" "}
                            {student.totalSessions === null
                              ? "—"
                              : student.totalSessions === 0
                                ? "chưa có buổi"
                                : `${absenceRate.toFixed(0)}% (${student.totalAbsences}/${student.totalSessions})`}
                          </p>
                        </div>
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-3 mt-4 md:mt-0">
                      {student.leave && (student.leave.status === "pending" || student.status === "excused") && (
                        <Tag tone={student.leave.status === "pending" ? "amber" : "violet"}>
                          {leaveLabel(student.leave)}
                        </Tag>
                      )}
                      {isHighRisk && (
                        <Button size="sm" variant="destructive" className="rounded-xl flex items-center gap-2 h-9">
                          <Phone size={14} /> Gọi ngay
                        </Button>
                      )}
                      <div className={`px-4 py-1.5 rounded-xl text-sm font-bold shadow-xs ${view.pill}`}>
                        {student.autoAbsent ? "Vắng (tự động)" : view.label}
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        <div className="p-6 bg-gray-50 border-t flex justify-end">
          <Button onClick={onClose} className="rounded-xl px-8 h-11 bg-gray-900 hover:bg-black text-white">Đóng</Button>
        </div>
      </Card>
    </div>
  );
}

export default function AttendanceManager() {
  const [selectedDate, setSelectedDate] = useState(() => toLocalDateString());
  const [selectedBranchFilter, setSelectedBranchFilter] = useState("");
  const [selectedClassDetail, setSelectedClassDetail] = useState<Class | null>(null);
  const [searchQuery, setSearchQuery] = useState("");
  const [exportTarget, setExportTarget] = useState<{ classes: Class[] } | null>(null);

  const { classes, fetchClasses } = useClassesStore();
  const { branches, fetchBranches } = useBranchesStore();
  /** GET /attendance/alerts; null = chưa tải xong hoặc lỗi. */
  const [alerts, setAlerts] = useState<AttendanceAlertsResponse | null>(null);
  /** GET /attendance/class-summary theo classId; null = chưa tải xong hoặc lỗi. */
  const [classSummary, setClassSummary] = useState<Record<string, ClassAttendanceSummary> | null>(null);

  /** Số lượt vắng trong hôm nay theo classId; lớp chưa có buổi nào hôm nay thì không có. */
  const [absentToday, setAbsentToday] = useState<Record<string, number>>({});

  useEffect(() => {
    fetchClasses();
    fetchBranches();
  }, []);

  // Cảnh báo và tỉ lệ lớp tính ở BE (1 lệnh gọi mỗi loại), tải lại khi đổi cơ sở.
  useEffect(() => {
    let cancelled = false;
    const branchId = selectedBranchFilter || undefined;
    setAlerts(null);
    setClassSummary(null);
    setAbsentToday({});
    const today = toLocalDateString();
    fetchClassAttendanceSummary({ branchId, from: today, to: today })
      .then((data) => {
        if (cancelled) return;
        setAbsentToday(
          Object.fromEntries(
            data.items
              .filter((item) => item.sessions > 0)
              .map((item) => [item.classId, item.absent]),
          ),
        );
      })
      .catch((error) => logError("Error fetching absences of today:", error));
    fetchAttendanceAlerts({ branchId })
      .then((data) => {
        if (!cancelled) setAlerts(data);
      })
      .catch((error) => logError("Error fetching attendance alerts:", error));
    fetchClassAttendanceSummary({ branchId })
      .then((data) => {
        if (cancelled) return;
        setClassSummary(Object.fromEntries(data.items.map((item) => [item.classId, item])));
      })
      .catch((error) => {
        logError("Error fetching class attendance summary:", error);
        // Lỗi thì thôi báo "đang tải"; thẻ lớp hiện "—" và "chưa có số liệu".
        if (!cancelled) setClassSummary({});
      });
    return () => {
      cancelled = true;
    };
  }, [selectedBranchFilter]);

  const filteredClasses = useMemo(() => {
    let result = classes;
    if (selectedBranchFilter) {
      result = result.filter(c => c.branchId === selectedBranchFilter || (c as any).branch?._id === selectedBranchFilter);
    }
    if (searchQuery.trim()) {
      const q = searchQuery.toLowerCase();
      result = result.filter(c => c.name?.toLowerCase().includes(q) || (c as any).teacher?.name?.toLowerCase().includes(q));
    }
    return result;
  }, [classes, selectedBranchFilter, searchQuery]);

  return (
    <div className="space-y-4">
      {/* Smart Alert Section */}
      {alerts && alerts.total > 0 && (
        <Card className="overflow-hidden">
          <h2 className="flex items-center gap-3 px-4 pb-1 pt-3.5 text-[17px] font-extrabold text-gray-900">
            <IconTile icon={TriangleAlert} tone="red" />
            Danh sách ưu tiên cần gọi điện ngay ({alerts.total})
          </h2>
          <div className="grid grid-cols-1 gap-3 p-4 md:grid-cols-2 lg:grid-cols-3">
            {alerts.items.slice(0, 6).map((alert) => (
              <div key={`${alert.classId}-${alert.studentId}`} className="flex items-center justify-between gap-3 rounded-2xl border border-gray-200 px-4 py-3">
                <div className="flex items-center gap-3 min-w-0">
                  <div className="w-10 h-10 shrink-0 rounded-full bg-red-100 flex items-center justify-center text-red-600 font-bold">
                    {alert.studentName.charAt(0) || "?"}
                  </div>
                  <div className="min-w-0">
                    <p className="font-bold text-gray-900 text-sm leading-tight truncate">{alert.studentName || "—"}</p>
                    <p className="truncate text-[13px] text-gray-600">Lớp {alert.className}</p>
                    <p className="text-[13px] font-bold text-red-700">{describeAlert(alert)}</p>
                  </div>
                </div>
                {/* Chỉ admin nhận SĐT phụ huynh từ BE. */}
                {alert.parentPhone ? (
                  <a
                    href={`tel:${alert.parentPhone}`}
                    title={`Gọi phụ huynh: ${alert.parentPhone}`}
                    aria-label={`Gọi phụ huynh của ${alert.studentName}`}
                    className="shrink-0 flex h-10 w-10 items-center justify-center rounded-full text-green-700 hover:bg-green-50 focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-500"
                  >
                    <Icon icon={Phone} />
                  </a>
                ) : null}
              </div>
            ))}
          </div>
          <p className="px-4 pb-4 text-[13px] text-gray-600">
            {alerts.total > 6 ? `Và ${alerts.total - 6} học sinh khác. ` : ""}
            Tính trong {alerts.windowDays} ngày gần nhất: vắng từ {alerts.thresholds.consecutiveAbsences} buổi liên tiếp, hoặc nghỉ từ {alerts.thresholds.absentRatePercent}% số buổi. Buổi chưa điểm danh tính là vắng.
          </p>
        </Card>
      )}

      <StatStrip
        stats={[
          { label: "Tổng lớp học", value: classes.length },
          { label: "HS Nguy cơ", value: alerts ? alerts.total : "—" },
          { label: "Số lượng HS", value: new Set(classes.flatMap((c) => c.studentIds ?? [])).size },
          { label: "Buổi học/Tuần", value: classes.reduce((acc, c) => acc + (c.schedule?.length || 0), 0) },
        ]}
      />

      <Card className="flex flex-wrap items-center gap-3 p-4">
        <input
          type="date"
          aria-label="Ngày điểm danh"
          className={FILTER_SELECT}
          value={selectedDate}
          onChange={(e) => setSelectedDate(e.target.value)}
        />
        <BranchFilter branches={branches} value={selectedBranchFilter} onChange={setSelectedBranchFilter} />
        <SearchBox
          label="Tìm lớp hoặc giáo viên"
          placeholder="Tìm lớp hoặc giáo viên..."
          value={searchQuery}
          onChange={setSearchQuery}
        />
        <Button
          variant="outline"
          className="min-h-10"
          onClick={() => setExportTarget({ classes: filteredClasses })}
        >
          <FileSpreadsheet className="h-4 w-4" aria-hidden /> Xuất Excel
        </Button>
      </Card>

      {/* Class List */}
      <div className="grid grid-cols-1 gap-3">
        {filteredClasses.length === 0 ? (
          <Card className="px-4 py-8 text-center text-sm text-gray-600">Không tìm thấy lớp học nào phù hợp</Card>
        ) : (
          filteredClasses.map((cls) => {
            // Tỉ lệ 30 ngày gần nhất từ GET /attendance/class-summary. Lớp không có trong kết quả
            // (lớp đã dừng, hoặc chưa tải xong) và lớp chưa có buổi nào thì hiện "—".
            const summary = classSummary?.[cls._id];
            const stats: { rate: number | null; total: number } = {
              rate: summary?.rate ?? null,
              total: cls.studentIds?.length || 0,
            };
            const rateNote =
              stats.rate !== null
                ? `${ATTENDANCE_RATE_HINT}. Tính trong 30 ngày gần nhất.`
                : classSummary === null
                  ? "Đang tải tỉ lệ chuyên cần..."
                  : summary
                    ? "Chưa có buổi học nào trong 30 ngày gần nhất."
                    : "Chưa có số liệu chuyên cần cho lớp này.";
            const barColor =
              stats.rate === null || stats.rate >= 90 ? undefined : stats.rate >= 70 ? "#d97706" : "#dc2626";

            return (
              <Card key={cls._id} className="flex flex-wrap items-center gap-x-6 gap-y-3 p-4">
                <div className="flex min-w-0 flex-[1_1_260px] items-start gap-3">
                  <SubjectTile subject={cls.subject || cls.name} />
                  <div className="min-w-0 flex-1">
                    <h3 className="wrap-break-word font-bold text-gray-900">{cls.name}</h3>
                    <p className="text-[13px] text-gray-600">
                      GV: {cls.teacher?.name || "Chưa phân công"} • Cơ sở: {cls.branch?.name || "—"}
                    </p>
                    <div className="mt-2 max-w-sm" title={ATTENDANCE_RATE_HINT}>
                      <p className="flex items-end justify-between text-[13px] text-gray-600">
                        Tỷ lệ chuyên cần
                        <span className="font-bold tabular-nums text-gray-900">{formatAttendanceRate(stats.rate)}</span>
                      </p>
                      <ProgressBar percent={stats.rate ?? 0} color={barColor} />
                      <p className="mt-1 text-xs text-gray-600">{rateNote}</p>
                    </div>
                  </div>
                </div>

                <dl className="flex gap-6 text-sm">
                  <div>
                    <dt className="text-[13px] text-gray-600">Sĩ số</dt>
                    <dd className="text-lg font-extrabold tabular-nums text-gray-900">{stats.total}</dd>
                  </div>
                  <div>
                    <dt className="text-[13px] text-gray-600">Vắng hôm nay</dt>
                    <dd
                      className={`text-lg font-extrabold tabular-nums ${absentToday[cls._id] ? "text-red-600" : "text-gray-900"}`}
                      title={
                        absentToday[cls._id] === undefined ? "Hôm nay lớp chưa có buổi học nào kết thúc" : undefined
                      }
                    >
                      {absentToday[cls._id] ?? "—"}
                    </dd>
                  </div>
                </dl>

                <Button
                  variant="outline"
                  className="min-h-10"
                  aria-label={`Điểm danh ${cls.name}`}
                  onClick={() => setSelectedClassDetail(cls)}
                >
                  <UserCheck className="h-4 w-4" aria-hidden /> Điểm danh
                </Button>
              </Card>
            );
          })
        )}
      </div>

      {selectedClassDetail && (
        <AttendanceDetailModal
          classData={selectedClassDetail}
          date={selectedDate}
          onClose={() => setSelectedClassDetail(null)}
          onExport={() => setExportTarget({ classes: [selectedClassDetail] })}
        />
      )}

      {exportTarget && (
        <ExportAttendanceDialog
          classes={exportTarget.classes.map((c) => ({ _id: c._id, name: c.name }))}
          onClose={() => setExportTarget(null)}
        />
      )}
    </div>
  );
}
