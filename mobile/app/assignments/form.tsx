import { ReactNode, useCallback, useEffect, useState } from "react";
import {
  ActivityIndicator,
  Alert,
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from "react-native";
import { router, useLocalSearchParams, useNavigation } from "expo-router";
import { usePreventRemove } from "@react-navigation/native";
import DateTimePicker, { DateTimePickerEvent } from "@react-native-community/datetimepicker";
import { Ionicons } from "@expo/vector-icons";
import { useAuthStore } from "@/lib/stores/auth-store";
import { friendlyError } from "@/lib/errors";
import { Assignment, AssignmentType, formatDue } from "@/lib/assignments/api";
import {
  AssignmentDraft,
  createAssignment,
  DESCRIPTION_MAX,
  DraftErrors,
  draftFrom,
  emptyDraft,
  fetchEditableAssignment,
  fetchTeachableClasses,
  hasErrors,
  isDirty,
  Locks,
  locksFor,
  manageErrorMessage,
  MSG_MAX_SCORE_LOCKED,
  setFlash,
  TeachableClass,
  TITLE_MAX,
  updateAssignment,
  updatePayload,
  validateDraft,
} from "@/lib/assignments/manage";
import {
  COLORS,
  LoadingState,
  MessageState,
  ScreenHeader,
  Segmented,
  styles as ui,
} from "@/components/assignments/ui";
import { colors } from "@/lib/theme/colors";

type LoadState = "loading" | "ready" | "error";

const pad = (n: number) => String(n).padStart(2, "0");
const dateText = (d: Date) => `${pad(d.getDate())}/${pad(d.getMonth() + 1)}/${d.getFullYear()}`;
const timeText = (d: Date) => `${pad(d.getHours())}:${pad(d.getMinutes())}`;

/**
 * Teacher gives (or edits) an assignment. /assignments/form → new,
 * /assignments/form?id=<id> → edit, ?classId=<id> pre-selects the class.
 */
export default function AssignmentFormScreen() {
  const { id, classId: presetClassId } = useLocalSearchParams<{ id?: string; classId?: string }>();
  const role = useAuthStore((s) => s.user?.role);
  const navigation = useNavigation();
  const editing = !!id;

  const [loadState, setLoadState] = useState<LoadState>("loading");
  const [loadError, setLoadError] = useState<string | null>(null);
  const [gone, setGone] = useState(false);
  const [classes, setClasses] = useState<TeachableClass[]>([]);
  const [original, setOriginal] = useState<Assignment | null>(null);
  const [locks, setLocks] = useState<Locks>(locksFor(null));
  const [draft, setDraft] = useState<AssignmentDraft>(() => emptyDraft());
  const [base, setBase] = useState<AssignmentDraft>(draft);
  const [errors, setErrors] = useState<DraftErrors>({});
  const [attempted, setAttempted] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [leaving, setLeaving] = useState(false);
  const [picker, setPicker] = useState<"date" | "time" | null>(null);
  const [classPickerOpen, setClassPickerOpen] = useState(false);

  const load = useCallback(async () => {
    setLoadState("loading");
    setLoadError(null);
    setGone(false);
    try {
      if (id) {
        const { assignment, counts } = await fetchEditableAssignment(id);
        const d = draftFrom(assignment);
        setOriginal(assignment);
        setLocks(locksFor(counts));
        setDraft(d);
        setBase(d);
      } else {
        const list = await fetchTeachableClasses();
        setClasses(list);
        const pre =
          list.find((c) => c._id === presetClassId)?._id ?? (list.length === 1 ? list[0]._id : "");
        // Pre-selecting the class is not an edit by the teacher
        setDraft((d) => (d.classId ? d : { ...d, classId: pre }));
        setBase((b) => ({ ...b, classId: pre }));
      }
      setLoadState("ready");
    } catch (e: any) {
      if (id && e?.response?.status === 404) {
        setGone(true);
        setLoadError("Không tìm thấy bài tập, hoặc bạn không còn dạy lớp này.");
      } else {
        setLoadError(
          friendlyError(e, id ? "Không tải được bài tập." : "Không tải được danh sách lớp"),
        );
      }
      setLoadState("error");
    }
  }, [id, presetClassId]);

  useEffect(() => {
    load();
  }, [load]);

  useEffect(() => {
    if (leaving) router.back();
  }, [leaving]);

  const dirty = !leaving && loadState === "ready" && isDirty(draft, base);
  usePreventRemove(dirty, ({ data }) => {
    Alert.alert(
      editing ? "Bỏ thay đổi?" : "Bỏ bài đang soạn?",
      "Nội dung bạn vừa nhập sẽ không được lưu.",
      [
        { text: "Ở lại", style: "cancel" },
        {
          text: "Bỏ",
          style: "destructive",
          onPress: () => navigation.dispatch(data.action),
        },
      ],
    );
  });

  const update = (patch: Partial<AssignmentDraft>) => {
    const next = { ...draft, ...patch };
    setDraft(next);
    setFormError(null);
    if (attempted) setErrors(validateDraft(next, new Date(), original ?? undefined));
  };

  const onPick = (event: DateTimePickerEvent, picked?: Date) => {
    const mode = picker;
    if (Platform.OS !== "ios") setPicker(null);
    if (event.type !== "set" || !picked || !mode) return;
    const next = new Date(draft.dueDate);
    if (mode === "date") next.setFullYear(picked.getFullYear(), picked.getMonth(), picked.getDate());
    else next.setHours(picked.getHours(), picked.getMinutes(), 0, 0);
    update({ dueDate: next });
  };

  const submit = async () => {
    if (submitting || loadState !== "ready") return;
    setAttempted(true);
    setFormError(null);
    const errs = validateDraft(draft, new Date(), original ?? undefined);
    setErrors(errs);
    if (hasErrors(errs)) return;

    setSubmitting(true);
    try {
      if (original) {
        const body = updatePayload(draft, original);
        if (body) {
          await updateAssignment(original._id, body);
          setFlash("Đã lưu thay đổi");
        }
      } else {
        const created = await createAssignment(draft);
        const className = classes.find((c) => c._id === draft.classId)?.name ?? created.className;
        setFlash(`Đã giao bài cho lớp ${className}`);
      }
      setLeaving(true);
    } catch (e: any) {
      const known = manageErrorMessage(e, original ? "update" : "create");
      if (known?.leave) {
        Alert.alert(known.message, undefined, [{ text: "Đóng", onPress: () => setLeaving(true) }]);
      } else if (known?.field) {
        setErrors((prev) => ({ ...prev, [known.field!]: known.message }));
        if (known.field === "maxScore" && original) {
          setLocks((l) => ({ ...l, maxScoreLocked: true }));
          setDraft((d) => ({ ...d, maxScore: draftFrom(original).maxScore }));
        }
      } else if (known) {
        setFormError(known.message);
      } else if (!e?.response) {
        setFormError(original ? "Chưa lưu được thay đổi, thử lại" : "Chưa giao được bài, thử lại");
      } else {
        setFormError(
          friendlyError(e, original ? "Chưa lưu được thay đổi, thử lại" : "Chưa giao được bài, thử lại"),
        );
      }
    } finally {
      setSubmitting(false);
    }
  };

  const title = editing ? "Sửa bài tập" : "Giao bài tập mới";

  if (role !== "teacher" && role !== "admin") {
    return (
      <View style={local.container}>
        <ScreenHeader title={title} />
        <MessageState icon="lock-closed-outline" title="Chỉ giáo viên mới giao được bài tập" />
      </View>
    );
  }

  // Edit: nothing to show until the assignment is loaded
  if (editing && loadState !== "ready") {
    return (
      <View style={local.container}>
        <ScreenHeader title={title} />
        {loadState === "loading" ? (
          <LoadingState />
        ) : (
          <MessageState
            icon="alert-circle-outline"
            title="Không mở được bài tập"
            text={loadError || undefined}
            actionLabel={gone ? "Quay lại" : "Thử lại"}
            onAction={gone ? () => setLeaving(true) : load}
          />
        )}
      </View>
    );
  }

  if (!editing && loadState === "ready" && classes.length === 0) {
    return (
      <View style={local.container}>
        <ScreenHeader title={title} />
        <MessageState
          icon="school-outline"
          title="Bạn chưa được phân lớp nào"
          text="Liên hệ trung tâm để được phân lớp."
        />
      </View>
    );
  }

  const selectedClass = editing
    ? original && { _id: original.classId, name: original.className }
    : classes.find((c) => c._id === draft.classId);
  const canSave = loadState === "ready" && !submitting;
  const saveLabel = editing ? "Lưu thay đổi" : "Giao bài";

  return (
    <View style={local.container}>
      <ScreenHeader
        title={title}
        right={
          <TouchableOpacity
            onPress={submit}
            disabled={!canSave}
            style={[ui.headerAction, !canSave && { opacity: 0.5 }]}
            accessibilityRole="button"
            accessibilityLabel={saveLabel}
          >
            <Text style={ui.headerActionText}>Lưu</Text>
          </TouchableOpacity>
        }
      />
      <KeyboardAvoidingView
        style={{ flex: 1 }}
        behavior={Platform.OS === "ios" ? "padding" : undefined}
      >
        <ScrollView contentContainerStyle={local.body} keyboardShouldPersistTaps="handled">
          <Field label="Loại">
            <Segmented<AssignmentType>
              value={draft.type}
              onChange={(type) => update({ type })}
              options={[
                { key: "assignment", label: "Bài tập" },
                { key: "test", label: "Bài kiểm tra" },
              ]}
            />
          </Field>

          <Field label="Lớp" required error={errors.classId}>
            {editing ? (
              <View style={[local.input, local.inputRow, local.inputLocked]}>
                <Text style={local.inputText}>{selectedClass?.name ?? "Lớp học"}</Text>
                <Ionicons name="lock-closed" size={16} color={COLORS.muted} />
              </View>
            ) : loadState === "loading" ? (
              <View style={[local.input, local.skeleton]} />
            ) : loadState === "error" ? (
              <View style={local.banner}>
                <Text style={local.bannerText}>{loadError}</Text>
                <TouchableOpacity onPress={load} accessibilityRole="button">
                  <Text style={local.bannerAction}>Thử lại</Text>
                </TouchableOpacity>
              </View>
            ) : (
              <TouchableOpacity
                style={[local.input, local.inputRow, errors.classId && local.inputError]}
                onPress={() => setClassPickerOpen(true)}
                accessibilityRole="button"
                accessibilityLabel={`Lớp: ${selectedClass?.name ?? "chưa chọn"}`}
              >
                <Text style={[local.inputText, !selectedClass && local.placeholder]}>
                  {selectedClass?.name ?? "Chọn lớp"}
                </Text>
                <Ionicons name="chevron-down" size={18} color={COLORS.muted} />
              </TouchableOpacity>
            )}
            {editing && <Text style={local.hint}>Không đổi lớp sau khi đã giao bài.</Text>}
          </Field>

          <Field label="Tiêu đề" required error={errors.title}>
            <TextInput
              value={draft.title}
              onChangeText={(t) => update({ title: t })}
              placeholder="VD: Bài tập chương 3"
              placeholderTextColor={colors.muted}
              maxLength={TITLE_MAX}
              style={[local.input, errors.title && local.inputError]}
              accessibilityLabel="Tiêu đề"
            />
          </Field>

          <Field label="Mô tả">
            <TextInput
              value={draft.description}
              onChangeText={(t) => update({ description: t })}
              placeholder="Yêu cầu, trang sách, cách nộp…"
              placeholderTextColor={colors.muted}
              maxLength={DESCRIPTION_MAX}
              multiline
              textAlignVertical="top"
              style={[local.input, local.textarea]}
              accessibilityLabel="Mô tả"
            />
          </Field>

          <Field label="Hạn nộp" required error={errors.dueDate}>
            <View style={local.row}>
              <TouchableOpacity
                style={[local.input, local.inputRow, { flex: 3 }, errors.dueDate && local.inputError]}
                onPress={() => setPicker("date")}
                accessibilityRole="button"
                accessibilityLabel={`Ngày hạn nộp ${dateText(draft.dueDate)}`}
              >
                <Text style={local.inputText}>{dateText(draft.dueDate)}</Text>
                <Ionicons name="calendar-outline" size={18} color={COLORS.muted} />
              </TouchableOpacity>
              <TouchableOpacity
                style={[local.input, local.inputRow, { flex: 2 }, errors.dueDate && local.inputError]}
                onPress={() => setPicker("time")}
                accessibilityRole="button"
                accessibilityLabel={`Giờ hạn nộp ${timeText(draft.dueDate)}`}
              >
                <Text style={local.inputText}>{timeText(draft.dueDate)}</Text>
                <Ionicons name="time-outline" size={18} color={COLORS.muted} />
              </TouchableOpacity>
            </View>
            <Text style={local.hint}>Hết hạn lúc {formatDue(draft.dueDate)}</Text>
            {picker && (
              <View>
                <DateTimePicker
                  value={draft.dueDate}
                  mode={picker}
                  is24Hour
                  display={Platform.OS === "ios" ? "spinner" : "default"}
                  onChange={onPick}
                />
                {Platform.OS === "ios" && (
                  <TouchableOpacity
                    onPress={() => setPicker(null)}
                    style={local.pickerDone}
                    accessibilityRole="button"
                  >
                    <Text style={local.pickerDoneText}>Xong</Text>
                  </TouchableOpacity>
                )}
              </View>
            )}
          </Field>

          <Field label="Điểm tối đa" required error={errors.maxScore}>
            <View style={[local.input, local.inputRow, locks.maxScoreLocked && local.inputLocked, errors.maxScore && local.inputError, { paddingVertical: 0 }]}>
              <TextInput
                value={draft.maxScore}
                onChangeText={(t) => update({ maxScore: t })}
                editable={!locks.maxScoreLocked}
                keyboardType="decimal-pad"
                maxLength={5}
                style={[local.inputText, local.scoreInput]}
                accessibilityLabel="Điểm tối đa"
              />
              {locks.maxScoreLocked && <Ionicons name="lock-closed" size={16} color={COLORS.muted} />}
            </View>
            {locks.maxScoreLocked && !errors.maxScore && (
              <Text style={local.hint}>{MSG_MAX_SCORE_LOCKED}.</Text>
            )}
          </Field>

          {!editing && (
            <View style={local.info}>
              <Ionicons name="information-circle-outline" size={18} color={colors.brandDark} />
              <Text style={local.infoText}>
                Học sinh và phụ huynh của lớp sẽ nhận thông báo ngay khi giao.
              </Text>
            </View>
          )}

          {formError && (
            <View style={local.banner}>
              <Text style={local.bannerText}>{formError}</Text>
            </View>
          )}

          <TouchableOpacity
            onPress={submit}
            disabled={!canSave}
            style={[local.submit, !canSave && { opacity: 0.6 }]}
            accessibilityRole="button"
            accessibilityState={{ disabled: !canSave, busy: submitting }}
          >
            {submitting ? (
              <ActivityIndicator color={colors.white} />
            ) : (
              <Text style={local.submitText}>{saveLabel}</Text>
            )}
          </TouchableOpacity>
        </ScrollView>
      </KeyboardAvoidingView>

      <Modal
        visible={classPickerOpen}
        transparent
        animationType="slide"
        onRequestClose={() => setClassPickerOpen(false)}
      >
        <Pressable style={local.backdrop} onPress={() => setClassPickerOpen(false)}>
          <Pressable style={local.sheet}>
            <Text style={local.sheetTitle}>Chọn lớp</Text>
            <ScrollView style={{ maxHeight: 420 }}>
              {classes.map((c) => {
                const active = c._id === draft.classId;
                return (
                  <TouchableOpacity
                    key={c._id}
                    style={local.sheetRow}
                    onPress={() => {
                      update({ classId: c._id });
                      setClassPickerOpen(false);
                    }}
                    accessibilityRole="radio"
                    accessibilityState={{ selected: active }}
                  >
                    <Text style={[local.sheetRowText, active && { color: COLORS.primary, fontWeight: "700" }]}>
                      {c.name}
                    </Text>
                    {active && <Ionicons name="checkmark" size={20} color={COLORS.primary} />}
                  </TouchableOpacity>
                );
              })}
            </ScrollView>
          </Pressable>
        </Pressable>
      </Modal>
    </View>
  );
}

function Field({
  label,
  required,
  error,
  children,
}: {
  label: string;
  required?: boolean;
  error?: string;
  children: ReactNode;
}) {
  return (
    <View style={local.field}>
      <Text style={local.label}>
        {label}
        {required ? <Text style={{ color: colors.red }}> *</Text> : null}
      </Text>
      {children}
      {error ? <Text style={local.error}>{error}</Text> : null}
    </View>
  );
}

const local = StyleSheet.create({
  container: { flex: 1, backgroundColor: COLORS.background },
  body: { padding: 16, gap: 16, paddingBottom: 40 },
  field: { gap: 6 },
  label: { fontSize: 14, fontWeight: "600", color: colors.ink },
  input: {
    minHeight: 48,
    backgroundColor: colors.white,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: colors.line,
    paddingHorizontal: 14,
    paddingVertical: 12,
    fontSize: 15,
    color: COLORS.text,
  },
  inputRow: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 8 },
  inputText: { flex: 1, fontSize: 15, color: COLORS.text },
  inputLocked: { backgroundColor: colors.page },
  inputError: { borderColor: colors.red },
  placeholder: { color: colors.muted },
  scoreInput: { minHeight: 46, paddingVertical: 0 },
  textarea: { minHeight: 110 },
  skeleton: { backgroundColor: colors.line, borderColor: colors.line },
  row: { flexDirection: "row", gap: 8 },
  hint: { fontSize: 12, color: COLORS.muted },
  error: { fontSize: 13, color: colors.red },
  info: {
    flexDirection: "row",
    gap: 8,
    backgroundColor: colors.brandSoft,
    borderRadius: 12,
    padding: 12,
    alignItems: "flex-start",
  },
  infoText: { flex: 1, fontSize: 13, color: colors.brandDark, lineHeight: 18 },
  banner: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    backgroundColor: colors.redSoft,
    borderRadius: 12,
    padding: 12,
  },
  bannerText: { flex: 1, fontSize: 13, color: colors.red },
  bannerAction: { fontSize: 13, fontWeight: "700", color: colors.red },
  submit: {
    minHeight: 52,
    borderRadius: 12,
    backgroundColor: COLORS.primary,
    alignItems: "center",
    justifyContent: "center",
  },
  submitText: { color: colors.white, fontSize: 16, fontWeight: "700" },
  pickerDone: { alignSelf: "flex-end", padding: 10 },
  pickerDoneText: { color: COLORS.primary, fontWeight: "700", fontSize: 15 },
  backdrop: { flex: 1, backgroundColor: "rgba(0,0,0,0.35)", justifyContent: "flex-end" },
  sheet: {
    backgroundColor: colors.white,
    borderTopLeftRadius: 20,
    borderTopRightRadius: 20,
    padding: 16,
    paddingBottom: 32,
    gap: 8,
  },
  sheetTitle: { fontSize: 16, fontWeight: "700", color: COLORS.text, marginBottom: 4 },
  sheetRow: {
    minHeight: 48,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: COLORS.border,
  },
  sheetRowText: { fontSize: 15, color: COLORS.text },
});
