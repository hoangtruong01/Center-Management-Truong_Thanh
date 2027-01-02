import { useEffect, useState } from "react";
import api from "@/lib/api";
import { DEFAULT_RULES, type AttendanceRules } from "./marking-time";

// The same for every teacher: asked once while the app is open
let known: AttendanceRules | null = null;

/** What is known without asking the server. */
export const attendanceRules = (): AttendanceRules => known ?? DEFAULT_RULES;

export function useAttendanceRules(enabled: boolean): AttendanceRules {
  const [rules, setRules] = useState(attendanceRules);
  useEffect(() => {
    if (!enabled || known) return;
    let gone = false;
    api
      .get<AttendanceRules>("/attendance/rules")
      .then(({ data }) => {
        const minutes = [data?.firstWindowMinutes, data?.reopenBeforeEndMinutes, data?.closeAfterEndMinutes];
        if (!minutes.every(Number.isFinite)) return;
        known = data;
        if (!gone) setRules(data);
      })
      .catch(() => {});
    return () => {
      gone = true;
    };
  }, [enabled]);
  return rules;
}
