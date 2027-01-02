import { StyleSheet, Text, View } from "react-native";
import { Button, IconTile } from "@/components/ui";
import { formatDateTimeVN } from "@/lib/format/date";
import { colors } from "@/lib/theme/colors";

interface Props {
  title: string;
  content: string;
  sentAt: unknown;
  onBack: () => void;
}

/** An announcement of the centre, in full (NTF-20). */
export function AnnouncementDetail({ title, content, sentAt, onBack }: Props) {
  return (
    <View style={styles.page}>
      <View style={styles.card}>
        <IconTile name="megaphone" size={48} />
        <Text style={styles.title} accessibilityRole="header">
          {title}
        </Text>
        <Text style={styles.body} selectable>
          {content}
        </Text>
        <Text style={styles.from}>{formatDateTimeVN(sentAt)} · Giáo dục Trường Thành</Text>
      </View>
      <Button title="Xem tất cả thông báo" variant="outline" onPress={onBack} />
    </View>
  );
}

const styles = StyleSheet.create({
  page: { gap: 16, paddingBottom: 32 },
  card: { borderRadius: 16, backgroundColor: colors.white, padding: 16, gap: 12 },
  title: { fontSize: 20, lineHeight: 28, fontWeight: "800", color: colors.ink },
  body: { fontSize: 16, lineHeight: 25, color: colors.ink },
  from: { fontSize: 13, lineHeight: 18, color: colors.muted },
});
