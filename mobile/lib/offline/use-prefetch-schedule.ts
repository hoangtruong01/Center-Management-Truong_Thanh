import { useEffect } from "react";
import { AppState } from "react-native";
import { useNetworkStatus } from "@/lib/network-status";
import { addDays, vnClock, vnWeekRange } from "@/lib/home/vn-clock";
import { loadStudentWeek } from "@/lib/schedule/student-weeks";
import { useAuthStore } from "@/lib/stores/auth-store";
import { useChildrenStore } from "@/lib/stores/children-store";

const EVERY_MS = 30 * 60 * 1000;
const WEEKS = 3; // this week and the next two: always covers the coming 14 days

const lastRun = new Map<string, number>();

/** Loads the coming weeks so the phone has a copy of them (saved by lib/api). */
async function prefetch(studentId: string) {
  if (Date.now() - (lastRun.get(studentId) ?? 0) < EVERY_MS) return;
  lastRun.set(studentId, Date.now());
  try {
    for (let i = 0; i < WEEKS; i++) {
      await loadStudentWeek(studentId, vnWeekRange(addDays(vnClock(new Date()), i * 7)));
    }
  } catch {
    lastRun.delete(studentId); // try again next time
  }
}

/** Mounted once in the tabs. Student: self. Parent: the selected child. */
export function usePrefetchSchedule() {
  const user = useAuthStore((s) => s.user);
  const childId = useChildrenStore((s) => s.selectedChild?._id);
  const offline = useNetworkStatus((s) => s.offline);
  const studentId =
    user?.role === "student" ? user._id : user?.role === "parent" ? childId : undefined;

  useEffect(() => {
    if (!studentId || offline) return;
    // After the first screen has loaded its own data
    const timer = setTimeout(() => prefetch(studentId), 3000);
    const sub = AppState.addEventListener("change", (s) => {
      if (s === "active") prefetch(studentId);
    });
    return () => {
      clearTimeout(timer);
      sub.remove();
    };
  }, [studentId, offline]);
}
