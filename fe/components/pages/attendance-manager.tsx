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
import { AlertCircle, Phone, CheckCircle2, XCircle, Clock, UserCheck, CircleDashed, FileSpreadsheet } from "lucide-react";
import { toLocalDateString } from "@/lib/date";
import { Tag } from "@/components/overview/overview-ui";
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
    <div className="space-y-8 pb-20">
      {/* Smart Alert Section */}
      {alerts && alerts.total > 0 && (
        <Card className="overflow-hidden border border-red-200 bg-red-50">
          <div className="bg-red-600 px-6 py-3 flex items-center gap-2 text-white">
            <AlertCircle size={20} />
            <h3 className="font-bold uppercase tracking-wider text-sm">Danh sách ưu tiên cần gọi điện ngay ({alerts.total})</h3>
          </div>
          <div className="p-6 grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
            {alerts.items.slice(0, 6).map((alert) => (
              <div key={`${alert.classId}-${alert.studentId}`} className="bg-white p-4 rounded-2xl border border-red-100 flex items-center justify-between gap-3 shadow-xs">
                <div className="flex items-center gap-3 min-w-0">
                  <div className="w-10 h-10 shrink-0 rounded-full bg-red-100 flex items-center justify-center text-red-600 font-bold">
                    {alert.studentName.charAt(0) || "?"}
                  </div>
                  <div className="min-w-0">
                    <p className="font-bold text-gray-900 text-sm leading-tight truncate">{alert.studentName || "—"}</p>
                    <p className="text-gray-500 text-[11px] truncate">Lớp {alert.className}</p>
                    <p className="text-red-600 text-[11px] font-bold">{describeAlert(alert)}</p>
                  </div>
                </div>
                {/* Chỉ admin nhận SĐT phụ huynh từ BE. */}
                {alert.parentPhone ? (
                  <a
                    href={`tel:${alert.parentPhone}`}
                    title={`Gọi phụ huynh: ${alert.parentPhone}`}
                    aria-label={`Gọi phụ huynh của ${alert.studentName}`}
                    className="shrink-0 text-emerald-600 hover:bg-emerald-50 rounded-full h-10 w-10 flex items-center justify-center"
                  >
                    <Phone size={18} fill="currentColor" />
                  </a>
                ) : null}
              </div>
            ))}
          </div>
          <p className="px-6 pb-4 -mt-2 text-xs text-gray-500">
            {alerts.total > 6 ? `Và ${alerts.total - 6} học sinh khác. ` : ""}
            Tính trong {alerts.windowDays} ngày gần nhất: vắng từ {alerts.thresholds.consecutiveAbsences} buổi liên tiếp, hoặc nghỉ từ {alerts.thresholds.absentRatePercent}% số buổi. Buổi chưa điểm danh tính là vắng.
          </p>
        </Card>
      )}

      {/* Main Stats Row */}
      <div className="grid grid-cols-1 md:grid-cols-4 gap-6">
        {[
          { label: "Tổng lớp học", value: classes.length, icon: "🏫", color: "blue" },
          { label: "HS Nguy cơ", value: alerts ? alerts.total : "—", icon: "🚨", color: "red" },
          { label: "Số lượng HS", value: new Set(classes.flatMap((c) => c.studentIds ?? [])).size, icon: "👥", color: "emerald" },
          { label: "Buổi học/Tuần", value: classes.reduce((acc, c) => acc + (c.schedule?.length || 0), 0), icon: "📅", color: "purple" },
        ].map((stat, i) => (
          <Card key={i} className="p-6">
            <div className="flex items-center gap-4">
              <div className={`w-14 h-14 rounded-2xl bg-${stat.color}-100 flex items-center justify-center text-2xl`}>{stat.icon}</div>
              <div>
                <p className="text-sm font-medium text-gray-500">{stat.label}</p>
                <p className={`text-2xl font-black text-${stat.color}-600`}>{stat.value}</p>
              </div>
            </div>
          </Card>
        ))}
      </div>

      {/* Filters & Search */}
      <div className="flex flex-col md:flex-row gap-4 items-center bg-white p-6 rounded-[20px]">
          <div className="flex items-center gap-3 bg-gray-50 px-4 py-2 rounded-2xl border border-gray-100 w-full md:w-auto">
            <span className="text-gray-500"><Clock size={18} /></span>
            <input 
              type="date"
              aria-label="Ngày điểm danh"
              className="bg-transparent border-none text-sm font-bold focus:ring-0" 
              value={selectedDate}
              onChange={(e) => setSelectedDate(e.target.value)}
            />
          </div>
          
          <select 
            aria-label="Lọc theo cơ sở"
            className="w-full md:w-48 bg-gray-50 border-gray-100 rounded-2xl text-sm font-bold px-4 h-[42px] focus:ring-emerald-500"
            value={selectedBranchFilter}
            onChange={(e) => setSelectedBranchFilter(e.target.value)}
          >
            <option value="">Tất cả cơ sở</option>
            {branches.map(b => <option key={b._id} value={b._id}>{b.name}</option>)}
          </select>

          <div className="flex-1 w-full relative">
            <input
              type="text"
              aria-label="Tìm lớp hoặc giáo viên"
              placeholder="Tìm lớp hoặc giáo viên..."
              className="w-full bg-gray-50 border-gray-100 rounded-2xl pl-10 text-sm font-medium h-[42px] focus:ring-emerald-500"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
            />
            <span className="absolute left-3.5 top-1/2 -translate-y-1/2 text-gray-500">🔍</span>
          </div>

          <Button
            variant="outline"
            onClick={() => setExportTarget({ classes: filteredClasses })}
            className="w-full md:w-auto rounded-2xl h-10.5 border-emerald-200 text-emerald-700 hover:bg-emerald-50 font-bold"
          >
            <FileSpreadsheet className="mr-2" size={18} /> Xuất Excel
          </Button>
      </div>

      {/* Class List */}
      <div className="grid grid-cols-1 gap-4">
        {filteredClasses.length === 0 ? (
          <div className="text-center py-20 bg-white rounded-[20px]">
            <p className="text-gray-500 font-medium italic">Không tìm thấy lớp học nào phù hợp</p>
          </div>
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
            const statusColor =
              stats.rate === null
                ? "gray"
                : stats.rate >= 90
                  ? "emerald"
                  : stats.rate >= 70
                    ? "amber"
                    : "red";

            return (
              <Card key={cls._id} className="group overflow-hidden">
                <div className="flex flex-col lg:flex-row items-center p-6 gap-6">
                  <div className={`w-16 h-16 rounded-2xl bg-${statusColor}-100 flex items-center justify-center text-2xl shadow-xs group-hover:scale-110 transition-transform`}>
                    🏫
                  </div>
                  
                  <div className="flex-1 text-center lg:text-left">
                    <h3 className="text-xl font-black text-gray-900 group-hover:text-emerald-600 transition-colors">{cls.name}</h3>
                    <p className="text-sm text-gray-500 font-medium">GV: {(cls as any).teacher?.name || "Chưa phân công"} • Cơ sở: {(cls as any).branch?.name || "—"}</p>
                    
                    <div
                      className="mt-3 w-full max-w-sm mx-auto lg:mx-0"
                      title={ATTENDANCE_RATE_HINT}
                    >
                      <div className="flex justify-between items-end mb-1.5">
                        <span className="text-[10px] uppercase font-black text-gray-500 tracking-widest">Tỷ lệ chuyên cần</span>
                        <span className={`text-xs font-black text-${statusColor}-700`}>
                          {formatAttendanceRate(stats.rate)}
                        </span>
                      </div>
                      <div className="h-2 w-full bg-gray-100 rounded-full overflow-hidden border border-gray-50">
                        <div
                          className={`h-full bg-${statusColor}-500 rounded-full transition-all duration-1000 ease-out shadow-sm`}
                          style={{ width: `${stats.rate ?? 0}%` }}
                        ></div>
                      </div>
                      <p className="mt-1 text-[10px] text-gray-500">{rateNote}</p>
                    </div>
                  </div>

                  <div className="flex items-center gap-8 px-6 border-x border-gray-50 hidden xl:flex">
                    <div className="text-center">
                      <p className="text-[10px] text-gray-500 font-bold uppercase">Sĩ số</p>
                      <p className="text-lg font-black text-gray-900">{stats.total}</p>
                    </div>
                    <div className="text-center">
                      <p className="text-[10px] text-gray-500 font-bold uppercase">Vắng hôm nay</p>
                      <p
                        className={`text-lg font-black ${absentToday[cls._id] ? "text-red-600" : "text-gray-900"}`}
                        title={
                          absentToday[cls._id] === undefined
                            ? "Hôm nay lớp chưa có buổi học nào kết thúc"
                            : undefined
                        }
                      >
                        {absentToday[cls._id] ?? "—"}
                      </p>
                    </div>
                  </div>

                  <div className="flex flex-col sm:flex-row gap-3 w-full lg:w-auto">
                    <Button 
                      onClick={() => setSelectedClassDetail(cls)}
                      className="rounded-2xl px-6 h-12 bg-white border-2 border-gray-100 hover:border-emerald-500 hover:bg-emerald-50 text-emerald-700 font-bold shadow-xs transition-all"
                    >
                      <UserCheck className="mr-2" size={18} /> Điểm danh
                    </Button>
                  </div>
                </div>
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
