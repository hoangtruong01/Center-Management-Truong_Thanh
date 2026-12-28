import { useCallback, useMemo, useRef, useState } from "react";
import { FlatList, RefreshControl, StyleSheet, Text, TouchableOpacity, View } from "react-native";
import { router, useFocusEffect } from "expo-router";
import { Ionicons } from "@expo/vector-icons";
import { useAuthStore } from "@/lib/stores/auth-store";
import { friendlyError } from "@/lib/errors";
import {
  fetchMyRequests,
  MakeupRequest,
  reasonOf,
  RequestTab,
  slotLabel,
  STATUS_PILL,
  tabOf,
  takeFlash,
} from "@/lib/makeup/requests";
import {
  COLORS,
  LoadingState,
  MessageState,
  Pill,
  ScreenHeader,
  Segmented,
  styles as ui,
} from "@/components/assignments/ui";
import { colors } from "@/lib/theme/colors";

const EMPTY: Record<RequestTab, string> = {
  pending: "Không có yêu cầu nào đang chờ duyệt",
  approved: "Chưa có buổi bù nào được duyệt",
  closed: "Không có yêu cầu nào bị từ chối hay đã rút",
};

/** Teacher's make-up requests (draft (4)). Opened from Lịch dạy, Trang chủ or a review notification ("/makeup"). */
export default function MakeupRequestsScreen() {
  const user = useAuthStore((s) => s.user);
  const [rows, setRows] = useState<MakeupRequest[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [tab, setTab] = useState<RequestTab>("pending");
  const [flash, setFlashText] = useState<string | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const load = useCallback(async () => {
    if (!user?._id) return;
    try {
      setError(null);
      setRows(await fetchMyRequests(String(user._id)));
    } catch (e) {
      setError(friendlyError(e, "Không tải được yêu cầu buổi bù."));
    } finally {
      setLoaded(true);
      setRefreshing(false);
    }
  }, [user?._id]);

  useFocusEffect(
    useCallback(() => {
      load();
      const m = takeFlash();
      if (m) {
        setFlashText(m);
        if (timer.current) clearTimeout(timer.current);
        timer.current = setTimeout(() => setFlashText(null), 3000);
      }
      return () => {
        if (timer.current) clearTimeout(timer.current);
      };
    }, [load]),
  );

  const counts = useMemo(() => {
    const c: Record<RequestTab, number> = { pending: 0, approved: 0, closed: 0 };
    rows.forEach((r) => c[tabOf(r.status)]++);
    return c;
  }, [rows]);
  const visible = rows.filter((r) => tabOf(r.status) === tab);

  if (user?.role !== "teacher") {
    return (
      <View style={local.container}>
        <ScreenHeader title="Yêu cầu buổi bù" />
        <MessageState icon="lock-closed-outline" title="Chỉ giáo viên xem được yêu cầu buổi bù" />
      </View>
    );
  }

  const newRequest = () => router.push("/makeup/form" as any);

  return (
    <View style={local.container}>
      <ScreenHeader
        title="Yêu cầu buổi bù"
        right={
          <TouchableOpacity onPress={newRequest} style={ui.headerAction} accessibilityRole="button" accessibilityLabel="Yêu cầu buổi bù mới">
            <Ionicons name="add" size={18} color={colors.white} />
            <Text style={ui.headerActionText}>Mới</Text>
          </TouchableOpacity>
        }
      />
      {flash && (
        <View style={local.flash} accessibilityLiveRegion="polite">
          <Ionicons name="checkmark-circle" size={18} color={colors.green} />
          <Text style={local.flashText}>{flash}</Text>
        </View>
      )}
      {!loaded ? (
        <LoadingState />
      ) : error && rows.length === 0 ? (
        <MessageState
          icon="cloud-offline-outline"
          title="Không tải được yêu cầu"
          text={error}
          actionLabel="Thử lại"
          onAction={() => {
            setLoaded(false);
            load();
          }}
        />
      ) : (
        <>
          <View style={local.controls}>
            <Segmented<RequestTab>
              value={tab}
              onChange={setTab}
              options={[
                { key: "pending", label: `Chờ duyệt (${counts.pending})` },
                { key: "approved", label: `Đã duyệt (${counts.approved})` },
                { key: "closed", label: `Không duyệt (${counts.closed})` },
              ]}
            />
          </View>
          {error && (
            <View style={local.banner}>
              <Text style={local.bannerText}>{error}</Text>
              <TouchableOpacity onPress={load} accessibilityRole="button">
                <Text style={local.bannerAction}>Thử lại</Text>
              </TouchableOpacity>
            </View>
          )}
          <FlatList
            data={visible}
            keyExtractor={(r) => r._id}
            contentContainerStyle={local.list}
            refreshControl={
              <RefreshControl
                refreshing={refreshing}
                onRefresh={() => {
                  setRefreshing(true);
                  load();
                }}
              />
            }
            renderItem={({ item }) => <RequestRow item={item} />}
            ListEmptyComponent={
              rows.length === 0 ? (
                <MessageState
                  icon="calendar-outline"
                  title="Bạn chưa gửi yêu cầu buổi bù nào"
                  actionLabel="+ Yêu cầu mới"
                  onAction={newRequest}
                />
              ) : (
                <MessageState icon="checkmark-done-outline" title={EMPTY[tab]} />
              )
            }
          />
        </>
      )}
    </View>
  );
}

function RequestRow({ item }: { item: MakeupRequest }) {
  const pill = STATUS_PILL[item.status];
  const reason = item.status === "rejected" || item.status === "cancelled" ? item.cancelReason : undefined;
  return (
    <TouchableOpacity
      style={ui.card}
      onPress={() => router.push(`/makeup/${item._id}` as any)}
      accessibilityRole="button"
      accessibilityLabel={`${item.className}, ${slotLabel(item.startTime, item.endTime)}, ${pill.label}`}
    >
      <View style={local.top}>
        <Text style={local.cls} numberOfLines={1}>
          {item.className} · {slotLabel(item.startTime, item.endTime)}
        </Text>
        <Pill pill={pill} />
      </View>
      {item.note ? (
        <Text style={local.meta} numberOfLines={2}>
          Lý do: {reasonOf(item.note) || item.note}
        </Text>
      ) : null}
      {reason ? (
        <Text style={local.refused} numberOfLines={2}>
          Trung tâm: {reason}
        </Text>
      ) : null}
    </TouchableOpacity>
  );
}

const local = StyleSheet.create({
  container: { flex: 1, backgroundColor: COLORS.background },
  controls: { paddingHorizontal: 16, paddingTop: 12 },
  list: { padding: 16, gap: 10, flexGrow: 1 },
  top: { flexDirection: "row", alignItems: "center", gap: 8 },
  cls: { flex: 1, fontSize: 15, fontWeight: "700", color: COLORS.text },
  meta: { fontSize: 13, color: COLORS.muted },
  refused: { fontSize: 13, color: colors.red },
  flash: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    marginHorizontal: 16,
    marginTop: 12,
    padding: 12,
    borderRadius: 12,
    backgroundColor: colors.greenSoft,
  },
  flashText: { flex: 1, fontSize: 14, fontWeight: "600", color: colors.green },
  banner: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    marginHorizontal: 16,
    marginTop: 12,
    backgroundColor: colors.redSoft,
    borderRadius: 12,
    padding: 12,
  },
  bannerText: { flex: 1, fontSize: 13, color: colors.red },
  bannerAction: { fontSize: 13, fontWeight: "700", color: colors.red },
});
