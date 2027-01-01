import { StyleSheet, Text, View } from "react-native";
import { Chip } from "@/components/home/HomeCard";
import { formatDateVN, toDate } from "@/lib/format/date";
import { feeChip, feeTitle } from "@/lib/payments/student-fees";
import type { StudentPaymentRequest } from "@/lib/stores/payment-requests-store";
import { colors } from "@/lib/theme/colors";

const NOTES: Partial<Record<StudentPaymentRequest["status"], string>> = {
  paid: "Không cần đóng lại.",
  cancelled: "Trung tâm đã huỷ khoản này, không cần đóng.",
  waived: "Khoản này được miễn, không cần đóng.",
};

/** The fee a notification was about, when there is nothing left to pay. */
export function ClosedFeeNote({ fee }: { fee: StudentPaymentRequest }) {
  const note = NOTES[fee.status];
  const chip = feeChip(fee);
  if (!note) return null;
  return (
    <View style={styles.box} accessibilityRole="alert">
      <View style={styles.words}>
        <Text style={styles.title}>{feeTitle(fee)}</Text>
        <Text style={styles.note}>
          {fee.status === "paid" && toDate(fee.paidAt) ? `Đóng ngày ${formatDateVN(fee.paidAt)}. ` : ""}
          {note}
        </Text>
      </View>
      {chip && <Chip {...chip} />}
    </View>
  );
}

const styles = StyleSheet.create({
  box: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    marginHorizontal: 16,
    marginTop: 16,
    paddingHorizontal: 16,
    paddingVertical: 12,
    borderRadius: 16,
    backgroundColor: colors.white,
  },
  words: { flex: 1, gap: 2 },
  title: { fontSize: 15, fontWeight: "700", color: colors.ink },
  note: { fontSize: 13, lineHeight: 18, color: colors.muted },
});
