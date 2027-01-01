"use client";

import { useState, useEffect, useMemo } from "react";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import {
  describeAlert,
  fetchAttendanceAlerts,
  fetchClassAttendanceSummary,
  type AttendanceAlertsResponse,
  type ClassAttendanceSummary,
} from "@/lib/services/attendance-insights";
import { useClassesStore, type Class } from "@/lib/stores/classes-store";
import { useBranchesStore } from "@/lib/stores/branches-store";
import { FileSpreadsheet, Phone, UserCheck, TriangleAlert } from "lucide-react";
import { toLocalDateString } from "@/lib/date";
import { BranchFilter, FILTER_SELECT, SearchBox } from "@/components/admin/filters";
import { ProgressBar, StatStrip } from "@/components/overview/overview-ui";
import { Icon, IconTile, SubjectTile } from "@/components/ui/icon";
import AttendanceDetailDialog from "@/components/admin/attendance/attendance-detail-dialog";
import ExportAttendanceDialog from "@/components/reports/export-attendance-dialog";
import { ATTENDANCE_RATE_HINT, formatAttendanceRate } from "@/lib/attendance-rate";
import { logError } from "@/lib/log";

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
  /** Đổi khi admin vừa sửa điểm danh, để số liệu ở màn này tải lại. */
  const [marksVersion, setMarksVersion] = useState(0);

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
  }, [selectedBranchFilter, marksVersion]);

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
        <AttendanceDetailDialog
          classData={selectedClassDetail}
          day={selectedDate}
          onChanged={() => setMarksVersion((n) => n + 1)}
          onClose={() => setSelectedClassDetail(null)}
          onExport={() => {
            setSelectedClassDetail(null);
            setExportTarget({ classes: [selectedClassDetail] });
          }}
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
