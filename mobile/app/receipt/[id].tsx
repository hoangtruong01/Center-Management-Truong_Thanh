import { useRef, useState } from "react";
import { ActivityIndicator, Alert, Image, Platform, ScrollView, StyleSheet, Text, View } from "react-native";
import { useLocalSearchParams } from "expo-router";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { MessageState, ScreenHeader } from "@/components/assignments/ui";
import { Button } from "@/components/ui/Button";
import { savePrivateFile, sharePrivateFile } from "@/lib/assignments/save-file";
import { showDone } from "@/lib/stores/done-store";
import { moneyText } from "@/lib/format/numbers";
import { useLoad } from "@/lib/home/use-load";
import { fetchReceipt, receiptFile, receiptItems, receiptLines, refundText, type Receipt } from "@/lib/payments/receipts";
import { colors } from "@/lib/theme/colors";

/** One receipt: read it here, keep the PDF on the phone or send it on. */
export default function ReceiptScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { bottom } = useSafeAreaInsets();
  const { data, failed, reload } = useLoad(id, () => fetchReceipt(id));
  const [busy, setBusy] = useState<"save" | "share" | null>(null);
  const inFlight = useRef(false);

  if (!data || "none" in data) {
    return (
      <View style={styles.screen}>
        <ScreenHeader title="Biên lai" />
        {data ? (
          <MessageState icon="receipt-outline" title="Không có biên lai" text={data.none} />
        ) : failed ? (
          <MessageState icon="cloud-offline-outline" title="Chưa tải được biên lai" text="Kiểm tra mạng rồi thử lại." actionLabel="Thử lại" onAction={reload} />
        ) : !id ? (
          <MessageState icon="receipt-outline" title="Không tìm thấy biên lai" />
        ) : (
          <ActivityIndicator size="large" color={colors.brand} style={styles.wait} />
        )}
      </View>
    );
  }

  const { receipt } = data;
  const run = async (what: "save" | "share") => {
    if (inFlight.current) return;
    inFlight.current = true;
    setBusy(what);
    try {
      const { path, options } = receiptFile(id, receipt.receiptNo);
      if (what === "share") await sharePrivateFile(path, options);
      else if (await savePrivateFile(path, options)) showDone("Đã lưu biên lai vào máy");
    } catch (error) {
      Alert.alert("Chưa lấy được tệp biên lai", error instanceof Error ? error.message : "Vui lòng thử lại sau.");
    } finally {
      inFlight.current = false;
      setBusy(null);
    }
  };

  return (
    <View style={styles.screen}>
      <ScreenHeader title="Biên lai" subtitle={receipt.receiptNo ?? undefined} />
      <ScrollView contentContainerStyle={styles.content}>
        <Paper receipt={receipt} />
      </ScrollView>
      <View style={[styles.actions, { paddingBottom: 12 + bottom }]}>
        {/* On an iPhone the share sheet is also where a file is saved */}
        {Platform.OS !== "ios" && (
          <Button title="Tải về" variant="outline" onPress={() => run("save")} loading={busy === "save"} disabled={busy !== null} style={styles.act} />
        )}
        <Button title={Platform.OS === "ios" ? "Lưu hoặc gửi" : "Gửi"} onPress={() => run("share")} loading={busy === "share"} disabled={busy !== null} style={styles.act} />
      </View>
    </View>
  );
}

function Paper({ receipt: r }: { receipt: Receipt }) {
  const refund = refundText(r);
  const items = receiptItems(r);
  return (
    <View style={styles.paper}>
      <View style={styles.center}>
        <Image source={require("../../assets/images/icon.png")} style={styles.logo} accessibilityIgnoresInvertColors aria-hidden />
        <View style={styles.words}>
          <Text style={styles.name}>{r.centerName || "Giáo dục Trường Thành"}</Text>
          {[r.branchName, r.address, r.hotline && `Hotline: ${r.hotline}`].filter(Boolean).map((line) => (
            <Text key={line} style={styles.small}>
              {line}
            </Text>
          ))}
        </View>
      </View>
      <Text style={styles.title} accessibilityRole="header">
        Biên lai thu học phí
      </Text>
      <Text style={styles.number}>Số: {r.receiptNo}</Text>
      {!!refund && <Text style={styles.refund}>{refund}</Text>}
      <View style={styles.lines}>
        {receiptLines(r).map((line) => (
          <View key={line.label} style={styles.line} accessible>
            <Text style={styles.label}>{line.label}</Text>
            <Text style={styles.value}>{line.value}</Text>
          </View>
        ))}
      </View>
      {items.length > 0 && (
        <View style={styles.items}>
          {items.map((i, n) => (
            <View key={`${i.label}-${n}`} style={styles.line} accessible>
              <Text style={styles.item}>{i.label}</Text>
              <Text style={styles.itemMoney}>{i.value}</Text>
            </View>
          ))}
        </View>
      )}
      <View style={styles.total}>
        <Text style={styles.totalText}>Số tiền</Text>
        <Text style={styles.totalMoney}>{moneyText(r.amount)}</Text>
      </View>
      {!!r.amountInWords && <Text style={styles.small}>Bằng chữ: {r.amountInWords}</Text>}
      <Text style={[styles.small, styles.note]}>Biên lai nội bộ, không thay hóa đơn thuế.</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.page },
  wait: { marginTop: 48 },
  content: { padding: 16 },
  paper: { gap: 12, padding: 20, borderRadius: 16, backgroundColor: colors.white, borderWidth: 1, borderColor: colors.line },
  center: { flexDirection: "row", gap: 12, paddingBottom: 12, borderBottomWidth: 1, borderBottomColor: colors.line },
  logo: { width: 44, height: 44, borderRadius: 10 },
  words: { flex: 1, gap: 2 },
  name: { fontSize: 15, fontWeight: "800", color: colors.ink },
  small: { fontSize: 13, lineHeight: 18, color: colors.muted },
  note: { textAlign: "center" },
  title: { fontSize: 19, fontWeight: "800", color: colors.ink, textAlign: "center" },
  number: { fontSize: 15, fontWeight: "700", color: colors.ink, textAlign: "center", marginTop: -8 },
  refund: { alignSelf: "center", borderRadius: 10, paddingHorizontal: 12, paddingVertical: 6, overflow: "hidden", fontSize: 14, fontWeight: "700", color: colors.amber, backgroundColor: colors.amberSoft },
  lines: { gap: 8 },
  line: { flexDirection: "row", gap: 12 },
  label: { width: 84, fontSize: 14, lineHeight: 20, color: colors.muted },
  value: { flex: 1, fontSize: 14, lineHeight: 20, fontWeight: "600", color: colors.ink },
  items: { gap: 8, paddingTop: 12, borderTopWidth: 1, borderTopColor: colors.line },
  item: { flex: 1, fontSize: 14, lineHeight: 20, color: colors.ink },
  itemMoney: { fontSize: 14, lineHeight: 20, fontWeight: "700", color: colors.ink },
  total: { flexDirection: "row", flexWrap: "wrap", justifyContent: "space-between", alignItems: "center", gap: 8, paddingTop: 12, borderTopWidth: 1, borderTopColor: colors.line },
  totalText: { fontSize: 15, fontWeight: "600", color: colors.ink },
  totalMoney: { fontSize: 22, fontWeight: "800", color: colors.ink },
  actions: { flexDirection: "row", gap: 12, paddingHorizontal: 16, paddingTop: 12, backgroundColor: colors.white, borderTopWidth: 1, borderTopColor: colors.line },
  act: { flex: 1 },
});
