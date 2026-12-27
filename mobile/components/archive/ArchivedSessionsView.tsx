import { useEffect, useState } from "react";
import { ActivityIndicator, FlatList, RefreshControl, StyleSheet, Text, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { Button } from "@/components/ui";
import ArchiveFilter from "@/components/archive/ArchiveFilter";
import { styles as schedule } from "@/components/schedule/styles";
import { useArchivedSessionsStore } from "@/lib/archive/archived-sessions";
import { confirmRestoreSession } from "@/lib/archive/confirm-restore-session";

/** Admin's timetable, "Đã lưu trữ" side: archived sessions with "Khôi phục". */
export default function ArchivedSessionsView({
  onClose,
  onRestored,
}: {
  onClose: () => void;
  /** The timetable has one more session: load it again. */
  onRestored: () => void;
}) {
  const { items, error, loading, load, restore } = useArchivedSessionsStore();
  const [busyId, setBusyId] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  // Another admin may have archived or restored sessions meanwhile
  useEffect(() => {
    void load();
  }, [load]);

  const reload = () => {
    setNotice(null);
    void load();
  };

  return (
    <SafeAreaView style={schedule.container} edges={["left", "right"]}>
      <View style={schedule.adminHeader}>
        <Text style={[schedule.adminTitle, styles.title]}>Lịch dạy học</Text>
        <ArchiveFilter archived onChange={(archived) => !archived && onClose()} />
      </View>

      <FlatList
        data={items ?? []}
        keyExtractor={(item) => item._id}
        contentContainerStyle={styles.content}
        refreshControl={<RefreshControl refreshing={loading && !!items} onRefresh={reload} />}
        ListHeaderComponent={
          error ? (
            <View style={styles.center}>
              <Text style={styles.error} accessibilityRole="alert">
                {error}
              </Text>
              <Button title="Thử lại" variant="outline" size="sm" onPress={reload} />
            </View>
          ) : notice ? (
            <Text style={styles.notice} accessibilityLiveRegion="polite">
              {notice}
            </Text>
          ) : null
        }
        ListEmptyComponent={
          error ? null : items ? (
            <Text style={styles.empty}>Chưa có mục nào được lưu trữ</Text>
          ) : (
            <ActivityIndicator style={styles.center} color="#3B82F6" accessibilityLabel="Đang tải" />
          )
        }
        renderItem={({ item }) => (
          <View style={styles.card}>
            <Text style={styles.name}>{item.name}</Text>
            <Text style={styles.detail}>{item.detail}</Text>
            <Text style={styles.archived}>{item.archivedText}</Text>
            <Button
              title="Khôi phục"
              variant="outline"
              size="sm"
              style={styles.button}
              loading={busyId === item._id}
              disabled={!!busyId}
              onPress={() =>
                confirmRestoreSession(item, {
                  restore,
                  setBusy: (busy) => setBusyId(busy ? item._id : null),
                  onDone: (message) => {
                    setNotice(message);
                    onRestored();
                  },
                })
              }
            />
          </View>
        )}
      />
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  title: { marginBottom: 12 },
  content: { padding: 16, paddingBottom: 100, gap: 10 },
  notice: {
    paddingHorizontal: 14,
    paddingVertical: 10,
    borderRadius: 10,
    overflow: "hidden",
    backgroundColor: "#ECFDF5",
    color: "#065F46",
    fontSize: 14,
    lineHeight: 20,
  },
  center: { paddingVertical: 24, alignItems: "center", gap: 14 },
  error: { fontSize: 14, lineHeight: 20, color: "#B91C1C", textAlign: "center" },
  empty: { paddingVertical: 40, fontSize: 14, color: "#4B5563", textAlign: "center" },
  card: {
    padding: 14,
    gap: 4,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: "#E5E7EB",
    backgroundColor: "#FFFFFF",
  },
  name: { fontSize: 16, fontWeight: "700", color: "#111827" },
  detail: { fontSize: 14, color: "#374151" },
  archived: { fontSize: 13, lineHeight: 18, color: "#4B5563" },
  button: { marginTop: 8, alignSelf: "flex-start", minHeight: 44, borderWidth: 1 },
});
