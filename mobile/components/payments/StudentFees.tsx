import { StyleSheet, Text, View } from "react-native";
import { Chip, HomeCard, HomeRow, RowButton } from "@/components/home/HomeCard";
import { SubjectTile } from "@/components/ui/icons";
import { moneyText } from "@/lib/format/numbers";
import { isOpenFee } from "@/lib/payments/children-summary";
import { feeChip, feeDetail, feeTitle, openFees, paidTotal, scholarshipNow } from "@/lib/payments/student-fees";
import type { StudentPaymentRequest } from "@/lib/stores/payment-requests-store";
import { colors } from "@/lib/theme/colors";

/** "Đã thanh toán" and "Học bổng", under the amount to pay. null: not known yet. */
export function StudentFeeNumbers({ fees }: { fees: StudentPaymentRequest[] | null }) {
  const numbers = [
    ["Đã thanh toán", fees ? moneyText(paidTotal(fees)) : "—"],
    ["Học bổng", fees ? scholarshipNow(fees) : "—"],
  ];
  return (
    <View style={styles.numbers}>
      {numbers.map(([label, value]) => (
        <View key={label} style={styles.number} accessible accessibilityLabel={`${label}: ${value === "—" ? "chưa có" : value}`}>
          <Text style={styles.label}>{label}</Text>
          <Text style={styles.value} numberOfLines={1} adjustsFontSizeToFit>
            {value}
          </Text>
        </View>
      ))}
    </View>
  );
}

interface StudentFeesProps {
  fees: StudentPaymentRequest[] | null;
  /** Also the paid and cancelled ones. */
  all: boolean;
  failed: boolean;
  onRetry: () => void;
  onPay: (fee: StudentPaymentRequest) => void;
}

/** The fees row by row; the ones to pay start with the nearest due date. */
export function StudentFees({ fees, all, failed, onRetry, onPay }: StudentFeesProps) {
  const open = openFees(fees ?? []);
  const rows = all ? [...open, ...(fees ?? []).filter((f) => !isOpenFee(f))] : open;
  return (
    <HomeCard
      title={all ? "Tất cả khoản" : "Khoản cần đóng"}
      loading={!fees && !failed}
      failed={!fees && failed}
      onRetry={onRetry}
      empty={
        rows.length === 0 &&
        (all ? "Chưa có khoản học phí nào." : "Không có khoản cần thanh toán. Có khoản mới thì khoản đó hiện ở đây.")
      }
    >
      {rows.map((fee, i) => {
        const chip = feeChip(fee);
        return (
          <HomeRow
            key={fee._id}
            lead={<SubjectTile subject={fee.classSubject || fee.className} />}
            title={feeTitle(fee)}
            detail={feeDetail(fee)}
            below={
              <View style={styles.pay}>
                <View style={styles.money}>
                  <Text style={[styles.amount, fee.status === "waived" && styles.waived]}>{moneyText(fee.finalAmount)}</Text>
                  {chip && <Chip {...chip} />}
                </View>
                {isOpenFee(fee) && (
                  <RowButton text="Thanh toán" label={`Thanh toán ${feeTitle(fee)}`} main={i === 0} onPress={() => onPay(fee)} />
                )}
              </View>
            }
          />
        );
      })}
    </HomeCard>
  );
}

const styles = StyleSheet.create({
  numbers: { flexDirection: "row", gap: 12, marginHorizontal: 16, marginTop: 12 },
  number: { flex: 1, backgroundColor: colors.white, borderRadius: 16, paddingHorizontal: 14, paddingVertical: 12, gap: 2 },
  label: { fontSize: 13, color: colors.muted },
  value: { fontSize: 18, lineHeight: 24, fontWeight: "800", color: colors.ink },
  pay: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 10, marginTop: 4 },
  money: { flexShrink: 1, alignItems: "flex-start", gap: 4 },
  /** The amount before the fee was waived. */
  waived: { color: colors.muted, textDecorationLine: "line-through" },
  amount: { fontSize: 16, fontWeight: "800", color: colors.ink },
});
