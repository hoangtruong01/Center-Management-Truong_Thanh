import { useEffect, useRef, useState } from "react";
import { StyleSheet, View } from "react-native";
import Animated, {
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withTiming,
} from "react-native-reanimated";
import { SLIDE } from "@/lib/theme/motion";

interface TabPillProps {
  /** Place of the chosen tab; -1 when the open screen has no tab. */
  index: number;
  count: number;
  color: string;
  top: number;
  height: number;
}

/** Background of the chosen tab: it slides to the next one. */
export function TabPill({ index, count, color, top, height }: TabPillProps) {
  const [barWidth, setBarWidth] = useState(0);
  const reducedMotion = useReducedMotion();
  const x = useSharedValue(0);
  const placed = useRef(false);
  const cell = barWidth / count;
  const shown = index >= 0 && cell > 0;

  useEffect(() => {
    if (!shown) {
      placed.current = false;
      return;
    }
    const target = index * cell;
    // The first time, and after a screen without a tab, it is simply there.
    x.set(placed.current && !reducedMotion ? withTiming(target, SLIDE) : target);
    placed.current = true;
  }, [shown, index, cell, reducedMotion, x]);

  const slide = useAnimatedStyle(() => ({ transform: [{ translateX: x.get() }] }));

  return (
    <View
      style={StyleSheet.absoluteFill}
      onLayout={(e) => setBarWidth(e.nativeEvent.layout.width)}
    >
      {shown && (
        <Animated.View style={[styles.cell, { top, height, width: cell }, slide]}>
          <View style={[styles.pill, { backgroundColor: color }]} />
        </Animated.View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  cell: { position: "absolute", left: 0, paddingHorizontal: 2 },
  pill: { flex: 1, borderRadius: 16 },
});
