import { useEffect, useRef, useState } from "react";
import { StyleSheet, Text, View } from "react-native";
import { router } from "expo-router";
import { Chip, HomeCard, HomeRow, RowButton } from "@/components/home/HomeCard";
import { useLoad } from "@/lib/home/use-load";
import { moneyText } from "@/lib/format/numbers";
import { fetchReceived, paymentWords, receiptNoOf, refundText } from "@/lib/payments/receipts";
import type { StudentPaymentRequest } from "@/lib/stores/payment-requests-store";
import { colors } from "@/lib/theme/colors";

const SHOWN = 3;

interface Props {
  userId?: string;
  fees: StudentPaymentRequest[];
  parent: boolean;
  /** Changes each time the fees are loaded; 0: not yet. */
  version: number;
}

/** "Đã thanh toán": money the center has received, each with its receipt. Nothing when there is none. */
export function PaidPayments({ userId, fees, parent, version }: Props) {
  const { data, failed, reload } = useLoad(version ? userId : undefined, fetchReceived);
  const [all, setAll] = useState(false);
  const loaded = useRef(version);
  useEffect(() => {
    if (version === loaded.current) return;
    const again = loaded.current > 0;
    loaded.current = version;
    if (again) void reload();
  }, [version, reload]);

  if (!failed && !data?.length) return null;
  const rows = all ? (data ?? []) : (data ?? []).slice(0, SHOWN);
  const hidden = (data?.length ?? 0) - rows.length;
  return (
    <HomeCard title="Đã thanh toán" failed={failed && !data} onRetry={reload}>
      {rows.map((p) => {
        const words = paymentWords(p, fees, parent);
        const no = receiptNoOf(p);
        const refund = refundText(p);
        return (
          <HomeRow
            key={p._id}
            title={words.title}
            detail={words.detail}
            below={
              <View style={styles.below}>
                <View style={styles.money}>
                  <Text style={styles.amount}>{moneyText(p.amount)}</Text>
                  {!!no && <Chip text={no} tone="green" />}
                  {!!refund && <Chip text={refund} tone="amber" />}
                </View>
                {!!no && (
                  <RowButton text="Biên lai" label={`Xem biên lai ${no}`} main={false} onPress={() => router.push({ pathname: "/receipt/[id]", params: { id: p._id } })} />
                )}
              </View>
            }
          />
        );
      })}
      {hidden > 0 && <HomeRow title={`Xem thêm ${hidden} lần thanh toán`} onPress={() => setAll(true)} />}
    </HomeCard>
  );
}

const styles = StyleSheet.create({
  below: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 10, marginTop: 4 },
  money: { flexShrink: 1, alignItems: "flex-start", gap: 4 },
  amount: { fontSize: 16, fontWeight: "800", color: colors.ink },
});
