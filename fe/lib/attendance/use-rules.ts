import { useEffect, useState } from "react";
import api from "@/lib/api";
import { logWarn } from "@/lib/log";
import { DEFAULT_MARKING_RULES, type MarkingRules } from "@/lib/schedule/class-time";

// Mọi giáo viên dùng chung một mốc: hỏi một lần cho tới khi tải lại trang.
let known: MarkingRules | null = null;

const NAMES = Object.keys(DEFAULT_MARKING_RULES) as (keyof MarkingRules)[];

/** GET /attendance/rules. Chưa tải xong, tải lỗi hoặc server chưa có mốc thì theo mốc mặc định. */
export function useMarkingRules(): MarkingRules {
  const [rules, setRules] = useState(known ?? DEFAULT_MARKING_RULES);

  useEffect(() => {
    if (known) return;
    let ignore = false;
    api.get<Partial<MarkingRules> | null>("/attendance/rules").then(
      ({ data }) => {
        if (!data || !NAMES.every((name) => Number.isInteger(data[name]) && data[name]! >= 0)) return;
        known = data as MarkingRules;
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
