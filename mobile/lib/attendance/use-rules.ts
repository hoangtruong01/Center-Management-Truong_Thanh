import { useEffect, useState } from "react";
import api from "@/lib/api";
import type { AttendanceRules } from "./marking-time";

// The same for every teacher: asked once while the app is open
let known: AttendanceRules | null = null;

/** null until the server answers; stays null with a server that has no rules. */
export function useAttendanceRules(enabled: boolean): AttendanceRules | null {
  const [rules, setRules] = useState(known);
  useEffect(() => {
    if (!enabled || known) return;
    let gone = false;
    api
      .get<AttendanceRules>("/attendance/rules")
      .then(({ data }) => {
        if (![data?.editDays, data?.graceMinutes].every(Number.isFinite)) return;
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
