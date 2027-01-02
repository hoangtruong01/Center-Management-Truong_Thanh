import { useRef, useState } from "react";
import { Alert, KeyboardAvoidingView, Platform, ScrollView, StyleSheet, Text, View } from "react-native";
import { DateField } from "@/components/classes/DateField";
import { PickerField } from "@/components/classes/PickerField";
import { Button } from "@/components/ui/Button";
import { RadioList, Segments } from "@/components/ui/Choice";
import { Input } from "@/components/ui/Input";
import { useLoad } from "@/lib/home/use-load";
import { vnClock } from "@/lib/home/vn-clock";
import {
  changeBody,
  changeLearning,
  changeProblem,
  checkForm,
  fetchLeavePreview,
  monthsLater,
  REASONS,
  type ChangeForm,
  type Choices,
  type FormErrors,
} from "@/lib/learning/change";
import type { LearningFields } from "@/lib/learning/status";
import { localDateKey } from "@/lib/schedule/cancelled-slots";
import { colors } from "@/lib/theme/colors";
import { UnpaidCharges } from "./UnpaidCharges";

const STATUSES: { value: ChangeForm["status"]; text: string; hint: string; button: string }[] = [
  { value: "paused", text: "Bảo lưu", hint: "Tạm dừng, có ngày hẹn quay lại. Trung tâm không giữ chỗ.", button: "Cho bảo lưu" },
  { value: "left", text: "Nghỉ học", hint: "Dừng hẳn. Tài khoản vẫn đăng nhập được để xem lại.", button: "Xác nhận nghỉ học" },
  { value: "graduated", text: "Hoàn thành", hint: "Đã học xong khoá.", button: "Đánh dấu hoàn thành" },
];
const MONTHS = [1, 2, 3];

interface Props {
  userId: string;
  name: string;
  onCancel: () => void;
  onDone: (now: LearningFields) => void;
}

/** "Đổi trạng thái học": the student leaves every class; the unpaid fees are shown before anything is saved. */
export function ChangeLearning({ userId, name, onCancel, onDone }: Props) {
  const today = localDateKey(vnClock(new Date()));
  const [form, setForm] = useState<ChangeForm>({ status: "paused", from: today, back: "", reason: "", note: "" });
  const [choices, setChoices] = useState<Choices>({});
  const [errors, setErrors] = useState<FormErrors>({});
  const [problem, setProblem] = useState("");
  const [reasonsOpen, setReasonsOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  // Two quick presses come before the button is drawn as disabled
  const inFlight = useRef(false);
  const { data, loading, failed, reload } = useLoad(`${userId}|${form.from}`, () => fetchLeavePreview(userId, form.from));
  const preview = data?.preview ?? null;

  const set = (change: Partial<ChangeForm>) => {
    setForm((f) => ({ ...f, ...change }));
    setErrors({});
    setProblem("");
  };
  const kind = STATUSES.find((s) => s.value === form.status) ?? STATUSES[0];
  const ready = !!preview && !preview.blocked && !loading && !failed;
  const classes = preview?.classes.map((c) => c.className) ?? [];

  const save = async () => {
    if (!ready || inFlight.current) return;
    const found = checkForm(form, today);
    setErrors(found);
    if (Object.keys(found).length) return setProblem("Còn mục chưa đúng, xem dòng chữ đỏ ở trên.");
    inFlight.current = true;
    setSaving(true);
    setProblem("");
    try {
      await changeLearning(userId, changeBody(form, preview, choices));
      Alert.alert("Thành công", `Đã đổi trạng thái: ${kind.text}`);
      onDone({ learningStatus: form.status, learningStatusAt: form.from, expectedReturnAt: form.status === "paused" ? form.back : undefined });
    } catch (error) {
      setProblem(changeProblem(error));
      // What is owed may be different now; the reason and the dates stay
      await reload();
    } finally {
      inFlight.current = false;
      setSaving(false);
    }
  };

  return (
    <KeyboardAvoidingView style={styles.page} behavior={Platform.OS === "ios" ? "padding" : undefined}>
      <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
        <Text style={styles.name}>{name}</Text>
        <RadioList label="Trạng thái mới" options={STATUSES} value={form.status} onChange={(status) => set({ status })} disabled={saving} />
        <View>
          <DateField label="Từ ngày" placeholder="Chọn ngày" value={form.from} onChange={(from) => set({ from })} />
          <FieldError text={errors.from ?? data?.dateProblem} />
          {form.status === "paused" && (
            <>
              <DateField label="Hẹn quay lại *" placeholder="Chọn ngày" value={form.back} onChange={(back) => set({ back })} />
              <Segments
                label="Hẹn quay lại sau"
                options={MONTHS.map((m) => ({ value: monthsLater(form.from, m), text: `Sau ${m} tháng` }))}
                value={form.back}
                onChange={(back) => set({ back })}
                disabled={saving}
              />
              <FieldError text={errors.back} />
              <View style={styles.gap} />
            </>
          )}
          {form.status !== "graduated" && (
            <>
              <PickerField
                label="Lý do *"
                placeholder="Chọn lý do"
                options={REASONS}
                value={form.reason}
                isOpen={reasonsOpen}
                onToggle={() => setReasonsOpen((o) => !o)}
                onSelect={(reason) => {
                  set({ reason });
                  setReasonsOpen(false);
                }}
              />
              <FieldError text={errors.reason} />
              <Input
                label="Ghi chú"
                required={form.reason === "other"}
                value={form.note}
                onChangeText={(note) => set({ note })}
                placeholder="Chỉ trung tâm xem được"
                error={errors.note}
                multiline
                editable={!saving}
              />
            </>
          )}
        </View>
        {classes.length > 0 && (
          <View style={styles.warning}>
            <Text style={styles.warningTitle}>Em sẽ rời {classes.length === 1 ? `lớp ${classes[0]}` : `${classes.length} lớp: ${classes.join(", ")}`}</Text>
            <Text style={styles.warningText}>
              {form.status === "paused" ? "Khi quay lại, trung tâm chọn lớp còn chỗ." : "Điểm và chuyên cần tới ngày rời lớp vẫn xem lại được."} Tiền đã đóng giữ nguyên.
            </Text>
          </View>
        )}
        {!data?.dateProblem && (
          <UnpaidCharges preview={preview} failed={failed} onRetry={reload} choices={choices} onChoose={setChoices} disabled={saving} />
        )}
        <FieldError text={problem} />
        <View style={styles.actions}>
          <Button title="Quay lại" variant="outline" onPress={onCancel} disabled={saving} style={styles.act} />
          <Button title={kind.button} onPress={save} loading={saving} disabled={!ready} style={styles.act} />
        </View>
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

const FieldError = ({ text }: { text?: string }) =>
  text ? (
    <Text style={styles.error} accessibilityRole="alert">
      {text}
    </Text>
  ) : null;

const styles = StyleSheet.create({
  page: { flex: 1 },
  content: { padding: 16, paddingBottom: 48, gap: 16 },
  name: { fontSize: 18, fontWeight: "800", color: colors.ink },
  gap: { height: 20 },
  error: { fontSize: 14, lineHeight: 20, color: colors.red, marginTop: 8, marginBottom: 8 },
  warning: { gap: 4, borderRadius: 14, padding: 12, backgroundColor: colors.amberSoft },
  warningTitle: { fontSize: 15, lineHeight: 21, fontWeight: "700", color: colors.amber },
  warningText: { fontSize: 14, lineHeight: 20, color: colors.ink },
  actions: { flexDirection: "row", gap: 12 },
  act: { flex: 1 },
});
