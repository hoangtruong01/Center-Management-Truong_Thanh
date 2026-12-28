/** Blocks the home screen already had, under the new cards. */
import { useCallback, useEffect, useRef, useState } from "react";
import { StyleSheet, Text, View } from "react-native";
import { router } from "expo-router";
import { Ionicons } from "@expo/vector-icons";
import { IconTile, SubjectTile } from "@/components/ui/icons";
import { PressScale } from "@/components/ui/PressScale";
import { fetchAttendanceStreak, streakLine, type AttendanceStreak } from "@/lib/attendance/streak";
import { moneyText } from "@/lib/format/numbers";
import { colors } from "@/lib/theme/colors";
import { HomeCard, HomeRow } from "./HomeCard";

const chevron = <Ionicons name="chevron-forward" size={20} color={colors.muted} />;

/** Red line while fees are unpaid. */
export function FeeBanner({ count, amount }: { count: number; amount: number }) {
  if (!count) return null;
  return (
    <PressScale onPress={() => router.push("/(tabs)/payments")} style={styles.banner}>
      <Ionicons name="wallet-outline" size={24} color={colors.red} />
      <View style={styles.words}>
        <Text style={styles.bannerTitle}>Có khoản cần thanh toán</Text>
        <Text style={styles.bannerText}>
          {count} khoản, {moneyText(amount)}
        </Text>
      </View>
      <Ionicons name="chevron-forward" size={20} color={colors.red} />
    </PressScale>
  );
}

/**
 * Days in a row at school, real numbers only. Without one the card is just the
 * way to the attendance screen. `studentId`: the parent's child.
 */
export function StreakCard({ ownerId, studentId, version }: { ownerId?: string; studentId?: string; version: number }) {
  const [streak, setStreak] = useState<AttendanceStreak | null>(null);
  const latest = useRef(0);
  const load = useCallback(async () => {
    const id = ++latest.current;
    if (!ownerId) return;
    try {
      const data = await fetchAttendanceStreak(studentId);
      if (id === latest.current) setStreak(data);
    } catch {
      if (id === latest.current) setStreak(null);
    }
  }, [ownerId, studentId]);

  useEffect(() => setStreak(null), [ownerId]);
  useEffect(() => {
    void load();
  }, [load, version]);

  const text = streakLine(streak);
  const title = text ? (studentId ? "Chuỗi điểm danh của con" : "Chuỗi điểm danh") : "Chuyên cần";
  return (
    <HomeCard title={title}>
      <HomeRow
        lead={<IconTile name={text ? "flame" : "calendar"} tone="amber" />}
        title={text ?? "Xem tỉ lệ có mặt và lịch sử điểm danh"}
        end={chevron}
        onPress={() => router.push("/attendance")}
      />
    </HomeCard>
  );
}

interface ClassLine {
  _id: string;
  name: string;
  subject: string;
}

export function MyClasses({ classes, loading, failed, onRetry }: { classes: ClassLine[]; loading: boolean; failed: boolean; onRetry: () => void }) {
  const open = () => router.push("/(tabs)/classes");
  return (
    <HomeCard
      title={classes.length ? `Lớp học của tôi (${classes.length})` : "Lớp học của tôi"}
      action={{ label: "Xem tất cả", onPress: open }}
      loading={loading && !classes.length}
      failed={failed && !classes.length}
      onRetry={onRetry}
      empty={!classes.length && "Bạn chưa có lớp học nào."}
    >
      {classes.slice(0, 3).map((c) => (
        <HomeRow key={c._id} lead={<SubjectTile subject={c.subject} />} title={c.name} detail={c.subject} end={chevron} onPress={open} />
      ))}
    </HomeCard>
  );
}

/** Small numbers side by side. */
export const Figures = ({ items }: { items: { value: string; label: string }[] }) => (
  <View style={styles.figures}>
    {items.map((f) => (
      <View key={f.label} style={styles.figure}>
        <Text style={styles.figureValue}>{f.value}</Text>
        <Text style={styles.figureLabel}>{f.label}</Text>
      </View>
    ))}
  </View>
);

const styles = StyleSheet.create({
  banner: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    minHeight: 60,
    borderRadius: 18,
    paddingHorizontal: 16,
    paddingVertical: 12,
    backgroundColor: colors.redSoft,
  },
  words: { flex: 1, gap: 2 },
  bannerTitle: { fontSize: 15, fontWeight: "700", color: colors.red },
  bannerText: { fontSize: 13, lineHeight: 18, color: colors.red },
  figures: { flexDirection: "row", gap: 8 },
  figure: { flex: 1, alignItems: "center", gap: 2 },
  figureValue: { fontSize: 20, fontWeight: "800", color: colors.ink, textAlign: "center" },
  figureLabel: { fontSize: 12, lineHeight: 16, color: colors.muted, textAlign: "center" },
});
