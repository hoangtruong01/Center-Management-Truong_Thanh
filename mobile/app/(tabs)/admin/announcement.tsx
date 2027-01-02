import { useEffect, useState } from "react";
import { Alert, ScrollView, StyleSheet, Text, View } from "react-native";
import { useLocalSearchParams } from "expo-router";
import { MessageState } from "@/components/assignments/ui";
import { Button, IconTile } from "@/components/ui";
import { readText, sentToText } from "@/lib/announcements/announcements";
import { friendlyError } from "@/lib/errors";
import { formatDateTimeVN } from "@/lib/format/date";
import { useAnnouncementsStore } from "@/lib/stores/announcements-store";
import { showDone } from "@/lib/stores/done-store";
import { colors } from "@/lib/theme/colors";

/** One announcement of the centre, and "Thu hồi" (NTF-20). */
export default function AnnouncementScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const item = useAnnouncementsStore((s) => s.items.find((a) => a.id === id));
  const { refresh, recall } = useAnnouncementsStore.getState();
  const [busy, setBusy] = useState(false);

  // Read by more people since the list was loaded; the list's numbers stay when this fails
  useEffect(() => {
    if (id) refresh(id).catch(() => {});
  }, [id, refresh]);

  if (!item) return <MessageState icon="megaphone-outline" title="Không thấy thông báo này" text="Quay lại danh sách rồi mở lại." />;

  const doRecall = async () => {
    setBusy(true);
    try {
      await recall(item.id);
      showDone("Đã thu hồi thông báo");
    } catch (error) {
      Alert.alert("Chưa thu hồi được", friendlyError(error, "Vui lòng thử lại."));
    } finally {
      setBusy(false);
    }
  };
  const ask = () =>
    Alert.alert(
      "Thu hồi thông báo này?",
      "Thông báo biến mất khỏi danh sách của mọi người. Ai đã đọc thì vẫn biết nội dung.",
      [
        { text: "Không", style: "cancel" },
        { text: "Thu hồi", style: "destructive", onPress: () => void doRecall() },
      ],
    );

  const facts = [
    ["Người nhận", sentToText(item)],
    ["Gửi lúc", formatDateTimeVN(item.sentAt)],
    ["Người gửi", item.sentBy?.name],
    ["Đã đọc", readText(item).replace(" đã đọc", "")],
    ["Thu hồi lúc", item.recalledAt && formatDateTimeVN(item.recalledAt)],
  ].filter(([, value]) => value);

  return (
    <ScrollView style={styles.screen} contentContainerStyle={styles.content}>
      <View style={styles.card}>
        <IconTile name="megaphone" tone={item.recalledAt ? "gray" : "brand"} />
        <Text style={styles.title} accessibilityRole="header">
          {item.title}
        </Text>
        <Text style={styles.body} selectable>
          {item.body}
        </Text>
      </View>
      <View style={styles.card}>
        {facts.map(([label, value]) => (
          <View key={label} style={styles.fact}>
            <Text style={styles.label}>{label}</Text>
            <Text style={styles.value}>{value}</Text>
          </View>
        ))}
      </View>
      {item.recalledAt ? (
        <View style={styles.card}>
          <Text style={styles.recalled}>Đã thu hồi</Text>
          <Text style={styles.label}>Người nhận không còn thấy thông báo này.</Text>
        </View>
      ) : (
        <Button title="Thu hồi" variant="danger" onPress={ask} loading={busy} />
      )}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.page },
  content: { padding: 16, paddingBottom: 32, gap: 12 },
  card: { borderRadius: 16, backgroundColor: colors.white, padding: 16, gap: 10 },
  title: { fontSize: 18, lineHeight: 25, fontWeight: "800", color: colors.ink },
  body: { fontSize: 15, lineHeight: 23, color: colors.ink },
  fact: { flexDirection: "row", gap: 12 },
  label: { minWidth: 96, fontSize: 14, lineHeight: 20, color: colors.muted },
  value: { flex: 1, fontSize: 14, lineHeight: 20, fontWeight: "600", color: colors.ink },
  recalled: { fontSize: 15, fontWeight: "700", color: colors.ink },
});
