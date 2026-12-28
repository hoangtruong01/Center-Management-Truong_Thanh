import { useCallback, useRef, useState } from "react";
import { router, useFocusEffect } from "expo-router";
import { localDateKey } from "@/lib/schedule/cancelled-slots";
import { fetchDayLeaves, type DayLeave } from "./attendance";

/**
 * Leave requests of the open attendance sheet. `openLeave` hides the sheet (it
 * would cover the request) and brings it back, marks kept, once the teacher returns.
 */
export function useSheetLeaves(classId: string | null, date: Date, sheet: { hide: () => void; show: (leaves: DayLeave[] | null) => void }) {
  const [failed, setFailed] = useState(false);
  const away = useRef(false);
  const latest = useRef(sheet);
  latest.current = sheet;

  const loadLeaves = useCallback(async (ofClass: string, day: Date) => {
    const leaves = await fetchDayLeaves(ofClass, localDateKey(day));
    setFailed(!leaves);
    return leaves;
  }, []);

  const openLeave = (id: string) => {
    away.current = true;
    latest.current.hide();
    router.push({ pathname: "/leave/[id]", params: { id } });
  };

  useFocusEffect(
    useCallback(() => {
      if (!away.current || !classId) return;
      away.current = false;
      void loadLeaves(classId, date).then((leaves) => latest.current.show(leaves));
    }, [classId, date, loadLeaves]),
  );

  return { failed, setFailed, loadLeaves, openLeave };
}
