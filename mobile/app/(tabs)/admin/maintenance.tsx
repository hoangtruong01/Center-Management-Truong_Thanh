import { useState } from "react";
import { Alert, KeyboardAvoidingView, Platform, RefreshControl, ScrollView, StyleSheet, Text, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { TimeField } from "@/components/app-config/TimeField";
import { LoadingState, MessageState } from "@/components/assignments/ui";
import { Chip, HomeCard, HomeRow } from "@/components/home/HomeCard";
import { Choices, DayField, Field } from "@/components/leave/fields";
import { Button, IconTile, Input } from "@/components/ui";
import {
  bodyOf,
  formOf,
  loadMaintenance,
  MESSAGE_MAX,
  saveMaintenance,
  sinceText,
  spanText,
  useMaintenance,
  type MaintenanceForm,
} from "@/lib/app-config/admin-maintenance";
import { askStartMaintenance, askStopMaintenance } from "@/lib/app-config/ask-maintenance";
import { friendlyError } from "@/lib/errors";
import { formatDateVN } from "@/lib/format/date";
import { useLoad } from "@/lib/home/use-load";
import { showDone } from "@/lib/stores/done-store";
import { colors } from "@/lib/theme/colors";

const EFFECTS: { text: string; fine?: boolean }[] = [
  { text: "Giáo viên, học sinh, phụ huynh không dùng được web và app" },
  { text: "Ai đang mở sẵn sẽ chuyển sang màn bảo trì trong vòng 1 phút" },
  { text: "Trang giới thiệu cũng hiện màn bảo trì kèm hotline" },
  { text: "Admin vẫn đăng nhập và làm việc được", fine: true },
  { text: "Tiền phụ huynh đã chuyển trước đó vẫn được ghi nhận", fine: true },
];

/** "Bảo trì": closes the web and the app to everyone but admins (PLT-20). */
export default function MaintenanceScreen() {
  const { data, failed, loading, reload } = useLoad("maintenance", loadMaintenance);
  // Also changed by the strip above the screens
  const state = useMaintenance((s) => s.state) ?? data;
  const [edited, setEdited] = useState<MaintenanceForm | null>(null);
  const [wrong, setWrong] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [saving, setSaving] = useState(false);

  if (!state) {
    return failed ? (
      <MessageState icon="cloud-offline-outline" title="Chưa tải được trạng thái bảo trì" text="Kiểm tra mạng rồi thử lại." actionLabel="Thử lại" onAction={reload} />
    ) : (
      <LoadingState />
    );
  }

  const form = edited ?? formOf(state);
  const change = (part: Partial<MaintenanceForm>) => {
    setEdited({ ...form, ...part });
    setWrong(null);
  };
  const body = () => {
    const checked = bodyOf(form, state.expectedEndAt);
    if ("wrong" in checked) {
      setWrong(checked.wrong);
      return null;
    }
    return checked.body;
  };
  const save = async () => {
    const content = body();
    if (!content || saving) return;
    setSaving(true);
    try {
      await saveMaintenance(content);
      setEdited(null);
      showDone("Đã lưu nội dung bảo trì");
    } catch (error) {
      Alert.alert("Chưa lưu được nội dung", friendlyError(error, "Vui lòng thử lại."));
    } finally {
      setSaving(false);
    }
  };
  const start = () => {
    const content = body();
    if (content) askStartMaintenance(content, setBusy);
  };

  return (
    <KeyboardAvoidingView style={styles.screen} behavior={Platform.OS === "ios" ? "padding" : undefined}>
      <ScrollView
        contentContainerStyle={styles.content}
        keyboardShouldPersistTaps="handled"
        refreshControl={<RefreshControl refreshing={loading} onRefresh={reload} tintColor={colors.brand} />}
      >
        <View style={styles.status}>
          <HomeRow
            lead={<IconTile name={state.enabled ? "construct" : "checkmark-circle"} tone={state.enabled ? "amber" : "green"} />}
            title={state.enabled ? "Hệ thống đang bảo trì" : "Hệ thống đang hoạt động"}
            detail={
              state.enabled
                ? [state.startedAt && `Bật lúc ${sinceText(state.startedAt)}`, state.startedBy?.name].filter(Boolean).join(" · ")
                : "Mọi người dùng bình thường"
            }
          />
          {state.enabled ? (
            <Button title="Tắt bảo trì" onPress={() => askStopMaintenance(setBusy)} loading={busy} />
          ) : (
            <Button title="Bật bảo trì" variant="danger" onPress={start} loading={busy} />
          )}
        </View>

        <HomeCard title="Nội dung mọi người sẽ thấy">
          <Input
            label="Lời nhắn"
            value={form.message}
            onChangeText={(message) => change({ message })}
            maxLength={MESSAGE_MAX}
            multiline
            containerStyle={styles.message}
          />
          <Field label="Dự kiến xong lúc">
            <Choices
              options={[
                { key: "none", label: "Chưa biết" },
                { key: "timed", label: "Chọn ngày, giờ" },
              ]}
              value={form.timed ? "timed" : "none"}
              onChange={(key) => change({ timed: key === "timed" })}
            />
          </Field>
          {form.timed && (
            <View style={styles.when}>
              <View style={styles.half}>
                <DayField label="Ngày" value={form.day} min={formatDateVN(new Date()).split("/").reverse().join("-")} onChange={(day) => change({ day })} />
              </View>
              <View style={styles.half}>
                <TimeField label="Giờ" value={form.time} onChange={(time) => change({ time })} />
              </View>
            </View>
          )}
          {!!wrong && (
            <Text style={styles.wrong} accessibilityLiveRegion="polite">
              {wrong}
            </Text>
          )}
          <Text style={styles.note}>Giờ này chỉ để mọi người biết. Hệ thống không tự mở lại, admin phải bấm Tắt bảo trì.</Text>
          <Button title="Lưu nội dung" variant="outline" onPress={save} loading={saving} />
        </HomeCard>

        <HomeCard title="Khi bật bảo trì">
          {EFFECTS.map(({ text, fine }) => (
            <View key={text} style={styles.effect}>
              <Ionicons name={fine ? "checkmark-circle-outline" : "lock-closed-outline"} size={20} color={fine ? colors.green : colors.muted} />
              <Text style={styles.effectText}>{text}</Text>
            </View>
          ))}
        </HomeCard>

        <HomeCard title="Các lần bảo trì" empty={!state.history.length && "Chưa có lần bảo trì nào."}>
          {state.history.map((time) => (
            <HomeRow
              key={time.id}
              title={spanText(time)}
              detail={time.startedBy?.name ?? undefined}
              end={<Chip text={time.endedAt ? "Đã xong" : "Đang bảo trì"} tone={time.endedAt ? "gray" : "amber"} />}
            />
          ))}
        </HomeCard>
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.page },
  content: { padding: 16, paddingBottom: 32, gap: 16 },
  status: { gap: 14, borderRadius: 20, backgroundColor: colors.white, padding: 16 },
  message: { marginBottom: 0 },
  when: { flexDirection: "row", gap: 12 },
  half: { flex: 1 },
  wrong: { fontSize: 14, lineHeight: 20, color: colors.red },
  note: { fontSize: 13, lineHeight: 18, color: colors.muted },
  effect: { flexDirection: "row", gap: 10 },
  effectText: { flex: 1, fontSize: 14, lineHeight: 20, color: colors.ink },
});
