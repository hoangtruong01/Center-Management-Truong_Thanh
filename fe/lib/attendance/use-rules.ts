import { useEffect, useState } from "react";
import api from "@/lib/api";
import { logWarn } from "@/lib/log";

/** GET /attendance/rules */
export interface AttendanceRules {
  /** Buổi xong bao nhiêu phút mà chưa điểm danh đủ thì nhắc giáo viên. */
  remindMinutes: number;
  /** Buổi xong bao nhiêu phút thì em chưa điểm danh bị ghi vắng. */
  graceMinutes: number;
  /** Giáo viên sửa được tới hết ngày thứ mấy sau ngày học. */
  editDays: number;
}

// Mọi giáo viên dùng chung một mốc: hỏi một lần cho tới khi tải lại trang.
let known: AttendanceRules | null = null;

/** null khi chưa tải xong, tải lỗi hoặc server chưa có API này. */
export function useAttendanceRules(): AttendanceRules | null {
  const [rules, setRules] = useState(known);

  useEffect(() => {
    if (known) return;
    let ignore = false;
    api.get<Partial<AttendanceRules> | null>("/attendance/rules").then(
      ({ data }) => {
        if (!Number.isInteger(data?.editDays) || data!.editDays! < 0) return;
        known = data as AttendanceRules;
        if (!ignore) setRules(known);
      },
      (err: unknown) => logWarn("Không tải được các mốc điểm danh:", err),
    );
    return () => {
      ignore = true;
    };
  }, []);

  return rules;
}
