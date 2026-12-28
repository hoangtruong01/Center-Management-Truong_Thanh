import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  TouchableOpacity,
  RefreshControl,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { Ionicons } from "@expo/vector-icons";
import { IconText } from "@/components/ui/IconText";
import { router } from "expo-router";
import { useAuthStore } from "@/lib/stores";
import { goBack } from "@/lib/navigation/go-back";
import { useChildrenStore } from "@/lib/stores/children-store";
import ChildSelector from "@/components/ChildSelector";
import {
  attendanceTarget,
  attendedText,
  createLatestOnly,
  dayLabel,
  excusedCount,
  filterRows,
  loadMonth,
  loadSummary,
  mergeClasses,
  monthKey,
  monthLabel,
  monthSummary,
  shiftMonth,
  timeLabel,
  type AttendanceRow,
  type AttendanceStatus,
  type LoadTarget,
  type MonthData,
  type SummaryData,
} from "@/lib/attendance/history";
import { streakLine } from "@/lib/attendance/streak";
import { colors, tones, type Tone } from "@/lib/theme/colors";

const STATUS_UI: Record<AttendanceStatus, { label: string; tone: Tone }> = {
  present: { label: "Có mặt", tone: "green" },
  late: { label: "Đi muộn", tone: "amber" },
  absent: { label: "Vắng", tone: "red" },
  excused: { label: "Có phép", tone: "violet" },
};

export default function AttendanceScreen() {
  const user = useAuthStore((s) => s.user);
  const { children, selectedChild, fetchChildren } = useChildrenStore();
  const isParent = user?.role === "parent";

  const [childrenLoaded, setChildrenLoaded] = useState(!isParent || children.length > 0);
  useEffect(() => {
    if (!isParent || !user?._id || children.length > 0) return;
    fetchChildren(user._id).finally(() => setChildrenLoaded(true));
  }, [isParent, user?._id]);

  const target = attendanceTarget({
    role: user?.role,
    userId: user?._id,
    selectedChildId: selectedChild?._id ?? null,
    childrenLoaded: childrenLoaded || children.length > 0,
  });
  const targetKey = target && "key" in target ? target.key : target?.kind ?? "loading";

  const loadTarget: LoadTarget | null =
    target && (target.kind === "self" || target.kind === "child") ? target : null;

  const [summary, setSummary] = useState<SummaryData | null>(null);
  const [monthData, setMonthData] = useState<MonthData | null>(null);
  const [knownClasses, setKnownClasses] = useState<{ id: string; name: string }[]>([]);
  const [refreshing, setRefreshing] = useState(false);
  const [month, setMonth] = useState(() => monthKey(new Date()));
  const [classId, setClassId] = useState<string | null>(null);
  const [expanded, setExpanded] = useState<string | null>(null);
  // Only the latest answer counts (parent switching child / class / month fast)
  const latestSummary = useRef(createLatestOnly()).current;
  const latestMonth = useRef(createLatestOnly()).current;

  const fetchSummary = useCallback(async () => {
    if (!loadTarget) return;
    const res = await latestSummary(() => loadSummary(loadTarget, classId));
    if (res.stale || !res.value) return;
    const next = res.value;
    // Failed refresh: keep the previous numbers (shown with their time)
    setSummary((prev) => (next.failed && !next.forbidden && prev?.stats ? { ...prev, failed: true } : next));
  }, [targetKey, classId]);

  const fetchMonth = useCallback(async () => {
    if (!loadTarget) return;
    const res = await latestMonth(() => loadMonth(loadTarget, month));
    if (res.stale || !res.value) return;
    const next = res.value;
    if (next.rows) setKnownClasses((known) => mergeClasses(known, next.rows!));
    setMonthData((prev) =>
      next.failed && !next.forbidden && prev?.rows ? { ...prev, failed: true, message: next.message } : next,
    );
  }, [targetKey, month]);

  // Another student (or first load): forget the previous one's data
  useEffect(() => {
    setSummary(null);
    setMonthData(null);
    setKnownClasses([]);
    setClassId(null);
    setExpanded(null);
    setMonth(monthKey(new Date()));
  }, [targetKey]);

  useEffect(() => {
    fetchSummary();
  }, [fetchSummary]);

  useEffect(() => {
    setMonthData(null);
    setExpanded(null);
    fetchMonth();
  }, [fetchMonth]);

  const onRefresh = async () => {
    setRefreshing(true);
    await Promise.all([fetchSummary(), fetchMonth()]);
    setRefreshing(false);
  };

  const rows = monthData?.rows ?? null;
  const monthRows = useMemo(
    () => (rows ? filterRows(rows, { month, classId }) : []),
    [rows, month, classId],
  );
  const stats = summary?.stats ?? null;
  const excused = excusedCount(stats);
  const streakText = streakLine(summary?.streak ?? null);

  const header = (
    <View style={styles.header}>
      <TouchableOpacity
        onPress={() => goBack()}
        style={styles.backButton}
        accessibilityRole="button"
        accessibilityLabel="Quay lại"
      >
        <Ionicons name="arrow-back" size={24} color={colors.ink} />
      </TouchableOpacity>
      <Text style={styles.headerTitle}>Chuyên cần</Text>
      <View style={{ width: 40 }} />
    </View>
  );

  // ---------- Full-screen states ----------
  if (target?.kind === "forbidden" || (summary?.forbidden && !classId) || monthData?.forbidden) {
    return (
      <SafeAreaView style={styles.container} edges={["top", "left", "right"]}>
        {header}
        <CenterMessage
          icon="lock-closed-outline"
          title="Bạn không xem được chuyên cần của học sinh này"
          action={{ label: "Về Trang chủ", onPress: () => router.replace("/(tabs)") }}
        />
      </SafeAreaView>
    );
  }
  if (target?.kind === "no-child") {
    return (
      <SafeAreaView style={styles.container} edges={["top", "left", "right"]}>
        {header}
        <CenterMessage
          icon="people-outline"
          title="Tài khoản chưa liên kết với học sinh nào"
          hint="Vui lòng liên hệ trung tâm."
        />
      </SafeAreaView>
    );
  }

  const firstLoad = !summary && !monthData;
  // Nothing recorded at all (whole course, no class filter)
  const noData = !classId && summary && !summary.failed && stats?.total === 0 && (rows?.length ?? 0) === 0;
  const failedText = summary?.failed
    ? `Không tải được chuyên cần${summary.stats ? ` · Dữ liệu cập nhật lúc ${timeLabel(summary.loadedAt)}` : ""}`
    : monthData?.failed
      ? `${monthData.message ?? "Không tải được điểm danh tháng này."}${monthData.rows ? ` · Dữ liệu cập nhật lúc ${timeLabel(monthData.loadedAt)}` : ""}`
      : null;
  const className = classId ? knownClasses.find((c) => c.id === classId)?.name : null;

  return (
    <SafeAreaView style={styles.container} edges={["top", "left", "right"]}>
      {header}
      {isParent && <ChildSelector />}
      <ScrollView
        contentContainerStyle={{ paddingBottom: 40 }}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} colors={[colors.brand]} />}
      >
        {failedText && (
          <View style={styles.errorBanner}>
            <Ionicons name="alert-circle-outline" size={18} color={colors.red} />
            <Text style={styles.errorText}>{failedText}</Text>
            <TouchableOpacity onPress={onRefresh} accessibilityRole="button" accessibilityLabel="Thử lại">
              <Text style={styles.errorRetry}>Thử lại</Text>
            </TouchableOpacity>
          </View>
        )}

        {firstLoad ? (
          <Skeleton />
        ) : noData ? (
          <CenterMessage icon="calendar-outline" title="Chưa có dữ liệu điểm danh" />
        ) : (
          <>
            {/* Summary: whole course, or the selected class (server numbers) */}
            <View style={styles.summaryCard}>
              <Text style={styles.summaryLabel}>
                {className ? `Tỉ lệ có mặt · ${className}` : "Tỉ lệ có mặt (toàn khoá)"}
              </Text>
              {stats && stats.total > 0 ? (
                <>
                  <Text style={styles.rateValue}>{Math.round(stats.rate)}%</Text>
                  <View style={styles.rateTrack}>
                    <View
                      style={[styles.rateFill, { width: `${Math.min(100, Math.max(0, stats.rate))}%` }]}
                    />
                  </View>
                  <Text style={styles.rateHint}>{attendedText(stats)}</Text>
                </>
              ) : (
                <Text style={styles.rateValue}>—</Text>
              )}
              {stats && (
                <View style={styles.countRow}>
                  <CountBox status="present" value={stats.present} />
                  <CountBox status="late" value={stats.late} />
                  <CountBox status="absent" value={stats.absent} />
                  {excused !== null && <CountBox status="excused" value={excused} />}
                </View>
              )}
            </View>

            {streakText && (
              <IconText icon="flame" size={18} color={colors.sun} style={styles.streak}>
                {streakText}
              </IconText>
            )}

            <>
                {knownClasses.length > 1 && (
                  <ScrollView
                    horizontal
                    showsHorizontalScrollIndicator={false}
                    contentContainerStyle={styles.chips}
                  >
                    {[{ id: null as string | null, name: "Tất cả" }, ...knownClasses].map((c) => {
                      const active = classId === c.id;
                      return (
                        <TouchableOpacity
                          key={c.id ?? "all"}
                          style={[styles.chip, active && styles.chipActive]}
                          onPress={() => setClassId(c.id)}
                          accessibilityRole="button"
                          accessibilityState={{ selected: active }}
                        >
                          <Text style={[styles.chipText, active && styles.chipTextActive]}>{c.name}</Text>
                        </TouchableOpacity>
                      );
                    })}
                  </ScrollView>
                )}

                <View style={styles.monthNav}>
                  <TouchableOpacity
                    onPress={() => setMonth((m) => shiftMonth(m, -1))}
                    style={styles.monthButton}
                    accessibilityRole="button"
                    accessibilityLabel="Tháng trước"
                  >
                    <Ionicons name="chevron-back" size={20} color={colors.ink} />
                  </TouchableOpacity>
                  <Text style={styles.monthText}>{monthLabel(month)}</Text>
                  <TouchableOpacity
                    onPress={() => setMonth((m) => shiftMonth(m, 1))}
                    style={styles.monthButton}
                    accessibilityRole="button"
                    accessibilityLabel="Tháng sau"
                  >
                    <Ionicons name="chevron-forward" size={20} color={colors.ink} />
                  </TouchableOpacity>
                </View>

                {!monthData ? (
                  [0, 1, 2].map((i) => <View key={i} style={styles.skeletonRow} />)
                ) : !rows ? null : monthRows.length === 0 ? (
                  <Text style={styles.monthEmpty}>Tháng này chưa có buổi học nào được điểm danh</Text>
                ) : (
                  <>
                    <Text style={styles.monthSummary}>Tháng này: {monthSummary(monthRows)}</Text>
                    <View style={styles.list}>
                      {monthRows.map((r) => (
                        <Row
                          key={r.id}
                          row={r}
                          open={expanded === r.id}
                          onPress={() => setExpanded((e) => (e === r.id ? null : r.id))}
                        />
                      ))}
                    </View>
                  </>
                )}
            </>
          </>
        )}
      </ScrollView>
    </SafeAreaView>
  );
}

function CountBox({ status, value }: { status: AttendanceStatus; value: number }) {
  const ui = STATUS_UI[status];
  return (
    <View style={[styles.countBox, { backgroundColor: tones[ui.tone].soft }]}>
      <Text style={styles.countLabel}>{ui.label}</Text>
      <Text style={[styles.countValue, { color: tones[ui.tone].color }]}>{value}</Text>
    </View>
  );
}

function Row({ row, open, onPress }: { row: AttendanceRow; open: boolean; onPress: () => void }) {
  const ui = STATUS_UI[row.status];
  const hasDetail = !!row.note || !!row.endDate;
  return (
    <TouchableOpacity
      style={styles.row}
      onPress={hasDetail ? onPress : undefined}
      activeOpacity={hasDetail ? 0.7 : 1}
      accessibilityRole={hasDetail ? "button" : undefined}
      accessibilityLabel={`${dayLabel(row.date)}, ${row.className}, ${ui.label}`}
    >
      <View style={styles.rowMain}>
        <Text style={styles.rowDay}>{dayLabel(row.date)}</Text>
        <Text style={styles.rowClass} numberOfLines={1}>
          {row.className}
        </Text>
        <Text style={styles.rowTime}>{timeLabel(row.date)}</Text>
        <View style={[styles.badge, { backgroundColor: tones[ui.tone].soft }]}>
          <View style={[styles.dot, { backgroundColor: tones[ui.tone].color }]} />
          <Text style={[styles.badgeText, { color: tones[ui.tone].color }]}>{ui.label}</Text>
        </View>
      </View>
      {row.autoAbsent ? (
        <Text style={styles.rowNote}>└ Hệ thống tự ghi vắng</Text>
      ) : open && row.note ? (
        <Text style={styles.rowNote}>└ Ghi chú GV: "{row.note}"</Text>
      ) : null}
      {open && row.endDate && (
        <Text style={styles.rowNote}>
          Giờ học: {timeLabel(row.date)} – {timeLabel(row.endDate)}
        </Text>
      )}
    </TouchableOpacity>
  );
}

function CenterMessage({
  icon,
  title,
  hint,
  action,
}: {
  icon: keyof typeof Ionicons.glyphMap;
  title: string;
  hint?: string;
  action?: { label: string; onPress: () => void };
}) {
  return (
    <View style={styles.center}>
      <Ionicons name={icon} size={56} color={colors.muted} />
      <Text style={styles.centerTitle}>{title}</Text>
      {hint && <Text style={styles.centerHint}>{hint}</Text>}
      {action && (
        <TouchableOpacity style={styles.centerButton} onPress={action.onPress} accessibilityRole="button">
          <Text style={styles.centerButtonText}>{action.label}</Text>
        </TouchableOpacity>
      )}
    </View>
  );
}

function Skeleton() {
  return (
    <View accessibilityLabel="Đang tải chuyên cần">
      <View style={[styles.summaryCard, styles.skeletonCard]} />
      {[0, 1, 2, 3].map((i) => (
        <View key={i} style={styles.skeletonRow} />
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: colors.page },
  header: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: 16,
    paddingVertical: 12,
    backgroundColor: colors.white,
    borderBottomWidth: 1,
    borderBottomColor: colors.line,
  },
  backButton: { width: 40, height: 40, alignItems: "center", justifyContent: "center" },
  headerTitle: { fontSize: 18, fontWeight: "700", color: colors.ink },
  errorBanner: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    marginHorizontal: 16,
    marginTop: 12,
    padding: 12,
    borderRadius: 12,
    backgroundColor: colors.redSoft,
  },
  errorText: { flex: 1, fontSize: 13, color: colors.red },
  errorRetry: { fontSize: 13, fontWeight: "600", color: colors.brandDark },
  summaryCard: {
    margin: 16,
    marginBottom: 8,
    padding: 16,
    borderRadius: 16,
    backgroundColor: colors.white,
    borderWidth: 1,
    borderColor: colors.line,
  },
  summaryLabel: { fontSize: 13, color: colors.muted },
  rateValue: { fontSize: 32, fontWeight: "800", color: colors.ink, marginTop: 4 },
  rateTrack: { height: 8, borderRadius: 4, backgroundColor: colors.line, marginTop: 8, overflow: "hidden" },
  rateFill: { height: 8, borderRadius: 4, backgroundColor: colors.green },
  rateHint: { fontSize: 13, color: colors.muted, marginTop: 6 },
  countRow: { flexDirection: "row", gap: 8, marginTop: 14 },
  countBox: { flex: 1, borderRadius: 10, paddingVertical: 8, alignItems: "center" },
  countLabel: { fontSize: 11, color: colors.muted },
  countValue: { fontSize: 18, fontWeight: "700", marginTop: 2 },
  streak: { marginHorizontal: 16, marginBottom: 4, fontSize: 14, color: colors.amber },
  chips: { paddingHorizontal: 16, paddingVertical: 8, gap: 8 },
  chip: {
    minHeight: 44,
    justifyContent: "center",
    paddingHorizontal: 14,
    paddingVertical: 7,
    borderRadius: 999,
    backgroundColor: colors.white,
    borderWidth: 1,
    borderColor: colors.line,
  },
  chipActive: { backgroundColor: colors.brand, borderColor: colors.brand },
  chipText: { fontSize: 13, color: colors.ink },
  chipTextActive: { color: colors.white, fontWeight: "600" },
  monthNav: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 12,
    marginTop: 4,
  },
  monthButton: { width: 44, height: 44, alignItems: "center", justifyContent: "center" },
  monthText: { fontSize: 15, fontWeight: "600", color: colors.ink, minWidth: 120, textAlign: "center" },
  monthSummary: { marginHorizontal: 16, marginTop: 4, fontSize: 13, color: colors.muted },
  monthEmpty: { marginHorizontal: 32, marginTop: 24, fontSize: 14, color: colors.muted, textAlign: "center" },
  list: { marginHorizontal: 16, marginTop: 8, borderRadius: 12, backgroundColor: colors.white, overflow: "hidden" },
  row: { paddingHorizontal: 12, paddingVertical: 12, borderBottomWidth: 1, borderBottomColor: colors.line },
  rowMain: { flexDirection: "row", alignItems: "center", gap: 8 },
  rowDay: { width: 64, fontSize: 13, fontWeight: "600", color: colors.ink },
  rowClass: { flex: 1, fontSize: 13, color: colors.ink },
  rowTime: { fontSize: 12, color: colors.muted },
  badge: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 999,
  },
  dot: { width: 6, height: 6, borderRadius: 3 },
  badgeText: { fontSize: 12, fontWeight: "600" },
  rowNote: { marginTop: 4, marginLeft: 72, fontSize: 12, color: colors.muted },
  center: { alignItems: "center", paddingHorizontal: 32, paddingTop: 80 },
  centerTitle: { marginTop: 12, fontSize: 16, fontWeight: "600", color: colors.ink, textAlign: "center" },
  centerHint: { marginTop: 6, fontSize: 13, color: colors.muted, textAlign: "center" },
  centerButton: {
    marginTop: 16,
    minHeight: 44,
    justifyContent: "center",
    paddingHorizontal: 20,
    paddingVertical: 10,
    borderRadius: 10,
    backgroundColor: colors.brand,
  },
  centerButtonText: { color: colors.white, fontWeight: "600" },
  skeletonCard: { height: 170, backgroundColor: colors.line, borderColor: colors.line },
  skeletonRow: { height: 44, marginHorizontal: 16, marginTop: 8, borderRadius: 10, backgroundColor: colors.line },
});
