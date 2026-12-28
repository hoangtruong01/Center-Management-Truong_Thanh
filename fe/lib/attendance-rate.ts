/**
 * Tỉ lệ chuyên cần theo GET /attendance/statistics.
 * BE trả { present, absent, late, excused, total, rate }, rate = (present + late) / total × 100, làm tròn.
 * Buổi có phép vẫn tính ở mẫu số. BE trả rate 0 khi chưa có buổi nào, nên web coi
 * total = 0 hoặc lỗi tải là "chưa có số" (rate = null) và hiện "—" thay vì 0%.
 */

import { decimal } from "@/lib/decimal";

export const ATTENDANCE_RATE_HINT = "Đi muộn vẫn tính là có mặt";

export interface AttendanceStats {
  present: number;
  absent: number;
  late: number;
  excused: number;
  total: number;
  /** null = chưa có số (chưa có buổi nào hoặc không tải được). */
  rate: number | null;
}

export const EMPTY_ATTENDANCE_STATS: AttendanceStats = {
  present: 0,
  absent: 0,
  late: 0,
  excused: 0,
  total: 0,
  rate: null,
};

const count = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : 0);

/** Chuẩn hoá response BE; dữ liệu lạ hoặc thiếu thì về EMPTY_ATTENDANCE_STATS. */
export function normalizeAttendanceStats(raw: unknown): AttendanceStats {
  if (!raw || typeof raw !== "object") return EMPTY_ATTENDANCE_STATS;
  const r = raw as Record<string, unknown>;
  const total = count(r.total);
  const rate = typeof r.rate === "number" && Number.isFinite(r.rate) ? r.rate : null;
  return {
    present: count(r.present),
    absent: count(r.absent),
    late: count(r.late),
    excused: count(r.excused),
    total,
    rate: total > 0 ? rate : null,
  };
}

/** "92%", "81,5%" hoặc "—" khi chưa có số. */
export function formatAttendanceRate(rate: number | null | undefined): string {
  return typeof rate === "number" && Number.isFinite(rate) ? `${decimal(rate)}%` : "—";
}
