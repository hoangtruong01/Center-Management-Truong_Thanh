import { StyleSheet, Text, View } from "react-native";
import { Chip, HomeCard } from "@/components/home/HomeCard";
import { Segments } from "@/components/ui/Choice";
import { ACTION_TEXT, actionOf, amountOf, CASH_PENDING, leftToPay, type Choices, type LeavePreview, type UnpaidCharge } from "@/lib/learning/change";
import { formatDateVN, toDate } from "@/lib/format/date";
import { moneyText } from "@/lib/format/numbers";
import { colors } from "@/lib/theme/colors";

interface Props {
  preview: LeavePreview | null;
  failed: boolean;
  onRetry: () => void;
  choices: Choices;
  onChoose: (next: Choices) => void;
  disabled: boolean;
}

function detailOf(c: UnpaidCharge, onlyCancel: boolean): string {
  if (c.blockedReason) return "Đang chờ xác nhận tiền mặt";
  if (onlyCancel) return "Chưa học buổi nào nên tự huỷ";
  const held = c.totalSessions ? `Đã học ${c.heldSessions ?? 0}/${c.totalSessions} buổi` : "";
  return [held, toDate(c.dueDate) && `Hạn ${formatDateVN(c.dueDate)}`].filter(Boolean).join(". ");
}

/** The unpaid fees of the classes being left, and what to do with each. */
export function UnpaidCharges({ preview, failed, onRetry, choices, onChoose, disabled }: Props) {
  const many = (preview?.classes.length ?? 0) > 1;
  const rows = (preview?.classes ?? []).flatMap((cls) => cls.unpaid.map((charge) => ({ charge, className: cls.className })));
  return (
    <HomeCard title="Khoản chưa đóng" loading={!preview && !failed} rows={2} failed={failed} onRetry={onRetry} empty={!rows.length && "Không còn khoản nào chưa đóng."}>
      {preview?.blocked && (
        <Text style={styles.blocked} accessibilityRole="alert">
          {CASH_PENDING}
        </Text>
      )}
      {rows.map(({ charge, className }) => {
        const action = actionOf(charge, choices);
        const onlyCancel = charge.allowedActions.length === 1 && charge.allowedActions[0] === "cancel";
        return (
          <View key={charge.studentPaymentRequestId} style={styles.charge}>
            <View style={styles.head}>
              <View style={styles.words}>
                <Text style={styles.title}>{charge.title}</Text>
                {many && <Text style={styles.detail}>{className}</Text>}
                <Text style={styles.detail}>{detailOf(charge, onlyCancel)}</Text>
              </View>
              <View style={styles.end}>
                <Text style={[styles.money, action === "cancel" && styles.gone]}>
                  {moneyText(action === "cancel" ? charge.finalAmount : amountOf(charge, action))}
                </Text>
                {charge.overdue && <Chip text="Quá hạn" tone="red" />}
              </View>
            </View>
            {charge.allowedActions.length > 1 && !charge.blockedReason && (
              <Segments
                label={`Cách tính ${charge.title}`}
                options={charge.allowedActions.map((value) => ({ value, text: ACTION_TEXT[value] }))}
                value={action}
                onChange={(next) => onChoose({ ...choices, [charge.studentPaymentRequestId]: next })}
                disabled={disabled}
              />
            )}
          </View>
        );
      })}
      {preview && rows.length > 0 && (
        <View style={styles.total}>
          <Text style={styles.title}>Phụ huynh còn phải đóng</Text>
          <Text style={styles.sum}>{moneyText(leftToPay(preview, choices))}</Text>
        </View>
      )}
    </HomeCard>
  );
}

const styles = StyleSheet.create({
  blocked: { fontSize: 14, lineHeight: 20, color: colors.red },
  charge: { gap: 10 },
  head: { flexDirection: "row", gap: 12 },
  words: { flex: 1, gap: 2 },
  title: { fontSize: 15, fontWeight: "700", color: colors.ink },
  detail: { fontSize: 13, lineHeight: 18, color: colors.muted },
  end: { alignItems: "flex-end", gap: 4 },
  money: { fontSize: 15, fontWeight: "800", color: colors.ink },
  gone: { color: colors.muted, textDecorationLine: "line-through" },
  total: {
    flexDirection: "row",
    flexWrap: "wrap",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 8,
    paddingTop: 12,
    borderTopWidth: 1,
    borderTopColor: colors.line,
  },
  sum: { fontSize: 18, fontWeight: "800", color: colors.ink },
});
