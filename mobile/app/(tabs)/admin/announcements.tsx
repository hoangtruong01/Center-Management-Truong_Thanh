import { useEffect, useState } from "react";
import { FlatList, RefreshControl, StyleSheet, Text, View } from "react-native";
import { router } from "expo-router";
import LoadMoreFooter from "@/components/LoadMoreFooter";
import { LoadingState, MessageState } from "@/components/assignments/ui";
import { Bar, Chip } from "@/components/home/HomeCard";
import { Button, IconTile, Input } from "@/components/ui";
import { PressScale } from "@/components/ui/PressScale";
import { readText, sentToText, type Announcement } from "@/lib/announcements/announcements";
import { formatDateTimeVN } from "@/lib/format/date";
import { useAnnouncementsStore } from "@/lib/stores/announcements-store";
import { colors } from "@/lib/theme/colors";

const write = () => router.push("/(tabs)/admin/announcement-form");

/** "Thông báo": announcements sent by the centre (NTF-20). */
export default function AnnouncementsScreen() {
  const { items, q, nextCursor, loaded, loading, failed, loadingMore, moreFailed, load, loadMore } = useAnnouncementsStore();
  const [text, setText] = useState(q);

  useEffect(() => {
    void load();
  }, [load]);
  useEffect(() => {
    const timer = setTimeout(() => {
      if (text.trim() !== useAnnouncementsStore.getState().q) void load(text.trim());
    }, 400);
    return () => clearTimeout(timer);
  }, [text, load]);

  if (!loaded && !failed) return <LoadingState />;
  if (!loaded)
    return (
      <MessageState icon="cloud-offline-outline" title="Chưa tải được danh sách thông báo" text="Kiểm tra mạng rồi thử lại." actionLabel="Thử lại" onAction={() => load()} />
    );
  if (!items.length && !q && !loading && !failed)
    return (
      <MessageState
        icon="megaphone-outline"
        title="Chưa gửi thông báo nào"
        text="Soạn thông báo để báo lịch nghỉ, họp phụ huynh hoặc việc chung của trung tâm."
        actionLabel="Soạn thông báo"
        onAction={write}
      />
    );

  return (
    <FlatList
      style={styles.screen}
      contentContainerStyle={styles.content}
      data={items}
      keyExtractor={(a) => a.id}
      renderItem={({ item }) => <Row item={item} />}
      keyboardShouldPersistTaps="handled"
      refreshControl={<RefreshControl refreshing={loading} onRefresh={() => load()} tintColor={colors.brand} />}
      onEndReached={() => !moreFailed && loadMore()}
      onEndReachedThreshold={0.5}
      ListHeaderComponent={
        <View style={styles.head}>
          <Button title="Soạn thông báo" onPress={write} />
          <Input
            icon="search"
            value={text}
            onChangeText={setText}
            placeholder="Tìm theo tiêu đề, nội dung"
            accessibilityLabel="Tìm thông báo"
            returnKeyType="search"
            containerStyle={styles.search}
          />
          <Text style={styles.title} accessibilityRole="header">
            Đã gửi
          </Text>
        </View>
      }
      ListEmptyComponent={loading || failed ? null : <Text style={styles.none}>Không có thông báo nào khớp &quot;{q}&quot;.</Text>}
      ListFooterComponent={
        <LoadMoreFooter
          loading={loadingMore}
          error={failed ? "Chưa tải được danh sách mới." : moreFailed ? "Chưa tải được thông báo cũ hơn." : null}
          onRetry={() => (failed ? load() : loadMore())}
          endText={items.length && !nextCursor && !loading ? "Đã hết danh sách" : undefined}
        />
      }
    />
  );
}

function Row({ item }: { item: Announcement }) {
  const recalled = !!item.recalledAt;
  return (
    <PressScale
      style={styles.row}
      onPress={() => router.push({ pathname: "/(tabs)/admin/announcement", params: { id: item.id } })}
      accessibilityLabel={[item.title, sentToText(item), formatDateTimeVN(item.sentAt), recalled ? "Đã thu hồi" : readText(item)].join(". ")}
    >
      <IconTile name="megaphone" tone={recalled ? "gray" : "brand"} />
      <View style={styles.words}>
        <Text style={styles.rowTitle}>{item.title}</Text>
        <Text style={styles.small}>{sentToText(item)}</Text>
        <Text style={styles.small}>{formatDateTimeVN(item.sentAt)}</Text>
        {recalled ? (
          <View style={styles.chip}>
            <Chip text="Đã thu hồi" />
          </View>
        ) : (
          <>
            <Text style={styles.read}>{readText(item)}</Text>
            <Bar part={item.recipientCount ? item.readCount / item.recipientCount : 0} />
          </>
        )}
      </View>
    </PressScale>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.page },
  content: { padding: 16, paddingBottom: 32, gap: 10 },
  head: { gap: 12 },
  search: { marginBottom: 0 },
  title: { fontSize: 17, fontWeight: "800", color: colors.ink, marginTop: 4 },
  none: { fontSize: 14, color: colors.muted },
  row: { flexDirection: "row", gap: 12, borderRadius: 16, backgroundColor: colors.white, padding: 14 },
  words: { flex: 1, gap: 2 },
  rowTitle: { fontSize: 15, fontWeight: "700", color: colors.ink },
  small: { fontSize: 13, lineHeight: 18, color: colors.muted },
  read: { marginTop: 4, fontSize: 13, fontWeight: "700", color: colors.ink },
  chip: { alignSelf: "flex-start", marginTop: 6 },
});
