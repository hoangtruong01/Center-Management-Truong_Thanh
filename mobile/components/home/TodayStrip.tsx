import { useEffect, useRef, useState } from "react";
import { ScrollView, StyleSheet, Text, useWindowDimensions, View } from "react-native";
import Animated, {
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withTiming,
  type SharedValue,
} from "react-native-reanimated";
import { Ionicons } from "@expo/vector-icons";
import { PressScale } from "@/components/ui/PressScale";
import { getSubjectStyle } from "@/lib/constants/subjects";
import { blockName, frameOf, hhmm, phaseOf, placeIn, stripRows, sunIn, type StripGroup, type StripItem } from "@/lib/home/today";
import { colors } from "@/lib/theme/colors";
import { OPENING } from "@/lib/theme/motion";
import { Failed } from "./HomeCard";

const HOUR_MIN_WIDTH = 42;
const ARC_HEIGHT = 34;
const DOTS = Array.from({ length: 33 }, (_, i) => i / 32);
/** Height of the arc over its foot. */
const arcAt = (x: number) => {
  "worklet";
  return 4 * x * (1 - x) * (ARC_HEIGHT - 8);
};

/** The opening plays once per launch of the app. */
let played = false;

interface TodayStripProps {
  title: string;
  /** null: still loading, or could not be loaded. */
  groups: StripGroup[] | null;
  /** The lesson that comes next. */
  line: string;
  /** Instead of the strip, when there is no lesson today. */
  empty: string;
  /** Minutes since midnight in Vietnam. */
  now: number;
  failed: boolean;
  onRetry: () => void;
  /** Opens the schedule: today, or the day of the nearest lesson when there is none. */
  onOpen: () => void;
}

export function TodayStrip({ title, groups, line, empty, now, failed, onRetry, onOpen }: TodayStripProps) {
  const none = !!groups && groups.every((g) => g.items.length === 0);
  return (
    <View style={styles.card}>
      <Text style={styles.title} accessibilityRole="header">
        {title}
      </Text>
      {!groups ? (
        failed ? <Failed onRetry={onRetry} /> : <View style={styles.bone} accessible accessibilityLabel="Đang tải lịch hôm nay" />
      ) : none ? (
        <PressScale onPress={onOpen} style={styles.none}>
          <Text style={styles.line}>{empty}</Text>
        </PressScale>
      ) : (
        <>
          <Text style={styles.line}>{line}</Text>
          <Strip groups={groups} now={now} onOpen={onOpen} />
        </>
      )}
    </View>
  );
}

function Strip({ groups, now, onOpen }: { groups: StripGroup[]; now: number; onOpen: () => void }) {
  const [room, setRoom] = useState(0);
  const { fontScale } = useWindowDimensions();
  const reducedMotion = useReducedMotion();
  const opened = useSharedValue(played || reducedMotion ? 1 : 0);
  const scroller = useRef<ScrollView>(null);

  const items = groups.flatMap((g) => g.items);
  const frame = frameOf(items);
  const hours = frame.to - frame.from;
  const width = Math.max(room, hours * HOUR_MIN_WIDTH * Math.max(1, fontScale));
  const sun = sunIn(frame, now);
  const { rows, more } = stripRows(groups);
  const running = items.some((l) => phaseOf(l, now) === "now");
  const tagged = items.some((l) => l.tag);
  const rowHeight = Math.round((tagged ? 62 : 46) * Math.max(1, fontScale));
  const step = (width / hours) * 1 < 44 * fontScale ? 2 : 1;

  useEffect(() => {
    if (!room || played) return;
    played = true;
    opened.set(reducedMotion ? 1 : withTiming(1, OPENING));
  }, [room, reducedMotion, opened]);

  // A long day is wider than the phone: start at the present hour
  useEffect(() => {
    if (room && width > room) scroller.current?.scrollTo({ x: Math.max(0, sun.at * width - room / 2), animated: false });
    // Only when the day or the phone's width changes, not every minute
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [room, width]);

  return (
    <View onLayout={(e) => setRoom(e.nativeEvent.layout.width)}>
      <ScrollView ref={scroller} horizontal showsHorizontalScrollIndicator={false} scrollEnabled={width > room}>
        {room > 0 && (
          <View style={{ width }}>
            <Arc at={sun.at} text={sun.text} width={width} opened={opened} />
            <View accessibilityRole="list">
              {rows.map((row, r) => (
                <View key={r}>
                  {!!row.name && <Text style={styles.rowName}>{row.name}</Text>}
                  {row.items.length ? (
                    <View style={{ height: rowHeight, marginBottom: 6 }}>
                      {row.items.map((item, i) => (
                        <Lesson
                          key={item.key}
                          item={item}
                          now={now}
                          left={placeIn(frame, item.from) * width}
                          right={placeIn(frame, item.to) * width}
                          turn={Math.min(5, r + i)}
                          opened={opened}
                          onPress={onOpen}
                        />
                      ))}
                    </View>
                  ) : (
                    <Text style={styles.noLesson}>Không có buổi học</Text>
                  )}
                </View>
              ))}
              {!running && sun.text && <View style={[styles.now, { left: sun.at * width - 1 }]} aria-hidden />}
            </View>
            <View style={styles.ticks} aria-hidden>
              {Array.from({ length: Math.floor(hours / step) + 1 }, (_, i) => frame.from + i * step).map((h) => {
                const at = (h - frame.from) / hours;
                return (
                  <Text
                    key={h}
                    style={[
                      styles.tick,
                      at > 0.95 ? { right: 0 } : at < 0.05 ? { left: 0 } : { left: at * width - 30, width: 60, textAlign: "center" },
                    ]}
                  >
                    {h}:00
                  </Text>
                );
              })}
            </View>
          </View>
        )}
      </ScrollView>
      {more && (
        <PressScale onPress={onOpen} style={styles.more}>
          <Text style={styles.moreText}>Xem đủ ở Lịch học</Text>
        </PressScale>
      )}
    </View>
  );
}

/** Path of the sun over the day. Only a drawing. */
function Arc({ at, text, width, opened }: { at: number; text: string | null; width: number; opened: SharedValue<number> }) {
  const run = width - SUN;
  const move = useAnimatedStyle(() => {
    const x = at * opened.get();
    return { transform: [{ translateX: x * run }, { translateY: -arcAt(x) }] };
  });
  return (
    <View style={styles.arc} aria-hidden importantForAccessibility="no-hide-descendants">
      {DOTS.map((x) => (
        <View
          key={x}
          style={[
            styles.arcDot,
            { left: SUN / 2 - 1.5 + x * run, bottom: SUN / 2 - 1.5 + arcAt(x) },
            x <= at && { backgroundColor: colors.sun },
          ]}
        />
      ))}
      <Animated.View style={[styles.sun, move]} />
      {text && (
        <Text
          style={[
            styles.sunText,
            { bottom: arcAt(at) - 1 },
            at < 0.8 ? { left: at * run + SUN + 5 } : { right: width - at * run + 5 },
          ]}
        >
          {text}
        </Text>
      )}
    </View>
  );
}

interface LessonProps {
  item: StripItem;
  now: number;
  left: number;
  right: number;
  /** Place in the order of appearing. */
  turn: number;
  opened: SharedValue<number>;
  onPress: () => void;
}

function Lesson({ item, now, left, right, turn, opened, onPress }: LessonProps) {
  const { fontScale } = useWindowDimensions();
  const phase = phaseOf(item, now);
  const { color, soft } = item.subject ? getSubjectStyle(item.subject) : { color: colors.brandDark, soft: colors.brandSoft };
  const quiet = phase === "past" || phase === "off";
  const appear = useAnimatedStyle(() => {
    const t = Math.min(1, Math.max(0, opened.get() * 2.2 - turn * 0.2));
    return { opacity: t, transform: [{ translateY: (1 - t) * 8 }] };
  });
  const ink = quiet ? colors.muted : color;
  return (
    <Animated.View style={[styles.lesson, { left, width: right - left }, appear]}>
      <PressScale
        onPress={onPress}
        accessibilityLabel={item.label}
        accessibilityHint="Mở lịch"
        style={[
          styles.block,
          { backgroundColor: quiet ? colors.graySoft : soft },
          phase === "now" && { borderColor: color },
        ]}
      >
        {phase === "now" && (
          <View
            style={[
              styles.done,
              { width: `${((now - item.from) / (item.to - item.from)) * 100}%`, backgroundColor: color },
            ]}
          />
        )}
        <Text style={[styles.lessonName, { color: ink }]} numberOfLines={1}>
          {blockName(item, (right - left - BLOCK_EDGES) / Math.max(1, fontScale))}
        </Text>
        <Text style={[styles.lessonTime, { color: ink }]} numberOfLines={1}>
          {hhmm(item.from)}
          {phase === "past" && <Ionicons name="checkmark" size={12} color={colors.green} />}
        </Text>
        {!!item.tag && (
          <Text style={[styles.lessonTag, { color: ink }]} numberOfLines={1}>
            {item.tag}
          </Text>
        )}
      </PressScale>
    </Animated.View>
  );
}

const SUN = 18;
/** Borders, padding and the gap to the next block. */
const BLOCK_EDGES = 17;

const styles = StyleSheet.create({
  card: {
    backgroundColor: colors.white,
    borderRadius: 22,
    padding: 14,
    paddingBottom: 12,
    shadowColor: "#000",
    shadowOffset: { width: 0, height: 6 },
    shadowOpacity: 0.1,
    shadowRadius: 18,
    elevation: 5,
  },
  title: { fontSize: 16, fontWeight: "800", color: colors.ink },
  line: { fontSize: 14, lineHeight: 20, color: colors.muted, marginTop: 2 },
  none: { minHeight: 44, justifyContent: "center" },
  bone: { height: 132, marginTop: 10, borderRadius: 14, backgroundColor: colors.graySoft },
  arc: { height: ARC_HEIGHT + SUN - 6, marginTop: 8, marginBottom: 6 },
  arcDot: { position: "absolute", width: 3, height: 3, borderRadius: 2, backgroundColor: colors.line },
  sun: {
    position: "absolute",
    left: 0,
    bottom: 0,
    width: SUN,
    height: SUN,
    borderRadius: SUN / 2,
    borderWidth: 3,
    borderColor: colors.sunSoft,
    backgroundColor: colors.sun,
  },
  sunText: { position: "absolute", fontSize: 12, lineHeight: 18, fontWeight: "800", color: colors.amber },
  rowName: { fontSize: 13, fontWeight: "700", color: colors.ink, marginBottom: 4 },
  noLesson: { fontSize: 13, color: colors.muted, marginBottom: 8 },
  lesson: { position: "absolute", top: 0, bottom: 0, paddingHorizontal: 1 },
  block: {
    flex: 1,
    justifyContent: "center",
    borderRadius: 12,
    borderWidth: 1.5,
    borderColor: "transparent",
    paddingHorizontal: 6,
    overflow: "hidden",
  },
  done: { position: "absolute", left: 0, top: 0, bottom: 0, opacity: 0.16 },
  lessonName: { fontSize: 13, lineHeight: 17, fontWeight: "700" },
  lessonTime: { fontSize: 12, lineHeight: 16 },
  lessonTag: { fontSize: 12, lineHeight: 16, fontWeight: "700" },
  now: { position: "absolute", top: 0, bottom: 0, width: 2, borderRadius: 1, backgroundColor: colors.sun },
  ticks: { height: 20 },
  tick: { position: "absolute", fontSize: 12, lineHeight: 18, color: colors.muted },
  more: { minHeight: 44, justifyContent: "center" },
  moreText: { fontSize: 14, fontWeight: "700", color: colors.brandDark },
});
