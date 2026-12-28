import { useCallback, useEffect, useRef, useState } from "react";
import { AppState } from "react-native";
import { useFocusEffect } from "expo-router";
import { vnClock } from "./vn-clock";

/** Vietnam clock, moved forward every minute and when the app comes back to the front. */
export function useNow(): Date {
  const [now, setNow] = useState(() => vnClock(new Date()));
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout>;
    const tick = () => {
      clearTimeout(timer);
      const real = new Date();
      setNow(vnClock(real));
      timer = setTimeout(tick, 60_000 - (real.getTime() % 60_000));
    };
    tick();
    const sub = AppState.addEventListener("change", (s) => s === "active" && tick());
    return () => {
      clearTimeout(timer);
      sub.remove();
    };
  }, []);
  return now;
}

/** Runs when the user comes back to the screen, not the first time it opens. */
export function useOnReturn(run: () => void) {
  const latest = useRef(run);
  latest.current = run;
  const opened = useRef(false);
  useFocusEffect(
    useCallback(() => {
      if (opened.current) latest.current();
      opened.current = true;
    }, []),
  );
}
