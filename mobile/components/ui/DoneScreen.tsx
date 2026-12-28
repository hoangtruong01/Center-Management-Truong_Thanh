import { useEffect, useRef } from "react";
import { AccessibilityInfo, Platform, ScrollView, StyleSheet, Text, View } from "react-native";
import Animated, {
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withTiming,
  type SharedValue,
} from "react-native-reanimated";
import { SafeAreaView } from "react-native-safe-area-context";
import type { DoneAction } from "@/lib/stores/done-store";
import { colors } from "@/lib/theme/colors";
import { FINISH } from "@/lib/theme/motion";
import { Button } from "./Button";
import { DuoIcon } from "./icons";

const RING = 176;
const PAPERS = [
  { x: -84, y: -46, turn: -40, color: colors.sun },
  { x: -52, y: -86, turn: 25, color: colors.brand },
  { x: 0, y: -104, turn: -15, color: colors.green },
  { x: 54, y: -84, turn: 50, color: colors.violet },
  { x: 86, y: -44, turn: 15, color: colors.brand },
];

interface DoneScreenProps {
  title: string;
  text?: string;
  actions: DoneAction[];
  /** Late work: the cap stays on, no confetti. */
  quiet?: boolean;
  /** Shown again, not just finished: drawn at once. */
  still?: boolean;
}

/** Something is finished: orange bow, cap, one line and what to do next. Touches work from the start. */
export function DoneScreen({ title, text, actions, quiet, still }: DoneScreenProps) {
  const reducedMotion = useReducedMotion();
  const drawn = useSharedValue(still || reducedMotion ? 1 : 0);
  const heading = useRef<Text>(null);

  useEffect(() => {
    if (!still && !reducedMotion) drawn.set(withTiming(1, FINISH));
    if (heading.current && Platform.OS !== "web") AccessibilityInfo.sendAccessibilityEvent(heading.current, "focus");
  }, [drawn, still, reducedMotion]);

  const bow = useAnimatedStyle(() => ({ transform: [{ rotate: `${(Math.min(1, drawn.get() * 1.3) - 1) * 180}deg` }] }));
  const cap = useAnimatedStyle(() => {
    const t = Math.min(1, Math.max(0, (drawn.get() - 0.15) / 0.6));
    // A small jump over its place
    const jump = quiet ? 0 : Math.sin(t * Math.PI) * -18;
    return { opacity: t, transform: [{ translateY: (1 - t) * 30 + jump }, { scale: 0.7 + 0.3 * t }] };
  });

  return (
    <SafeAreaView style={styles.screen}>
      <ScrollView contentContainerStyle={styles.content}>
        <View style={styles.badge} aria-hidden importantForAccessibility="no-hide-descendants">
          <View style={styles.half}>
            <Animated.View style={[styles.turning, bow]}>
              <View style={styles.half}>
                <View style={styles.ring} />
              </View>
            </Animated.View>
          </View>
          {!quiet && !still && !reducedMotion && PAPERS.map((p) => <Paper key={`${p.x}`} {...p} drawn={drawn} />)}
          <Animated.View style={[styles.cap, cap]}>
            <DuoIcon name="school" size={96} color={colors.brandDark} />
          </Animated.View>
        </View>
        <Text ref={heading} style={styles.title} accessibilityRole="header">
          {title}
        </Text>
        {!!text && <Text style={styles.text}>{text}</Text>}
        <View style={styles.actions}>
          {actions.map((a, i) => (
            <Button key={a.label} title={a.label} variant={i ? "outline" : "primary"} onPress={() => a.onPress?.()} />
          ))}
        </View>
      </ScrollView>
    </SafeAreaView>
  );
}

function Paper({ x, y, turn, color, drawn }: (typeof PAPERS)[number] & { drawn: SharedValue<number> }) {
  const fly = useAnimatedStyle(() => {
    const t = Math.min(1, Math.max(0, (drawn.get() - 0.12) / 0.88));
    return {
      opacity: t === 0 ? 0 : Math.min(1, (1 - t) * 2.5),
      transform: [{ translateX: x * t }, { translateY: y * t }, { rotate: `${turn * t}deg` }],
    };
  });
  return <Animated.View style={[styles.paper, { backgroundColor: color }, fly]} />;
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.white },
  content: { flexGrow: 1, alignItems: "center", justifyContent: "center", padding: 28 },
  badge: { width: RING, height: 140, alignItems: "center", marginBottom: 16 },
  /** Upper half of the ring; what turns in from below stays hidden. */
  half: { position: "absolute", top: 0, width: RING, height: RING / 2, overflow: "hidden" },
  turning: { width: RING, height: RING },
  ring: { width: RING, height: RING, borderRadius: RING / 2, borderWidth: 13, borderColor: colors.sun },
  cap: { position: "absolute", top: 38 },
  paper: { position: "absolute", top: 76, width: 12, height: 16, borderRadius: 3 },
  title: { fontSize: 26, lineHeight: 34, fontWeight: "800", color: colors.ink, textAlign: "center" },
  text: { marginTop: 8, maxWidth: 320, fontSize: 15, lineHeight: 22, color: colors.muted, textAlign: "center" },
  actions: { alignSelf: "stretch", maxWidth: 360, gap: 12, marginTop: 28 },
});
