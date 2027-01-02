import { useEffect, useState } from "react";
import { Alert, KeyboardAvoidingView, Platform, ScrollView, StyleSheet, Text, TouchableOpacity, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { PickerField } from "@/components/classes/PickerField";
import { Choices, Field } from "@/components/leave/fields";
import { Button, Input } from "@/components/ui";
import {
  audienceText,
  BODY_MAX,
  countAudience,
  hasNobody,
  ROLES,
  SCOPES,
  targetOf,
  templateOf,
  TEMPLATES,
  TITLE_MAX,
  wrongOf,
  type Audience,
  type Draft,
  type Role,
} from "@/lib/announcements/announcements";
import { friendlyError } from "@/lib/errors";
import { goBack } from "@/lib/navigation/go-back";
import { useAnnouncementsStore } from "@/lib/stores/announcements-store";
import { useBranchesStore } from "@/lib/stores/branches-store";
import { useClassesStore } from "@/lib/stores/classes-store";
import { showDone } from "@/lib/stores/done-store";
import { colors } from "@/lib/theme/colors";

/** "Soạn thông báo" (NTF-20). What is written stays until it is sent. */
export default function AnnouncementFormScreen() {
  const draft = useAnnouncementsStore((s) => s.draft);
  const { write, send } = useAnnouncementsStore.getState();
  const { branches, fetchBranches } = useBranchesStore();
  const { classes, fetchClasses } = useClassesStore();
  const { count, failed, again } = useAudience(draft);
  const [picking, setPicking] = useState(false);
  const [checked, setChecked] = useState(false);
  const [sending, setSending] = useState(false);

  useEffect(() => {
    if (draft.scope === "branch") void fetchBranches();
    if (draft.scope === "class") void fetchClasses();
  }, [draft.scope, fetchBranches, fetchClasses]);

  const wrong = wrongOf(draft);
  const change = (part: Partial<Draft>) => write(part);
  const fill = ({ title, body }: { title: string; body: string }) => {
    if (templateOf(draft)) return change({ title, body });
    Alert.alert("Thay nội dung đang soạn?", "Tiêu đề và nội dung bạn đã viết sẽ bị thay bằng mẫu này.", [
      { text: "Giữ lại", style: "cancel" },
      { text: "Thay", style: "destructive", onPress: () => change({ title, body }) },
    ]);
  };
  const toggle = (role: Role) => change({ roles: draft.roles.includes(role) ? draft.roles.filter((r) => r !== role) : [...draft.roles, role] });

  const submit = async () => {
    setChecked(true);
    if (Object.keys(wrong).length || sending) return;
    setSending(true);
    try {
      const sent = await send();
      showDone(`Đã gửi cho ${sent ?? count?.total} người`);
      goBack("/(tabs)/admin/announcements");
    } catch (error) {
      // No clear answer: it may have been sent
      const status = (error as { response?: { status?: number } })?.response?.status ?? 0;
      Alert.alert(
        "Chưa gửi được thông báo",
        hasNobody(error)
          ? "Không có ai trong nhóm bạn chọn. Hãy chọn nhóm hoặc phạm vi khác."
          : `${friendlyError(error, "Vui lòng thử lại.")}${status && status < 500 ? "" : "\n\nBấm gửi lại thì không ai nhận hai lần."}`,
      );
    } finally {
      setSending(false);
    }
  };

  const options =
    draft.scope === "branch"
      ? branches.filter((b) => b.isActive).map((b) => ({ value: b._id, label: b.name }))
      : classes.filter((c) => c.isActive).map((c) => ({ value: c._id, label: c.name, sub: c.branch?.name }));
  const nobody = count?.total === 0;
  const waiting = !!targetOf(draft) && !count && !failed;

  return (
    <KeyboardAvoidingView style={styles.screen} behavior={Platform.OS === "ios" ? "padding" : undefined} keyboardVerticalOffset={90}>
      <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
        <Field label="Mẫu có sẵn">
          <Choices
            options={TEMPLATES}
            value={(templateOf(draft) ?? TEMPLATES[TEMPLATES.length - 1]).key}
            onChange={(key) => fill(TEMPLATES.find((t) => t.key === key) ?? TEMPLATES[0])}
          />
        </Field>
        <Input
          label="Tiêu đề"
          required
          value={draft.title}
          onChangeText={(title) => change({ title })}
          maxLength={TITLE_MAX}
          error={checked ? wrong.title : undefined}
          containerStyle={styles.input}
        />
        <Input
          label="Nội dung"
          required
          value={draft.body}
          onChangeText={(body) => change({ body })}
          maxLength={BODY_MAX}
          multiline
          error={checked ? wrong.body : undefined}
          containerStyle={styles.input}
        />
        <Field label="Gửi cho" error={wrong.roles}>
          <View style={styles.roles}>
            {ROLES.map(({ key, label }) => {
              const on = draft.roles.includes(key);
              return (
                <TouchableOpacity
                  key={key}
                  onPress={() => toggle(key)}
                  style={[styles.role, on && styles.roleOn]}
                  accessibilityRole="checkbox"
                  accessibilityState={{ checked: on }}
                >
                  <Ionicons name={on ? "checkbox" : "square-outline"} size={20} color={on ? colors.brandDark : colors.muted} />
                  <Text style={[styles.roleText, on && styles.roleTextOn]}>{label}</Text>
                </TouchableOpacity>
              );
            })}
          </View>
        </Field>
        <Field label="Phạm vi" error={checked ? wrong.target : undefined}>
          <Choices
            options={SCOPES}
            value={draft.scope}
            onChange={(scope) => {
              change({ scope });
              setPicking(false);
            }}
          />
        </Field>
        {draft.scope !== "all" && (
          <PickerField
            label={draft.scope === "branch" ? "Cơ sở" : "Lớp"}
            placeholder={draft.scope === "branch" ? "Chọn cơ sở" : "Chọn lớp"}
            options={options}
            emptyText="Chưa có danh sách. Kiểm tra mạng rồi mở lại màn này."
            value={draft.scope === "branch" ? draft.branchId : draft.classId}
            isOpen={picking}
            onToggle={() => setPicking((p) => !p)}
            onSelect={(id) => {
              change(draft.scope === "branch" ? { branchId: id } : { classId: id });
              setPicking(false);
            }}
          />
        )}
      </ScrollView>
      <View style={styles.foot}>
        {failed ? (
          <TouchableOpacity onPress={again} style={styles.again} accessibilityRole="button">
            <Text style={styles.failed}>Chưa đếm được số người nhận.</Text>
            <Text style={styles.retry}>Thử lại</Text>
          </TouchableOpacity>
        ) : (
          <Text style={[styles.who, nobody && styles.failed]} accessibilityLiveRegion="polite">
            {nobody ? "Không có ai trong nhóm bạn chọn." : count ? audienceText(count) : waiting ? "Đang đếm số người nhận..." : "Chọn người nhận để biết số người."}
          </Text>
        )}
        <Button title={count ? `Gửi cho ${count.total} người` : "Gửi"} onPress={submit} loading={sending} disabled={!count || nobody} />
      </View>
    </KeyboardAvoidingView>
  );
}

/** How many people would get it. Only the last choice counts. */
function useAudience(draft: Draft) {
  const target = targetOf(draft);
  const key = target && JSON.stringify(target);
  const [answer, setAnswer] = useState<{ key: string; count: Audience | null } | null>(null);
  const [tries, setTries] = useState(0);
  useEffect(() => {
    if (!key) return;
    let gone = false;
    const timer = setTimeout(() => {
      countAudience(JSON.parse(key)).then(
        (count) => !gone && setAnswer({ key, count }),
        () => !gone && setAnswer({ key, count: null }),
      );
    }, 300);
    return () => {
      gone = true;
      clearTimeout(timer);
    };
  }, [key, tries]);
  const mine = answer && answer.key === key ? answer : null;
  return {
    count: mine?.count ?? null,
    failed: !!mine && !mine.count,
    again: () => {
      setAnswer(null);
      setTries((n) => n + 1);
    },
  };
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.page },
  content: { padding: 16, paddingBottom: 24, gap: 16 },
  input: { marginBottom: 0 },
  roles: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
  role: {
    minHeight: 44,
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: colors.line,
    backgroundColor: colors.white,
    paddingHorizontal: 12,
  },
  roleOn: { borderColor: colors.brand, backgroundColor: colors.brandSoft },
  roleText: { fontSize: 14, fontWeight: "600", color: colors.ink },
  roleTextOn: { color: colors.brandDark },
  foot: { gap: 8, borderTopWidth: 1, borderTopColor: colors.line, backgroundColor: colors.white, padding: 16 },
  who: { fontSize: 13, lineHeight: 18, color: colors.muted, textAlign: "center" },
  again: { minHeight: 44, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 8 },
  failed: { fontSize: 13, color: colors.red },
  retry: { fontSize: 14, fontWeight: "700", color: colors.brandDark },
});
