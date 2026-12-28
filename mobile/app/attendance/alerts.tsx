import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  Alert,
  FlatList,
  Linking,
  RefreshControl,
  ScrollView,
  Share,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from "react-native";
import { router, useLocalSearchParams } from "expo-router";
import { Ionicons } from "@expo/vector-icons";
import { useAuthStore } from "@/lib/stores/auth-store";
import { goBack } from "@/lib/navigation/go-back";
import { formatTimeVN } from "@/lib/format/date";
import {
  AlertItem,
  AlertsData,
  AlertsFailure,
  alertsFailure,
  CASE_NOTE,
  classLabel,
  ClassCount,
  detailLine,
  fetchAlerts,
  formatPhone,
  MSG_NO_PHONE,
  MSG_TEACHER_NO_PHONE,
  phoneAction,
  phoneOf,
  reasonChips,
  studentLabel,
  telUrl,
  truncationNote,
} from "@/lib/attendance/alerts";
import {
  COLORS,
  MessageState,
  ScreenHeader,
  styles as ui,
} from "@/components/assignments/ui";
import { colors } from "@/lib/theme/colors";

const LOAD_FAILED = "Chưa tải được danh sách cảnh báo.";

/**
 * At-risk students (approved draft "Cảnh báo vắng"). Opened from the admin
 * attendance screen (params branchId, classId) or the teacher's home tile.
 * Admins can call a parent; teachers never see the number.
 */
export default function AttendanceAlertsScreen() {
  const role = useAuthStore((s) => s.user?.role);
  const params = useLocalSearchParams<{ branchId?: string; classId?: string }>();
  const branchId = typeof params.branchId === "string" && params.branchId ? params.branchId : null;

  const [classId, setClassId] = useState<string | null>(
    typeof params.classId === "string" && params.classId ? params.classId : null,
  );
  const [overview, setOverview] = useState<AlertsData | null>(null);
  const [failure, setFailure] = useState<AlertsFailure | null>(null);
  const [loadedAt, setLoadedAt] = useState<Date | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  // Only used when the overview was cut at the limit: the class is fetched on its own.
  const [classData, setClassData] = useState<AlertsData | null>(null);
  const [classFailure, setClassFailure] = useState<AlertsFailure | null>(null);
  const [classLoading, setClassLoading] = useState(false);
  const classRequest = useRef(0);

  const allowed = role === "admin" || role === "teacher";

  const loadClass = useCallback(async (id: string) => {
    const req = ++classRequest.current;
    setClassLoading(true);
    setClassFailure(null);
    try {
      const data = await fetchAlerts({ classId: id });
      if (req === classRequest.current) setClassData(data);
    } catch (e) {
      if (req === classRequest.current) setClassFailure(alertsFailure(e, true, LOAD_FAILED));
    } finally {
      if (req === classRequest.current) setClassLoading(false);
    }
  }, []);

  const needsClassCall = (data: AlertsData | null) => !!data && data.total > data.items.length;

  const load = useCallback(
    async (selected: string | null) => {
      try {
        const data = await fetchAlerts({ branchId });
        setOverview(data);
        setFailure(null);
        setLoadedAt(new Date());
        if (selected && needsClassCall(data)) await loadClass(selected);
        else setClassData(null);
      } catch (e) {
        setFailure(alertsFailure(e, false, LOAD_FAILED));
      } finally {
        setLoading(false);
        setRefreshing(false);
      }
    },
    [branchId, loadClass],
  );

  useEffect(() => {
    if (allowed) load(classId);
    else setLoading(false);
    // Only on open: chips and pull-to-refresh reload afterwards.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [allowed]);

  const selectClass = (id: string | null) => {
    setClassId(id);
    classRequest.current++;
    setClassFailure(null);
    setClassLoading(false);
    setClassData(null);
    if (id && needsClassCall(overview)) loadClass(id);
  };

  const refresh = () => {
    setRefreshing(true);
    load(classId);
  };

  const retry = () => {
    setLoading(true);
    load(classId);
  };

  const chips: ClassCount[] = useMemo(() => {
    const list = overview?.byClass ?? [];
    if (classId && !list.some((c) => c.classId === classId)) {
      const name = classData?.items[0]?.className || overview?.items.find((i) => i.classId === classId)?.className || "";
      return [{ classId, className: name || "Lớp đã chọn", count: classData?.total ?? 0 }, ...list];
    }
    return list;
  }, [overview, classId, classData]);

  const rows: AlertItem[] = useMemo(() => {
    if (!overview) return [];
    if (!classId) return overview.items;
    if (classData) return classData.items;
    return overview.items.filter((i) => i.classId === classId);
  }, [overview, classId, classData]);

  const note = !overview
    ? null
    : classId
      ? classData
        ? truncationNote(classData.total, classData.items.length, true)
        : null
      : truncationNote(overview.total, overview.items.length, false);

  const windowDays = overview?.windowDays ?? 30;
  const subtitle = overview
    ? `${windowDays} ngày gần nhất · ${overview.total} trường hợp cần chú ý`
    : `${windowDays} ngày gần nhất`;
  const selectedName = chips.find((c) => c.classId === classId)?.className ?? "";

  if (!allowed) {
    return (
      <View style={local.container}>
        <ScreenHeader title="Cảnh báo vắng" />
        <MessageState icon="lock-closed-outline" title="Chỉ quản trị viên và giáo viên xem được cảnh báo vắng" />
      </View>
    );
  }

  const header = (
    <ScreenHeader title="Cảnh báo vắng" subtitle={subtitle}>
      {overview && overview.total > 0 ? <Text style={local.caseNote}>{CASE_NOTE}</Text> : null}
    </ScreenHeader>
  );

  // ---------- First load ----------
  if (loading && !overview) {
    return (
      <View style={local.container}>
        {header}
        <View style={local.list}>
          {[0, 1, 2].map((i) => (
            <View key={i} style={[ui.card, local.skeletonCard]} accessibilityLabel="Đang tải">
              <View style={[local.skeleton, { width: "60%" }]} />
              <View style={[local.skeleton, { width: "35%" }]} />
              <View style={[local.skeleton, { width: "80%" }]} />
            </View>
          ))}
        </View>
      </View>
    );
  }

  if (!overview && failure) {
    return (
      <View style={local.container}>
        {header}
        {failure.kind === "unavailable" ? (
          <MessageState
            icon="construct-outline"
            title="Máy chủ chưa hỗ trợ cảnh báo vắng"
            text="Vui lòng cập nhật máy chủ rồi thử lại."
            actionLabel="Quay lại"
            onAction={goBack}
          />
        ) : (
          <MessageState
            icon="cloud-offline-outline"
            title={LOAD_FAILED}
            text={failure.kind === "error" ? failure.message : undefined}
            actionLabel="Thử lại"
            onAction={retry}
          />
        )}
      </View>
    );
  }

  // ---------- Class gone / not taught ----------
  if (classFailure?.kind === "notFound") {
    return (
      <View style={local.container}>
        {header}
        <MessageState icon="search-outline" title={classFailure.message} actionLabel="Quay lại" onAction={goBack} />
      </View>
    );
  }

  const staleStrip =
    failure && failure.kind === "error" && loadedAt ? (
      <View style={local.stale} accessibilityLiveRegion="polite">
        <Ionicons name={failure.offline ? "cloud-offline-outline" : "alert-circle-outline"} size={16} color={colors.amber} />
        <Text style={local.staleText}>
          {failure.offline ? "Không có kết nối mạng. " : "Chưa tải lại được. "}
          Đang hiện dữ liệu lúc {formatTimeVN(loadedAt)}
        </Text>
        <TouchableOpacity onPress={retry} accessibilityRole="button">
          <Text style={local.staleAction}>Thử lại</Text>
        </TouchableOpacity>
      </View>
    ) : null;

  const chipRow =
    overview && overview.total > 0 ? (
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        contentContainerStyle={local.chips}
        style={local.chipScroll}
      >
        <Chip label={`Tất cả lớp ${overview.total}`} active={!classId} onPress={() => selectClass(null)} />
        {chips.map((c) => (
          <Chip
            key={c.classId}
            label={`${classLabel(c.className)} ${c.count}`}
            active={classId === c.classId}
            onPress={() => selectClass(c.classId)}
          />
        ))}
      </ScrollView>
    ) : null;

  const empty =
    classLoading ? null : classFailure?.kind === "error" ? (
      <MessageState
        icon="cloud-offline-outline"
        title={LOAD_FAILED}
        text={classFailure.message}
        actionLabel="Thử lại"
        onAction={() => classId && loadClass(classId)}
      />
    ) : classId ? (
      <MessageState
        icon="checkmark-circle-outline"
        title={`Lớp ${classLabel(selectedName)} không có học sinh nào cần chú ý.`}
        actionLabel="Xem tất cả lớp"
        onAction={() => selectClass(null)}
      />
    ) : (
      <MessageState
        icon="checkmark-circle-outline"
        title={`Không có học sinh nào cần chú ý trong ${windowDays} ngày qua.`}
      />
    );

  return (
    <View style={local.container}>
      {header}
      {staleStrip}
      {chipRow}
      <FlatList
        data={classLoading ? [] : rows}
        keyExtractor={(i) => i.key}
        contentContainerStyle={local.list}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={refresh} />}
        renderItem={({ item }) => <AlertRow item={item} role={role} showClass={!classId} />}
        ListHeaderComponent={
          classLoading ? (
            <View style={[ui.card, local.skeletonCard]} accessibilityLabel="Đang tải">
              <View style={[local.skeleton, { width: "60%" }]} />
              <View style={[local.skeleton, { width: "80%" }]} />
            </View>
          ) : null
        }
        ListEmptyComponent={empty}
        ListFooterComponent={note && !classLoading ? <Text style={local.note}>{note}</Text> : null}
      />
    </View>
  );
}

function Chip({ label, active, onPress }: { label: string; active: boolean; onPress: () => void }) {
  return (
    <TouchableOpacity
      onPress={onPress}
      style={[local.chip, active && local.chipActive]}
      accessibilityRole="button"
      accessibilityState={{ selected: active }}
    >
      <Text style={[local.chipText, active && local.chipTextActive]} numberOfLines={1}>
        {label}
      </Text>
    </TouchableOpacity>
  );
}

function cannotCall(shown: string, raw: string) {
  Alert.alert("Không gọi được", `Thiết bị này không gọi điện được. Số: ${shown}`, [
    { text: "Đóng", style: "cancel" },
    {
      text: "Chia sẻ / sao chép số",
      // No clipboard module in the app: the share sheet offers "Copy".
      onPress: () => {
        Share.share({ message: raw }).catch(() => undefined);
      },
    },
  ]);
}

function confirmCall(item: AlertItem) {
  const phone = phoneOf(item);
  if (!phone) return;
  const shown = formatPhone(phone);
  Alert.alert("Gọi phụ huynh", `Gọi phụ huynh của ${studentLabel(item)}?\n${shown}`, [
    { text: "Huỷ", style: "cancel" },
    {
      text: "Gọi",
      onPress: () => {
        Linking.openURL(telUrl(phone)).catch(() => cannotCall(shown, phone));
      },
    },
  ]);
}

function AlertRow({ item, role, showClass }: { item: AlertItem; role?: string; showClass: boolean }) {
  const action = phoneAction(role, item);
  const name = studentLabel(item);
  return (
    <View style={ui.card} accessible={false}>
      <Text style={local.name} numberOfLines={2}>
        {name}
        {item.studentCode ? <Text style={local.code}> · {item.studentCode}</Text> : null}
      </Text>
      {showClass ? <Text style={local.cls}>{classLabel(item.className)}</Text> : null}
      <View style={local.reasons}>
        {reasonChips(item).map((r) => (
          <View key={r.key} style={[local.reason, r.key === "consecutive" ? local.reasonRed : local.reasonOrange]}>
            <Text style={[local.reasonText, r.key === "consecutive" ? local.reasonRedText : local.reasonOrangeText]}>
              {r.label}
            </Text>
          </View>
        ))}
      </View>
      <Text style={local.detail}>{detailLine(item)}</Text>
      <View style={local.actionRow}>
        {action === "call" ? (
          <TouchableOpacity
            style={local.callButton}
            onPress={() => confirmCall(item)}
            accessibilityRole="button"
            accessibilityLabel={`Gọi phụ huynh của ${name}`}
          >
            <Ionicons name="call" size={16} color={colors.white} />
            <Text style={local.callText}>Gọi PH</Text>
          </TouchableOpacity>
        ) : (
          <Text style={local.noPhone}>{action === "noPhone" ? MSG_NO_PHONE : MSG_TEACHER_NO_PHONE}</Text>
        )}
      </View>
    </View>
  );
}

const local = StyleSheet.create({
  container: { flex: 1, backgroundColor: COLORS.background },
  caseNote: { fontSize: 12, color: colors.white, marginTop: 4, marginLeft: 52 },
  list: { padding: 16, gap: 10, flexGrow: 1 },
  chipScroll: { flexGrow: 0 },
  chips: { paddingHorizontal: 16, paddingTop: 12, gap: 8 },
  chip: {
    minHeight: 44,
    justifyContent: "center",
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: 22,
    backgroundColor: colors.white,
    borderWidth: 1,
    borderColor: COLORS.border,
    maxWidth: 220,
  },
  chipActive: { backgroundColor: COLORS.primary, borderColor: COLORS.primary },
  chipText: { fontSize: 13, fontWeight: "600", color: colors.muted },
  chipTextActive: { color: colors.white },
  name: { fontSize: 15, fontWeight: "700", color: COLORS.text },
  code: { fontSize: 13, fontWeight: "500", color: COLORS.muted },
  cls: { fontSize: 13, color: COLORS.muted },
  reasons: { flexDirection: "row", flexWrap: "wrap", gap: 6 },
  reason: { paddingHorizontal: 10, paddingVertical: 4, borderRadius: 12 },
  reasonRed: { backgroundColor: colors.redSoft },
  reasonOrange: { backgroundColor: colors.amberSoft },
  reasonText: { fontSize: 12, fontWeight: "600" },
  reasonRedText: { color: colors.red },
  reasonOrangeText: { color: colors.amber },
  detail: { fontSize: 13, color: COLORS.muted },
  actionRow: { flexDirection: "row", justifyContent: "flex-end" },
  callButton: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    backgroundColor: COLORS.primary,
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: 10,
    minHeight: 40,
  },
  callText: { color: colors.white, fontSize: 14, fontWeight: "700" },
  noPhone: { fontSize: 12, color: colors.muted, paddingVertical: 8 },
  note: { fontSize: 13, color: COLORS.muted, textAlign: "center", paddingVertical: 8 },
  stale: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    marginHorizontal: 16,
    marginTop: 12,
    padding: 10,
    borderRadius: 10,
    backgroundColor: colors.amberSoft,
  },
  staleText: { flex: 1, fontSize: 13, color: colors.amber },
  staleAction: { fontSize: 13, fontWeight: "700", color: colors.amber },
  skeletonCard: { gap: 10 },
  skeleton: { height: 12, borderRadius: 6, backgroundColor: colors.line },
});
