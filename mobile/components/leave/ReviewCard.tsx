import { StyleSheet, Text, TouchableOpacity, View } from "react-native";
import { router } from "expo-router";
import { styles as ui } from "@/components/assignments/ui";
import { Button } from "@/components/ui";
import type { LeaveRequest } from "@/lib/leave/api";
import { lessonsText, REASON_TEXT, sentText } from "@/lib/leave/text";
import { colors } from "@/lib/theme/colors";

interface ButtonsProps {
  busy: boolean;
  onApprove: () => void;
  onReject: () => void;
}

/** "Từ chối" and "Duyệt": approving asks nothing more. */
export const ReviewButtons = ({ busy, onApprove, onReject }: ButtonsProps) => (
  <View style={styles.pair}>
    <Button title="Từ chối" variant="outline" onPress={onReject} disabled={busy} style={styles.reject} textStyle={styles.rejectText} />
    <Button title="Duyệt" onPress={onApprove} loading={busy} style={styles.half} />
  </View>
);

/** A request waiting for the teacher. */
export function ReviewCard({ item, ...buttons }: { item: LeaveRequest } & ButtonsProps) {
  const name = item.student?.name ?? "Học sinh";
  return (
    <View style={ui.card}>
      <TouchableOpacity
        style={styles.press}
        onPress={() => router.push({ pathname: "/leave/[id]", params: { id: item._id } })}
        accessibilityRole="button"
        accessibilityLabel={`${name}, ${lessonsText(item.lessons)}. Xem đơn`}
      >
        <Text style={styles.name}>{name}</Text>
        {item.class && <Text style={styles.muted}>{item.class.name}</Text>}
        <Text style={styles.text}>{lessonsText(item.lessons)}</Text>
        <Text style={styles.text}>
          <Text style={styles.bold}>{REASON_TEXT[item.reason]}.</Text> {item.note}
        </Text>
        <Text style={styles.muted}>{sentText(item)}</Text>
        {item.images.length > 0 && <Text style={styles.link}>Xem {item.images.length} ảnh kèm</Text>}
      </TouchableOpacity>
      {item.canReview && <ReviewButtons {...buttons} />}
    </View>
  );
}

const styles = StyleSheet.create({
  press: { gap: 4 },
  name: { fontSize: 16, fontWeight: "700", color: colors.ink },
  text: { fontSize: 15, lineHeight: 21, color: colors.ink },
  bold: { fontWeight: "700" },
  muted: { fontSize: 13, color: colors.muted },
  link: { fontSize: 14, fontWeight: "700", color: colors.brandDark, paddingTop: 4 },
  pair: { flexDirection: "row", gap: 10 },
  half: { flex: 1 },
  reject: { flex: 1, borderWidth: 1, borderColor: colors.red },
  rejectText: { color: colors.red },
});
