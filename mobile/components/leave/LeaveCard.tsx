import { StyleSheet, Text, TouchableOpacity, View } from "react-native";
import { router } from "expo-router";
import { Pill, styles as ui } from "@/components/assignments/ui";
import type { LeaveRequest } from "@/lib/leave/api";
import { answerFrom, historyText, lessonText, REASON_TEXT, STATUS_PILL } from "@/lib/leave/text";
import { colors } from "@/lib/theme/colors";

/** One request in the parent's list, or an answered one in the teacher's. */
export function LeaveCard({ item, busy = false, onCancel }: { item: LeaveRequest; busy?: boolean; onCancel?: () => void }) {
  const title = [item.student?.name, item.class?.name].filter(Boolean).join(" · ");
  const pill = STATUS_PILL[item.status];
  return (
    <View style={ui.card}>
      <TouchableOpacity
        style={styles.press}
        onPress={() => router.push({ pathname: "/leave/[id]", params: { id: item._id } })}
        accessibilityRole="button"
        accessibilityLabel={`${title}, ${pill.label}. Xem đơn`}
      >
        <View style={styles.top}>
          <Text style={styles.title}>{title}</Text>
          <Pill pill={pill} />
        </View>
        {item.lessons.map((l) => (
          <Text key={l.startTime} style={styles.text}>
            {lessonText(l.startTime)}
          </Text>
        ))}
        <Text style={styles.muted}>{[REASON_TEXT[item.reason], historyText(item)].filter(Boolean).join(". ")}</Text>
        {item.status === "rejected" && <LeaveAnswer item={item} />}
      </TouchableOpacity>
      {item.canCancel && onCancel && <CancelButton busy={busy} onPress={onCancel} />}
    </View>
  );
}

export const LeaveAnswer = ({ item }: { item: LeaveRequest }) =>
  item.rejectReason ? (
    <Text style={styles.answer}>
      <Text style={styles.bold}>{answerFrom(item)}</Text> {item.rejectReason}
    </Text>
  ) : null;

export const CancelButton = ({ busy, onPress }: { busy: boolean; onPress: () => void }) => (
  <TouchableOpacity
    style={[styles.cancel, busy && styles.busy]}
    onPress={onPress}
    disabled={busy}
    accessibilityRole="button"
    accessibilityState={{ busy }}
  >
    <Text style={styles.cancelText}>{busy ? "Đang huỷ…" : "Huỷ đơn"}</Text>
  </TouchableOpacity>
);

const styles = StyleSheet.create({
  press: { gap: 6 },
  top: { flexDirection: "row", alignItems: "flex-start", justifyContent: "space-between", gap: 8 },
  title: { flex: 1, fontSize: 15, fontWeight: "700", color: colors.ink },
  text: { fontSize: 15, color: colors.ink },
  muted: { fontSize: 13, color: colors.muted },
  bold: { fontWeight: "700" },
  answer: { fontSize: 14, lineHeight: 20, color: colors.red, backgroundColor: colors.redSoft, borderRadius: 10, paddingHorizontal: 12, paddingVertical: 8 },
  cancel: {
    minHeight: 44,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: colors.red,
    alignItems: "center",
    justifyContent: "center",
  },
  busy: { opacity: 0.6 },
  cancelText: { fontSize: 15, fontWeight: "700", color: colors.red },
});
