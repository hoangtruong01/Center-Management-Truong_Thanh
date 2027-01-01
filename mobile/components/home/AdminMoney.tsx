/** Money of the centre on the admin home: by month, and the totals of one branch. */
import { useEffect, useState } from "react";
import { KeyboardAvoidingView, Modal, Platform, ScrollView, StyleSheet, Text, View } from "react-native";
import { router } from "expo-router";
import { Ionicons } from "@expo/vector-icons";
import ExpenseDateField from "@/components/finance/ExpenseDateField";
import { Button } from "@/components/ui/Button";
import { IconTile, type DuoName } from "@/components/ui/icons";
import { Input } from "@/components/ui/Input";
import { PressScale } from "@/components/ui/PressScale";
import { isBranchOpen } from "@/lib/branches/status";
import { toLocalDateString } from "@/lib/date";
import { friendlyError } from "@/lib/errors";
import { checkExpenseDate } from "@/lib/finance/expense";
import { compactMoney } from "@/lib/format/numbers";
import { moneyByMonth } from "@/lib/home/admin";
import { useBranchesStore, useFinanceStore } from "@/lib/stores";
import { showDone } from "@/lib/stores/done-store";
import { colors, type Tone } from "@/lib/theme/colors";
import { HomeCard, HomeRow, RowButton } from "./HomeCard";

const CHART_HEIGHT = 120;

export function AdminMoney({ year, version }: { year: number; version: number }) {
  const { dashboard, error, fetchDashboard } = useFinanceStore();
  const branches = useBranchesStore((s) => s.branches);
  const [branch, setBranch] = useState("ALL");
  const [picking, setPicking] = useState(false);
  const [adding, setAdding] = useState(false);
  const load = () => fetchDashboard(branch, year);

  useEffect(() => {
    void fetchDashboard(branch, year);
  }, [branch, year, version, fetchDashboard]);

  // The store keeps the last answer: never show one branch under the name of another
  const shown = dashboard?.branchId === branch && dashboard.year === year ? dashboard : null;
  const state = { loading: !shown && !error, failed: !shown && !!error, onRetry: load };
  const months = moneyByMonth(shown?.chart);
  const most = Math.max(1, ...months.flatMap((m) => [m.revenue, m.expense]));
  const options = [{ _id: "ALL", name: "Tất cả cơ sở" }, ...branches];
  const branchName = options.find((b) => b._id === branch)?.name ?? "Chọn cơ sở";
  // An expense belongs to one branch that is still open; a closed one is view only
  const canAdd = isBranchOpen(branches.find((b) => b._id === branch));
  const total = (icon: DuoName, tone: Tone, label: string, amount: number, end?: React.ReactNode) => (
    <HomeRow lead={<IconTile name={icon} tone={tone} />} title={compactMoney(amount)} detail={label} end={end} />
  );

  return (
    <>
      <HomeCard title={`Thu và chi theo tháng, ${year}`} {...state} rows={2} empty={!months.length && "Năm nay chưa có khoản thu, chi nào."}>
        <View style={styles.chart}>
          {months.map((m) => (
            <View
              key={m.month}
              style={styles.month}
              accessible
              accessibilityLabel={`Tháng ${m.month}: thu ${compactMoney(m.revenue)}, chi ${compactMoney(m.expense)}`}
            >
              <View style={styles.bars}>
                <View style={[styles.bar, { height: (m.revenue / most) * CHART_HEIGHT, backgroundColor: colors.brand }]} />
                <View style={[styles.bar, { height: (m.expense / most) * CHART_HEIGHT, backgroundColor: colors.sun }]} />
              </View>
              <Text style={styles.small}>T{m.month}</Text>
            </View>
          ))}
        </View>
        <View style={styles.legend} aria-hidden>
          <View style={[styles.dot, { backgroundColor: colors.brand }]} />
          <Text style={styles.small}>Doanh thu</Text>
          <View style={[styles.dot, styles.second]} />
          <Text style={styles.small}>Chi phí</Text>
        </View>
      </HomeCard>

      <HomeCard title="Tài chính" action={{ label: "Xem chi tiết", onPress: () => router.push("/(tabs)/admin/finance") }} {...state}>
        <PressScale style={styles.picker} onPress={() => setPicking(true)} accessibilityLabel={`Cơ sở: ${branchName}. Chạm để đổi`}>
          <Ionicons name="business-outline" size={18} color={colors.brandDark} />
          <Text style={styles.pickerText} numberOfLines={1}>
            {branchName}
          </Text>
          <Ionicons name="chevron-down" size={18} color={colors.muted} />
        </PressScale>
        {shown && (
          <>
            {total("trending-up", "green", "Tổng doanh thu", shown.summary.totalRevenue)}
            {total(
              "trending-down",
              "amber",
              "Chi phí",
              shown.summary.totalExpense,
              canAdd && <RowButton main={false} text="Thêm chi" label={`Thêm chi phí cho ${branchName}`} onPress={() => setAdding(true)} />,
            )}
            {total("diamond", shown.summary.profit < 0 ? "red" : "brand", "Lợi nhuận", shown.summary.profit)}
          </>
        )}
      </HomeCard>

      <Modal visible={picking} transparent animationType="fade" onRequestClose={() => setPicking(false)}>
        <View style={styles.overlay}>
          <PressScale style={StyleSheet.absoluteFill} onPress={() => setPicking(false)} accessibilityLabel="Đóng" />
          <View style={styles.dialog}>
            <Text style={styles.dialogTitle}>Chọn cơ sở</Text>
            <ScrollView style={styles.options}>
              {options.map((b) => (
                <PressScale
                  key={b._id}
                  style={[styles.option, b._id === branch && styles.chosen]}
                  accessibilityState={{ selected: b._id === branch }}
                  onPress={() => {
                    setBranch(b._id);
                    setPicking(false);
                  }}
                >
                  <Text style={[styles.optionText, b._id === branch && styles.chosenText]}>{b.name}</Text>
                  {b._id === branch && <Ionicons name="checkmark" size={20} color={colors.brandDark} />}
                </PressScale>
              ))}
            </ScrollView>
          </View>
        </View>
      </Modal>
      {adding && <AddExpense branchId={branch} branchName={branchName} onClose={() => setAdding(false)} onAdded={load} />}
    </>
  );
}

interface AddExpenseProps {
  branchId: string;
  branchName: string;
  onClose: () => void;
  onAdded: () => Promise<void>;
}

function AddExpense({ branchId, branchName, onClose, onAdded }: AddExpenseProps) {
  const createExpense = useFinanceStore((s) => s.createExpense);
  const [amount, setAmount] = useState("");
  const [description, setDescription] = useState("");
  const [expenseDate, setExpenseDate] = useState(toLocalDateString());
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  const save = async () => {
    const money = Number(amount.replace(/[.,]/g, ""));
    if (!money || money <= 0) return setError("Số tiền phải lớn hơn 0");
    if (!description.trim()) return setError("Vui lòng nhập nội dung chi phí");
    const date = checkExpenseDate(expenseDate);
    if (!date.ok) return setError(date.message);
    setError("");
    setSaving(true);
    try {
      await createExpense({ branchId, amount: money, description: description.trim(), expenseDate: date.value });
    } catch (e) {
      setSaving(false);
      return setError(friendlyError(e, "Không thể thêm chi phí. Vui lòng thử lại."));
    }
    onClose();
    showDone("Đã thêm khoản chi");
    await onAdded();
  };

  return (
    <Modal visible transparent animationType="fade" onRequestClose={onClose}>
      <KeyboardAvoidingView style={styles.overlay} behavior={Platform.OS === "ios" ? "padding" : undefined}>
        <ScrollView style={styles.dialog} contentContainerStyle={styles.form} keyboardShouldPersistTaps="handled">
          <Text style={styles.dialogTitle}>Thêm chi phí, {branchName}</Text>
          <Input label="Số tiền (VNĐ)" required value={amount} onChangeText={setAmount} placeholder="Nhập số tiền" keyboardType="numeric" />
          <Input label="Nội dung" required value={description} onChangeText={setDescription} placeholder="Nhập nội dung chi phí" multiline />
          <View style={styles.date}>
            <Text style={styles.label}>Ngày chi</Text>
            <ExpenseDateField value={expenseDate} onChange={setExpenseDate} inputStyle={styles.dateBox} />
          </View>
          {!!error && (
            <Text style={styles.error} accessibilityRole="alert">
              {error}
            </Text>
          )}
          <View style={styles.actions}>
            <Button title="Hủy" variant="outline" onPress={onClose} disabled={saving} style={styles.act} />
            <Button title="Lưu" onPress={save} loading={saving} style={styles.act} />
          </View>
        </ScrollView>
      </KeyboardAvoidingView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  chart: { flexDirection: "row", alignItems: "flex-end" },
  month: { flex: 1, alignItems: "center", gap: 6 },
  bars: { flexDirection: "row", alignItems: "flex-end", gap: 2, height: CHART_HEIGHT },
  bar: { width: 9, minHeight: 2, borderTopLeftRadius: 4, borderTopRightRadius: 4 },
  small: { fontSize: 12, lineHeight: 16, color: colors.muted },
  legend: { flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 6 },
  dot: { width: 10, height: 10, borderRadius: 5 },
  second: { marginLeft: 12, backgroundColor: colors.sun },
  picker: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    minHeight: 46,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: colors.line,
    paddingHorizontal: 12,
  },
  pickerText: { flex: 1, fontSize: 15, fontWeight: "600", color: colors.ink },
  overlay: { flex: 1, justifyContent: "center", padding: 20, backgroundColor: "rgba(16, 24, 40, 0.5)" },
  dialog: { flexGrow: 0, maxHeight: "90%", borderRadius: 20, backgroundColor: colors.white, padding: 16 },
  form: { paddingBottom: 32 },
  dialogTitle: { fontSize: 18, fontWeight: "800", color: colors.ink, marginBottom: 12 },
  options: { maxHeight: 320 },
  option: { flexDirection: "row", alignItems: "center", gap: 8, minHeight: 48, borderRadius: 12, paddingHorizontal: 12 },
  chosen: { backgroundColor: colors.brandSoft },
  optionText: { flex: 1, fontSize: 15, fontWeight: "600", color: colors.ink },
  chosenText: { color: colors.brandDark },
  date: { gap: 6 },
  label: { fontSize: 14, fontWeight: "600", color: colors.ink },
  dateBox: { minHeight: 48, borderRadius: 12, borderWidth: 1, borderColor: colors.line, paddingHorizontal: 12 },
  error: { marginTop: 12, fontSize: 14, color: colors.red },
  actions: { flexDirection: "row", gap: 12, marginTop: 16 },
  act: { flex: 1 },
});
