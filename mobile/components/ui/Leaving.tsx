/** A row that has been dealt with slides out of its list, the others move up. */
import { useCallback, useState, type ReactNode } from "react";
import { StyleSheet } from "react-native";
import Animated, { LinearTransition, useAnimatedStyle, withTiming } from "react-native-reanimated";
import { LEAVE } from "@/lib/theme/motion";

/** For Animated.FlatList `itemLayoutAnimation`: the rows below close the gap. */
export const closeGap = LinearTransition.duration(LEAVE.duration);

export function LeavingRow({ out, children }: { out: boolean; children: ReactNode }) {
  const moving = useAnimatedStyle(() => ({
    opacity: withTiming(out ? 0 : 1, LEAVE),
    transform: [{ translateX: withTiming(out ? -80 : 0, LEAVE) }],
  }));
  return <Animated.View style={[moving, out && styles.out]}>{children}</Animated.View>;
}

/**
 * Keeps the row as it was for the time it needs to slide out: the list itself
 * already holds the new status, and its filter would drop the row at once.
 */
export function useLeaving<T extends { _id: string }>() {
  const [old, setOld] = useState<Record<string, T>>({});

  const leave = useCallback((rows: T[]) => {
    setOld((now) => ({ ...now, ...Object.fromEntries(rows.map((r) => [r._id, r])) }));
    setTimeout(() => {
      setOld((now) => Object.fromEntries(Object.entries(now).filter(([id]) => !rows.some((r) => r._id === id))));
    }, LEAVE.duration);
  }, []);
  const show = useCallback((rows: T[]) => rows.map((r) => old[r._id] ?? r), [old]);
  const isLeaving = useCallback((id: string) => id in old, [old]);

  return { leave, show, isLeaving };
}

const styles = StyleSheet.create({ out: { pointerEvents: "none" } });
