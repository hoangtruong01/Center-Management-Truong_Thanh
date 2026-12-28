import { useCallback, useEffect, useState } from "react";
import {
  ActivityIndicator,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from "react-native";
import { router, useFocusEffect } from "expo-router";
import Animated from "react-native-reanimated";
import { COLORS, LoadingState, MessageState } from "@/components/assignments/ui";
import { TypePill } from "@/components/approvals/TypePill";
import { closeGap, Input, LeavingRow } from "@/components/ui";
import { NO_FILTER, useRequestsStore, withLeaving } from "@/lib/stores/requests-store";
import { LEAVE } from "@/lib/theme/motion";
import {
  MSG_LOAD,
  nameOf,
  summaryOf,
  TYPE_LABEL,
  typesOf,
  type RequestItem,
} from "@/lib/approvals/requests";
import { dayText } from "@/lib/format/date";
import { useOpenLeave } from "@/lib/leave/use-open-leave";
import { colors } from "@/lib/theme/colors";

/** "Yêu cầu cần xử lý" (approved draft UXM-10): contact, forgotten password, registration, leave. */
export default function RequestsScreen() {
  useOpenLeave();
  const s = useRequestsStore();
  const { filter, counts, error, load, leaving, gone } = s;
  const items = withLeaving(s);
  const [q, setQ] = useState("");
  const [out, setOut] = useState(false);

  // Only once the list is on screen again: the request is handled on the page above it.
  useFocusEffect(
    useCallback(() => {
      if (!leaving) return;
      setOut(true);
      const timer = setTimeout(gone, LEAVE.duration);
      return () => {
        clearTimeout(timer);
        setOut(false);
      };
    }, [leaving, gone]),
  );

  useEffect(() => {
    void load(NO_FILTER);
  }, [load]);

  useEffect(() => {
    const timer = setTimeout(() => {
      if (q.trim() !== useRequestsStore.getState().filter.q) void load({ q: q.trim() });
    }, 400);
    return () => clearTimeout(timer);
  }, [q, load]);

  const open = (item: RequestItem) => {
    if (item.type === "leave_request") return router.push({ pathname: "/leave/[id]", params: { id: item._id } });
    s.open(item);
    router.push(`/requests/${item._id}` as any);
  };

  const header = (
    <View>
      <View style={styles.tabs}>
        {[false, true].map((closed) => {
          const selected = filter.closed === closed;
          return (
            <TouchableOpacity
              key={String(closed)}
              style={[styles.tab, selected && styles.tabOn]}
              onPress={() => !selected && load({ closed })}
              accessibilityRole="tab"
              accessibilityState={{ selected }}
            >
              <Text style={[styles.tabText, selected && styles.tabTextOn]}>
                {closed ? "Đã đóng" : `Đang chờ${counts ? ` (${counts.total})` : ""}`}
              </Text>
            </TouchableOpacity>
          );
        })}
      </View>
      <Input
        icon="search"
        placeholder="Tên, số điện thoại, email"
        accessibilityLabel="Tìm yêu cầu"
        value={q}
        onChangeText={setQ}
        maxLength={100}
        autoCapitalize="none"
        autoCorrect={false}
        returnKeyType="search"
        containerStyle={styles.search}
      />
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        style={styles.chips}
        contentContainerStyle={styles.chipsContent}
        keyboardShouldPersistTaps="handled"
      >
        {[null, ...typesOf(counts)].map((type) => {
          const selected = filter.type === type;
          const n = filter.closed || !counts ? "" : ` ${counts[type ?? "total"]}`;
          return (
            <TouchableOpacity
              key={type ?? "all"}
              style={[styles.chip, selected && styles.chipOn]}
              onPress={() => !selected && load({ type })}
              accessibilityRole="button"
              accessibilityState={{ selected }}
            >
              <Text style={[styles.chipText, selected && styles.chipTextOn]}>
                {type ? TYPE_LABEL[type] : "Tất cả"}
                {n}
              </Text>
            </TouchableOpacity>
          );
        })}
      </ScrollView>
      {s.notice && (
        <Text style={styles.notice} accessibilityRole="alert" accessibilityLiveRegion="polite">
          {s.notice}
        </Text>
      )}
    </View>
  );

  return (
    <Animated.FlatList
      itemLayoutAnimation={closeGap}
      style={styles.screen}
      // Stretched only for the empty state: a list as tall as the screen whatever
      // it holds never asks for its next page.
      contentContainerStyle={[styles.content, items.length === 0 && styles.stretch]}
      data={items}
      keyExtractor={(r) => r._id}
      ListHeaderComponent={header}
      ListEmptyComponent={
        s.isLoading ? (
          <LoadingState />
        ) : error ? (
          <MessageState
            icon="cloud-offline-outline"
            title={MSG_LOAD}
            text={error === MSG_LOAD ? undefined : error}
            actionLabel="Thử lại"
            onAction={() => load()}
          />
        ) : filter.q || filter.type ? (
          <MessageState
            icon="checkmark-circle-outline"
            title="Không có yêu cầu phù hợp"
            text="Thử đổi bộ lọc hoặc từ khoá."
          />
        ) : filter.closed ? (
          <MessageState
            icon="file-tray-outline"
            title="Chưa có yêu cầu nào đã đóng"
            text="Yêu cầu đã xử lý sẽ hiện ở đây."
          />
        ) : (
          <MessageState
            icon="checkmark-circle-outline"
            title="Đã xử lý hết yêu cầu"
            text="Yêu cầu mới sẽ hiện ở đây."
          />
        )
      }
      ListFooterComponent={
        items.length === 0 ? null : s.isLoadingMore ? (
          <ActivityIndicator style={styles.more} color={COLORS.primary} />
        ) : error ? (
          <TouchableOpacity
            style={styles.more}
            onPress={() => (s.hasMore ? s.loadMore() : load())}
            accessibilityRole="button"
          >
            <Text style={styles.errorText}>{error}</Text>
            <Text style={styles.retry}>Thử lại</Text>
          </TouchableOpacity>
        ) : null
      }
      renderItem={({ item }) => (
        <LeavingRow out={out && item._id === leaving?.item._id}>
          <TouchableOpacity
            style={styles.card}
            onPress={() => open(item)}
            activeOpacity={0.7}
            accessibilityRole="button"
          >
            <View style={styles.cardTop}>
              <Text style={styles.name}>{nameOf(item)}</Text>
              <TypePill request={item} />
            </View>
            <Text style={styles.summary} numberOfLines={2}>
              {summaryOf(item)}
            </Text>
            <Text style={styles.time}>{dayText(item.createdAt)}</Text>
          </TouchableOpacity>
        </LeavingRow>
      )}
      // After a failed page only "Thử lại" asks again.
      onEndReached={() => !error && s.loadMore()}
      onEndReachedThreshold={0.4}
      keyboardShouldPersistTaps="handled"
      refreshControl={
        <RefreshControl
          refreshing={s.isLoading && items.length > 0}
          onRefresh={() => load()}
          tintColor={COLORS.primary}
        />
      }
    />
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: COLORS.background },
  content: { padding: 14 },
  stretch: { flexGrow: 1 },
  tabs: {
    flexDirection: "row",
    borderBottomWidth: 1,
    borderBottomColor: colors.line,
    marginBottom: 12,
  },
  tab: {
    flex: 1,
    minHeight: 44,
    alignItems: "center",
    justifyContent: "center",
    borderBottomWidth: 3,
    borderBottomColor: "transparent",
  },
  tabOn: { borderBottomColor: COLORS.primary },
  tabText: { fontSize: 15, fontWeight: "600", color: colors.muted },
  tabTextOn: { color: COLORS.primary },
  search: { marginBottom: 10 },
  chips: { marginHorizontal: -14, marginBottom: 10, flexGrow: 0 },
  chipsContent: { gap: 8, paddingHorizontal: 14 },
  chip: {
    minHeight: 44,
    paddingHorizontal: 14,
    borderRadius: 22,
    borderWidth: 1,
    borderColor: COLORS.border,
    backgroundColor: colors.white,
    justifyContent: "center",
  },
  chipOn: { backgroundColor: COLORS.primary, borderColor: COLORS.primary },
  chipText: { fontSize: 14, fontWeight: "600", color: colors.ink },
  chipTextOn: { color: colors.white },
  notice: {
    borderRadius: 12,
    paddingVertical: 12,
    paddingHorizontal: 14,
    marginBottom: 10,
    backgroundColor: colors.amberSoft,
    color: colors.amber,
    fontSize: 14,
    lineHeight: 20,
    overflow: "hidden",
  },
  card: {
    backgroundColor: colors.white,
    borderRadius: 14,
    padding: 14,
    marginBottom: 10,
    gap: 3,
  },
  cardTop: { flexDirection: "row", justifyContent: "space-between", alignItems: "flex-start", gap: 8 },
  name: { flex: 1, fontSize: 16, fontWeight: "700", color: colors.ink },
  summary: { fontSize: 14, lineHeight: 20, color: colors.muted },
  time: { fontSize: 13, color: colors.muted },
  more: { minHeight: 56, alignItems: "center", justifyContent: "center", gap: 4 },
  errorText: { fontSize: 14, color: colors.red, textAlign: "center" },
  retry: { fontSize: 15, fontWeight: "700", color: COLORS.primary },
});
