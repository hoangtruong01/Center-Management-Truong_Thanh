import { ReactNode, useCallback, useEffect, useRef, useState } from "react";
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
import {
  at,
  checkConflicts,
  Conflict,
  conflictText,
  STUDENT_CONFLICT_NOTE,
  StudentConflicts,
  studentConflictText,
  createPayload,
  createRequest,
  draftFromRequest,
  DraftErrors,
  emptyDraft,
  fetchMissedSessions,
  fetchRequest,
  fetchTeachingClasses,
  hasErrors,
  hhmm,
  isDirty,
  MakeupDraft,
  MakeupRequest,
  MissedSession,
  REASON_MAX,
  requestErrorMessage,
  resendDraft,
  setFlash,
  TeachingClass,
  toMinutes,
  updatePayload,
  updateRequest,
  usualSlot,
  validateDraft,
} from "@/lib/makeup/requests";
import { COLORS, LoadingState, MessageState, ScreenHeader, styles as ui } from "@/components/assignments/ui";
import { colors } from "@/lib/theme/colors";

type LoadState = "loading" | "ready" | "error";
type ConflictState = "idle" | "checking" | "ok" | "conflict" | "failed";
type Picker = "date" | "start" | "end" | null;

const pad = (n: number) => String(n).padStart(2, "0");
const dateText = (d: Date) => `${pad(d.getDate())}/${pad(d.getMonth() + 1)}/${d.getFullYear()}`;

/**
 * /makeup/form                 → new request (?classId=, ?date=YYYY-MM-DD pre-fill)
 * /makeup/form?id=<id>         → change the time of a pending request
 * /makeup/form?from=<id>       → send a refused request again
 */
export default function MakeupFormScreen() {
  const params = useLocalSearchParams<{ id?: string; from?: string; classId?: string; date?: string; then?: string }>();
  const role = useAuthStore((s) => s.user?.role);
  const navigation = useNavigation();
  const editing = !!params.id;

  const [loadState, setLoadState] = useState<LoadState>("loading");
  const [loadError, setLoadError] = useState<string | null>(null);
  const [gone, setGone] = useState(false);
  const [classes, setClasses] = useState<TeachingClass[]>([]);
  const [original, setOriginal] = useState<MakeupRequest | null>(null);
  const [draft, setDraft] = useState<MakeupDraft>(() => emptyDraft(undefined));
  const [base, setBase] = useState<MakeupDraft>(draft);
  const [errors, setErrors] = useState<DraftErrors & { original?: string }>({});
  const [attempted, setAttempted] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [leaving, setLeaving] = useState(false);
  const [picker, setPicker] = useState<Picker>(null);
  const [classPickerOpen, setClassPickerOpen] = useState(false);
  const [missedOpen, setMissedOpen] = useState(false);
  const [missed, setMissed] = useState<MissedSession[] | null>(null);
  const [missedFailed, setMissedFailed] = useState(false);
  const [conflictState, setConflictState] = useState<ConflictState>("idle");
  const [conflicts, setConflicts] = useState<Conflict[]>([]);
  // Students busy in another class at that time: shown, never blocks sending.
  const [studentConflicts, setStudentConflicts] = useState<StudentConflicts | null>(null);
  const conflictRun = useRef(0);

  const load = useCallback(async () => {
    setLoadState("loading");
    setLoadError(null);
    setGone(false);
    try {
      if (params.id) {
        const r = await fetchRequest(params.id);
        if (r.status !== "pending") {
          setGone(true);
          setLoadError("Yêu cầu này đã được xử lý, không đổi giờ được nữa.");
          setLoadState("error");
          return;
        }
        const d = draftFromRequest(r);
        setOriginal(r);
        setDraft(d);
        setBase(d);
      } else {
        const list = await fetchTeachingClasses();
        setClasses(list);
        let d: MakeupDraft;
        if (params.from) {
          const r = await fetchRequest(params.from);
          d = resendDraft(r, list.find((c) => c._id === r.classId));
        } else {
          const cls = list.find((c) => c._id === params.classId) ?? (list.length === 1 ? list[0] : undefined);
          const day = params.date && /^\d{4}-\d{2}-\d{2}$/.test(params.date) ? new Date(`${params.date}T12:00:00`) : undefined;
          d = emptyDraft(cls, new Date(), day);
        }
        setDraft(d);
        // Pre-filled values are not edits: leaving right away asks nothing
        setBase(d);
      }
      setLoadState("ready");
    } catch (e: any) {
      if (e?.response?.status === 404) {
        setGone(true);
        setLoadError("Không tìm thấy yêu cầu, hoặc bạn không còn dạy lớp này.");
      } else {
        setLoadError(friendlyError(e, params.id || params.from ? "Không tải được yêu cầu." : "Không tải được danh sách lớp"));
      }
      setLoadState("error");
    }
  }, [params.id, params.from, params.classId, params.date]);

  useEffect(() => {
    load();
  }, [load]);

  // Opened from Lịch dạy: after sending, show the list of requests (draft (4))
  const sentRef = useRef(false);
  useEffect(() => {
    if (!leaving) return;
    if (sentRef.current && params.then === "list") router.replace("/makeup" as any);
    else router.back();
  }, [leaving, params.then]);

  // Missed sessions of the chosen class (new request / resend only)
  useEffect(() => {
    setMissed(null);
    setMissedFailed(false);
    if (editing || !draft.classId || loadState !== "ready") return;
    let alive = true;
    fetchMissedSessions(draft.classId)
      .then((list) => alive && setMissed(list))
      .catch(() => alive && setMissedFailed(true));
    return () => {
      alive = false;
    };
  }, [editing, draft.classId, loadState]);

  // Clash with the teacher's own lessons, checked again when the time changes
  // The class is part of the key: its students are checked too.
  const slotKey = `${draft.classId}|${draft.date.toDateString()}|${draft.start}|${draft.end}`;
  useEffect(() => {
    const s = toMinutes(draft.start);
    const e = toMinutes(draft.end);
    if (loadState !== "ready" || s === null || e === null || e <= s || at(draft.date, draft.start).getTime() <= Date.now()) {
      conflictRun.current++;
      setConflictState("idle");
      setConflicts([]);
      setStudentConflicts(null);
      return;
    }
    const run = ++conflictRun.current;
    setConflictState("checking");
    setStudentConflicts(null);
    const timer = setTimeout(() => {
      checkConflicts(draft, original?._id)
        .then(({ teacher, students }) => {
          if (run !== conflictRun.current) return;
          setConflicts(teacher);
          setStudentConflicts(students);
          setConflictState(teacher.length > 0 ? "conflict" : "ok");
        })
        .catch(() => {
          if (run !== conflictRun.current) return;
          setConflicts([]);
          setStudentConflicts(null);
          setConflictState("failed");
        });
    }, 400);
    return () => clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [slotKey, loadState, original?._id]);

  const dirty = !leaving && loadState === "ready" && isDirty(draft, base);
  usePreventRemove(dirty, ({ data }) => {
    Alert.alert(editing ? "Bỏ thay đổi?" : "Bỏ yêu cầu đang soạn?", "Nội dung bạn vừa nhập sẽ không được lưu.", [
      { text: "Ở lại", style: "cancel" },
      { text: "Bỏ", style: "destructive", onPress: () => navigation.dispatch(data.action) },
    ]);
  });

  const update = (patch: Partial<MakeupDraft>) => {
    const next = { ...draft, ...patch };
    setDraft(next);
    setFormError(null);
    if (attempted) setErrors(validateDraft(next));
  };

  const chooseClass = (cls: TeachingClass) => {
    const slot = usualSlot(cls, draft.date);
    const keepTime = draft.classId === cls._id;
    update({
      classId: cls._id,
      start: keepTime ? draft.start : slot.start,
      end: keepTime ? draft.end : slot.end,
      originalSessionId: keepTime ? draft.originalSessionId : "",
      originalLabel: keepTime ? draft.originalLabel : "",
    });
    setClassPickerOpen(false);
  };

  const onPick = (event: DateTimePickerEvent, picked?: Date) => {
    const mode = picker;
    if (Platform.OS !== "ios") setPicker(null);
    if (event.type !== "set" || !picked || !mode) return;
    if (mode === "date") {
      const d = new Date(picked);
      d.setHours(12, 0, 0, 0);
      update({ date: d });
      return;
    }
    const time = hhmm(picked);
    if (mode === "start") {
      // Keep the lesson length when moving the start
      const s0 = toMinutes(draft.start);
      const e0 = toMinutes(draft.end);
      const s1 = toMinutes(time)!;
      const length = s0 !== null && e0 !== null && e0 > s0 ? e0 - s0 : 90;
      const end = Math.min(s1 + length, 23 * 60 + 59);
      update({ start: time, end: `${pad(Math.floor(end / 60))}:${pad(end % 60)}` });
    } else {
      update({ end: time });
    }
  };

  const className = editing
    ? original?.className ?? "Lớp học"
    : classes.find((c) => c._id === draft.classId)?.name;

  const submit = async () => {
    if (submitting || loadState !== "ready") return;
    setAttempted(true);
    setFormError(null);
    const errs = validateDraft(draft);
    setErrors(errs);
    if (hasErrors(errs)) return;
    if (conflictState === "conflict" || conflictState === "checking") return;

    setSubmitting(true);
    try {
      if (original) {
        const body = updatePayload(draft, original);
        if (body) {
          await updateRequest(original._id, body);
          setFlash("Đã đổi giờ, yêu cầu vẫn chờ trung tâm duyệt");
        }
      } else {
        await createRequest(createPayload(draft, className ?? "Lớp học"));
        setFlash("Đã gửi yêu cầu, chờ trung tâm duyệt");
        sentRef.current = true;
      }
      setLeaving(true);
    } catch (e: any) {
      const known = requestErrorMessage(e, original ? "Chưa lưu được thay đổi, thử lại" : "Chưa gửi được yêu cầu, thử lại");
      if (known.leave) {
        Alert.alert(known.message, undefined, [{ text: "Đóng", onPress: () => setLeaving(true) }]);
      } else if (known.field) {
        setErrors((prev) => ({ ...prev, [known.field!]: known.message }));
      } else {
        setFormError(known.message);
      }
    } finally {
      setSubmitting(false);
    }
  };

  const title = editing ? "Đổi giờ buổi bù" : "Yêu cầu buổi bù";

  if (role !== "teacher") {
    return (
      <View style={local.container}>
        <ScreenHeader title={title} />
        <MessageState icon="lock-closed-outline" title="Chỉ giáo viên gửi được yêu cầu buổi bù" />
      </View>
    );
  }

  if (loadState === "loading") {
    return (
      <View style={local.container}>
        <ScreenHeader title={title} />
        <LoadingState />
      </View>
    );
  }

  if (loadState === "error") {
    return (
      <View style={local.container}>
        <ScreenHeader title={title} />
        <MessageState
          icon="alert-circle-outline"
          title={editing || params.from ? "Không mở được yêu cầu" : "Không tải được danh sách lớp"}
          text={loadError || undefined}
          actionLabel={gone ? "Quay lại" : "Thử lại"}
          onAction={gone ? () => setLeaving(true) : load}
        />
      </View>
    );
  }

  if (!editing && classes.length === 0) {
    return (
      <View style={local.container}>
        <ScreenHeader title={title} />
        <MessageState icon="school-outline" title="Bạn chưa được phân lớp nào" text="Liên hệ trung tâm để được phân lớp." />
      </View>
    );
  }

  // Only the teacher's own clash blocks; student clashes are a warning.
  const blocked = conflictState === "conflict" || conflictState === "checking";
  const studentWarning = studentConflictText(studentConflicts);
  const canSave = !submitting && !blocked;
  const saveLabel = editing ? "Lưu giờ mới" : "Gửi yêu cầu";
  const originalText = draft.originalSessionId
    ? draft.originalLabel || "Đã chọn"
    : missedFailed
      ? "Chưa tải được buổi đã nghỉ"
      : missed && missed.length === 0
        ? "Không có buổi nghỉ trong 30 ngày qua"
        : "Không chọn";
  const pickerValue = picker === "date" ? draft.date : at(draft.date, picker === "end" ? draft.end : draft.start);
  const today = new Date();
  today.setHours(0, 0, 0, 0);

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
            <Text style={ui.headerActionText}>{editing ? "Lưu" : "Gửi"}</Text>
          </TouchableOpacity>
        }
      />
      <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === "ios" ? "padding" : undefined}>
        <ScrollView contentContainerStyle={local.body} keyboardShouldPersistTaps="handled">
          <Field label="Lớp" required error={errors.classId}>
            {editing ? (
              <View style={[local.input, local.inputRow, local.inputLocked]}>
                <Text style={local.inputText}>{className}</Text>
                <Ionicons name="lock-closed" size={16} color={COLORS.muted} />
              </View>
            ) : (
              <TouchableOpacity
                style={[local.input, local.inputRow, errors.classId && local.inputError]}
                onPress={() => setClassPickerOpen(true)}
                accessibilityRole="button"
                accessibilityLabel={`Lớp: ${className ?? "chưa chọn"}`}
              >
                <Text style={[local.inputText, !className && local.placeholder]}>{className ?? "Chọn lớp"}</Text>
                <Ionicons name="chevron-down" size={18} color={COLORS.muted} />
              </TouchableOpacity>
            )}
          </Field>

          {!editing && (
            <Field label="Bù cho buổi" error={errors.original}>
              <TouchableOpacity
                style={[local.input, local.inputRow, (!draft.classId || !missed?.length) && local.inputLocked]}
                disabled={!draft.classId || !missed?.length}
                onPress={() => setMissedOpen(true)}
                accessibilityRole="button"
                accessibilityLabel={`Bù cho buổi: ${originalText}`}
              >
                <Text style={[local.inputText, !draft.originalSessionId && local.placeholder]}>
                  {draft.classId && missed === null && !missedFailed ? "Đang tải…" : originalText}
                </Text>
                <Ionicons name="chevron-down" size={18} color={COLORS.muted} />
              </TouchableOpacity>
              <Text style={local.hint}>Tuỳ chọn: buổi đã huỷ hoặc đã qua trong 30 ngày gần đây.</Text>
            </Field>
          )}

          <Field label="Ngày" required>
            <TouchableOpacity
              style={[local.input, local.inputRow, errors.time && local.inputError]}
              onPress={() => setPicker("date")}
              accessibilityRole="button"
              accessibilityLabel={`Ngày ${dateText(draft.date)}`}
            >
              <Text style={local.inputText}>{dateText(draft.date)}</Text>
              <Ionicons name="calendar-outline" size={18} color={COLORS.muted} />
            </TouchableOpacity>
          </Field>

          <Field label="Giờ" required error={errors.time}>
            <View style={local.row}>
              {(["start", "end"] as const).map((k) => (
                <TouchableOpacity
                  key={k}
                  style={[local.input, local.inputRow, { flex: 1 }, errors.time && local.inputError]}
                  onPress={() => setPicker(k)}
                  accessibilityRole="button"
                  accessibilityLabel={`${k === "start" ? "Giờ bắt đầu" : "Giờ kết thúc"} ${draft[k]}`}
                >
                  <Text style={local.inputText}>{draft[k]}</Text>
                  <Ionicons name="time-outline" size={18} color={COLORS.muted} />
                </TouchableOpacity>
              ))}
            </View>
            {conflictState === "checking" && <Text style={local.hint}>Đang kiểm tra lịch…</Text>}
            {conflictState === "conflict" && (
              <View style={local.conflict}>
                <Ionicons name="warning" size={18} color={colors.red} />
                <Text style={local.conflictText}>{conflictText(conflicts)}. Hãy chọn giờ khác.</Text>
              </View>
            )}
            {(conflictState === "ok" || conflictState === "conflict") && studentWarning && (
              <View style={local.studentWarn} accessibilityLiveRegion="polite">
                <Ionicons name="warning" size={18} color={colors.amber} />
                <View style={{ flex: 1, gap: 2 }}>
                  <Text style={local.studentWarnText}>{studentWarning}</Text>
                  <Text style={local.studentWarnNote}>{STUDENT_CONFLICT_NOTE}</Text>
                </View>
              </View>
            )}
            {conflictState === "failed" && (
              <Text style={local.hint}>Chưa kiểm tra được lịch trùng. Bạn vẫn gửi được, trung tâm sẽ kiểm lại.</Text>
            )}
          </Field>

          {picker && (
            <View>
              <DateTimePicker
                value={pickerValue}
                mode={picker === "date" ? "date" : "time"}
                is24Hour
                minimumDate={picker === "date" ? today : undefined}
                display={Platform.OS === "ios" ? "spinner" : "default"}
                onChange={onPick}
              />
              {Platform.OS === "ios" && (
                <TouchableOpacity onPress={() => setPicker(null)} style={local.pickerDone} accessibilityRole="button">
                  <Text style={local.pickerDoneText}>Xong</Text>
                </TouchableOpacity>
              )}
            </View>
          )}

          <Field label="Phòng">
            <TextInput
              value={draft.room}
              onChangeText={(t) => update({ room: t })}
              placeholder="VD: P.201"
              placeholderTextColor={colors.muted}
              maxLength={50}
              style={local.input}
              accessibilityLabel="Phòng"
            />
          </Field>

          <Field label="Lý do" required error={errors.reason}>
            <TextInput
              value={draft.reason}
              onChangeText={(t) => update({ reason: t })}
              placeholder="VD: GV nghỉ ốm buổi 18/12, xin bù vào thứ Bảy"
              placeholderTextColor={colors.muted}
              maxLength={REASON_MAX}
              multiline
              textAlignVertical="top"
              style={[local.input, local.textarea, errors.reason && local.inputError]}
              accessibilityLabel="Lý do"
            />
          </Field>

          <View style={local.info}>
            <Ionicons name="information-circle-outline" size={18} color={colors.brandDark} />
            <Text style={local.infoText}>
              {editing
                ? "Yêu cầu vẫn chờ trung tâm duyệt sau khi đổi giờ."
                : "Buổi bù chỉ có hiệu lực khi trung tâm duyệt. Học sinh chưa thấy buổi này."}
            </Text>
          </View>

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
            {submitting ? <ActivityIndicator color={colors.white} /> : <Text style={local.submitText}>{saveLabel}</Text>}
          </TouchableOpacity>
        </ScrollView>
      </KeyboardAvoidingView>

      <Sheet visible={classPickerOpen} title="Chọn lớp" onClose={() => setClassPickerOpen(false)}>
        {classes.map((c) => (
          <SheetRow key={c._id} label={c.name} active={c._id === draft.classId} onPress={() => chooseClass(c)} />
        ))}
      </Sheet>

      <Sheet visible={missedOpen} title="Bù cho buổi" onClose={() => setMissedOpen(false)}>
        <SheetRow
          label="Không chọn"
          active={!draft.originalSessionId}
          onPress={() => {
            update({ originalSessionId: "", originalLabel: "" });
            setMissedOpen(false);
          }}
        />
        {(missed ?? []).map((m) => (
          <SheetRow
            key={m._id}
            label={`${m.label} (${m.cancelled ? "đã huỷ" : "đã qua"})`}
            active={m._id === draft.originalSessionId}
            onPress={() => {
              update({ originalSessionId: m._id, originalLabel: m.label });
              setErrors((prev) => ({ ...prev, original: undefined }));
              setMissedOpen(false);
            }}
          />
        ))}
      </Sheet>
    </View>
  );
}

function Field({ label, required, error, children }: { label: string; required?: boolean; error?: string; children: ReactNode }) {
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

function Sheet({ visible, title, onClose, children }: { visible: boolean; title: string; onClose: () => void; children: ReactNode }) {
  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
      <Pressable style={local.backdrop} onPress={onClose}>
        <Pressable style={local.sheet}>
          <Text style={local.sheetTitle}>{title}</Text>
          <ScrollView style={{ maxHeight: 420 }}>{children}</ScrollView>
        </Pressable>
      </Pressable>
    </Modal>
  );
}

function SheetRow({ label, active, onPress }: { label: string; active: boolean; onPress: () => void }) {
  return (
    <TouchableOpacity style={local.sheetRow} onPress={onPress} accessibilityRole="radio" accessibilityState={{ selected: active }}>
      <Text style={[local.sheetRowText, active && { color: COLORS.primary, fontWeight: "700" }]}>{label}</Text>
      {active && <Ionicons name="checkmark" size={20} color={COLORS.primary} />}
    </TouchableOpacity>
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
  textarea: { minHeight: 100 },
  row: { flexDirection: "row", gap: 8 },
  hint: { fontSize: 12, color: COLORS.muted },
  error: { fontSize: 13, color: colors.red },
  conflict: { flexDirection: "row", gap: 8, backgroundColor: colors.redSoft, borderRadius: 12, padding: 10, alignItems: "flex-start" },
  conflictText: { flex: 1, fontSize: 13, color: colors.red, lineHeight: 18 },
  studentWarn: { flexDirection: "row", gap: 8, backgroundColor: colors.amberSoft, borderRadius: 12, padding: 10, alignItems: "flex-start" },
  studentWarnText: { fontSize: 13, color: colors.amber, lineHeight: 18, fontWeight: "600" },
  studentWarnNote: { fontSize: 12, color: colors.amber, lineHeight: 17 },
  info: { flexDirection: "row", gap: 8, backgroundColor: colors.brandSoft, borderRadius: 12, padding: 12, alignItems: "flex-start" },
  infoText: { flex: 1, fontSize: 13, color: colors.brandDark, lineHeight: 18 },
  banner: { flexDirection: "row", alignItems: "center", gap: 12, backgroundColor: colors.redSoft, borderRadius: 12, padding: 12 },
  bannerText: { flex: 1, fontSize: 13, color: colors.red },
  submit: { minHeight: 52, borderRadius: 12, backgroundColor: COLORS.primary, alignItems: "center", justifyContent: "center" },
  submitText: { color: colors.white, fontSize: 16, fontWeight: "700" },
  pickerDone: { alignSelf: "flex-end", padding: 10 },
  pickerDoneText: { color: COLORS.primary, fontWeight: "700", fontSize: 15 },
  backdrop: { flex: 1, backgroundColor: "rgba(0,0,0,0.35)", justifyContent: "flex-end" },
  sheet: { backgroundColor: colors.white, borderTopLeftRadius: 20, borderTopRightRadius: 20, padding: 16, paddingBottom: 32, gap: 8 },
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
