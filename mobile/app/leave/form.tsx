import { useEffect, useState } from "react";
import { ActivityIndicator, Alert, KeyboardAvoidingView, Platform, ScrollView, StyleSheet, Text, TextInput, TouchableOpacity, View } from "react-native";
import { router, useLocalSearchParams, useNavigation } from "expo-router";
import { usePreventRemove } from "@react-navigation/native";
import { Ionicons } from "@expo/vector-icons";
import { MessageState, ScreenHeader, Segmented, styles as ui } from "@/components/assignments/ui";
import { Choices, DayField, Field, LessonChecks, styles as fields } from "@/components/leave/fields";
import { LeavePhotos } from "@/components/leave/LeavePhotos";
import { Button } from "@/components/ui";
import { useEnsureChildren } from "@/lib/children/use-ensure-children";
import { isStaleLesson, LEAVE_NOTE_MAX, leaveError, MSG_NOT_OPEN, sendLeave, type LeaveReason } from "@/lib/leave/api";
import { checkLeave, classCount, firstDay, lastDay, lessonKey, moveRange, type LeaveErrors, type LeaveMode } from "@/lib/leave/form";
import { dropPhoto, uploadPhoto, type LeavePhoto } from "@/lib/leave/photos";
import { linesByClass, REASON_TEXT } from "@/lib/leave/text";
import { useLessons } from "@/lib/leave/use-lessons";
import { useAuthStore } from "@/lib/stores/auth-store";
import { useChildrenStore } from "@/lib/stores/children-store";
import { colors } from "@/lib/theme/colors";

const REASONS = (["sick", "family", "other"] as const).map((key) => ({ key, label: REASON_TEXT[key] }));

/** Ask leave for a child. ?studentId, ?classId and ?start (ISO): opened from that lesson. */
export default function LeaveFormScreen() {
  const params = useLocalSearchParams<{ studentId?: string; classId?: string; start?: string }>();
  const navigation = useNavigation();
  const isParent = useAuthStore((s) => s.user?.role === "parent");
  useEnsureChildren();
  const children = useChildrenStore((s) => s.children).filter((c) => !c.archivedAt);
  const selectedId = useChildrenStore((s) => s.selectedChild?._id);
  const [pickedChild, setPickedChild] = useState(params.studentId || undefined);
  const child = children.find((c) => c._id === (pickedChild ?? selectedId)) ?? children[0];

  const asked = params.classId && params.start ? lessonKey({ classId: params.classId, startTime: params.start }) : null;
  const [start] = useState(() => firstDay(params.start, Date.now()));
  const [mode, setMode] = useState<LeaveMode>("pick");
  const [range, setRange] = useState({ from: start, to: start });
  const [chosen, setChosen] = useState<ReadonlySet<string>>(() => new Set(asked ? [asked] : []));
  const [reason, setReason] = useState<LeaveReason | null>(null);
  const [note, setNote] = useState("");
  const [photos, setPhotos] = useState<LeavePhoto[]>([]);
  const [tried, setTried] = useState(false);
  const [sending, setSending] = useState(false);
  const [sent, setSent] = useState(false);
  const [failed, setFailed] = useState<string | null>(null);

  const days = mode === "pick" ? { from: start, to: lastDay(start) } : range;
  const { list, error, reload } = useLessons(isParent ? child?._id : undefined, days.from, days.to);
  const open = (list ?? []).filter((l) => l.canRequest);
  const lessons = mode === "pick" ? open.filter((l) => chosen.has(lessonKey(l))) : open;
  const alreadyAsked = (list ?? []).filter((l) => l.blockedReason === "HAS_REQUEST").length;
  const requests = classCount(lessons);
  const errors: LeaveErrors = tried ? checkLeave({ lessons, reason, note }) : {};

  const dirty = !sent && (!!reason || !!note.trim() || photos.length > 0);
  usePreventRemove(dirty, ({ data }) => {
    Alert.alert("Bỏ đơn đang viết?", "Nội dung bạn vừa nhập sẽ không được lưu.", [
      { text: "Ở lại", style: "cancel" },
      {
        text: "Bỏ",
        style: "destructive",
        onPress: () => {
          photos.forEach((p) => void dropPhoto(p));
          navigation.dispatch(data.action);
        },
      },
    ]);
  });
  // After the guard above is off
  useEffect(() => {
    if (sent) router.dismissTo("/leave");
  }, [sent]);

  const chooseChild = (id: string) => {
    if (id === child?._id) return;
    setPickedChild(id);
    setChosen(new Set());
  };
  const toggle = (key: string) =>
    setChosen((old) => {
      const next = new Set(old);
      if (!next.delete(key)) next.add(key);
      return next;
    });

  const send = async () => {
    setTried(true);
    setFailed(null);
    if (sending || !child || !list || !reason || Object.keys(checkLeave({ lessons, reason, note })).length) return;
    setSending(true);
    try {
      const ready: LeavePhoto[] = [];
      for (const photo of photos) {
        const id = photo.id ?? (await uploadPhoto(photo));
        ready.push({ ...photo, id });
        setPhotos((now) => now.map((p) => (p.uri === photo.uri ? { ...p, id } : p)));
      }
      await sendLeave({ studentId: child._id, lessons, reason, note, imageIds: ready.flatMap((p) => p.id ?? []) });
      setSent(true);
    } catch (e) {
      setFailed(leaveError(e, "Chưa gửi được đơn. Vui lòng thử lại."));
      if (isStaleLesson(e)) reload();
    } finally {
      setSending(false);
    }
  };

  if (!isParent || !child || error === MSG_NOT_OPEN) {
    return (
      <View style={styles.screen}>
        <ScreenHeader title="Xin nghỉ" />
        <MessageState
          icon="information-circle-outline"
          title={!isParent ? "Chỉ phụ huynh gửi được đơn xin nghỉ" : child ? "Chưa xin nghỉ trên ứng dụng được" : "Chưa có học sinh nào"}
          text={!isParent ? undefined : child ? MSG_NOT_OPEN : "Tài khoản của bạn chưa liên kết với học sinh. Hãy liên hệ trung tâm."}
        />
      </View>
    );
  }

  return (
    <View style={styles.screen}>
      <ScreenHeader title="Xin nghỉ" />
      <KeyboardAvoidingView style={styles.screen} behavior={Platform.OS === "ios" ? "padding" : undefined}>
        <ScrollView contentContainerStyle={styles.body} keyboardShouldPersistTaps="handled">
          <Field label="Con">
            {children.length > 1 ? (
              <Choices options={children.map((c) => ({ key: c._id, label: c.name }))} value={child._id} onChange={chooseChild} />
            ) : (
              <Text style={styles.child}>{child.name}</Text>
            )}
          </Field>

          <Segmented<LeaveMode>
            value={mode}
            onChange={setMode}
            options={[
              { key: "pick", label: "Chọn buổi" },
              { key: "days", label: "Nhiều ngày" },
            ]}
          />

          {mode === "days" && (
            <View style={styles.days}>
              <View style={styles.day}>
                <DayField label="Từ ngày" value={range.from} min={start} onChange={(d) => setRange((r) => moveRange(r, "from", d))} />
              </View>
              <View style={styles.day}>
                <DayField label="Đến ngày" value={range.to} min={range.from} max={lastDay(range.from)} onChange={(d) => setRange((r) => moveRange(r, "to", d))} />
              </View>
            </View>
          )}

          <Field label={mode === "pick" ? "Buổi xin nghỉ" : "Các buổi trong những ngày này"} error={list && open.length ? errors.lessons : undefined}>
            {error ? (
              <View style={styles.failed}>
                <Text style={styles.failedText}>{error}</Text>
                <TouchableOpacity onPress={reload} style={styles.retry} accessibilityRole="button">
                  <Text style={styles.retryText}>Thử lại</Text>
                </TouchableOpacity>
              </View>
            ) : !list ? (
              <ActivityIndicator style={styles.wait} color={colors.brand} accessibilityLabel="Đang tải lịch học" />
            ) : !open.length ? (
              <Text style={styles.hint}>
                {mode === "pick" ? "14 ngày tới không có buổi nào xin nghỉ được." : "Không có buổi nào xin nghỉ được trong những ngày này."}
              </Text>
            ) : mode === "pick" ? (
              <LessonChecks lessons={open} chosen={chosen} onToggle={toggle} />
            ) : (
              <View style={ui.card}>
                <Text style={styles.sum}>Con sẽ nghỉ {lessons.length} buổi</Text>
                {linesByClass(lessons).map((line) => (
                  <Text key={line} style={styles.text}>
                    {line}
                  </Text>
                ))}
              </View>
            )}
            {alreadyAsked > 0 && <Text style={styles.hint}>{alreadyAsked} buổi đã có đơn xin nghỉ nên không hiện ở đây.</Text>}
          </Field>

          {requests > 1 && (
            <View style={styles.info}>
              <Ionicons name="information-circle-outline" size={18} color={colors.brandDark} />
              <Text style={styles.infoText}>
                Những buổi này thuộc {requests} lớp nên app gửi {requests} đơn. Giáo viên lớp nào duyệt đơn của lớp đó.
              </Text>
            </View>
          )}

          <Field label="Lý do" error={errors.reason}>
            <Choices options={REASONS} value={reason} onChange={setReason} />
          </Field>

          <Field label="Ghi chú" note={reason === "other" ? "(bắt buộc)" : "(không bắt buộc)"} error={errors.note}>
            <TextInput
              value={note}
              onChangeText={setNote}
              maxLength={LEAVE_NOTE_MAX}
              multiline
              textAlignVertical="top"
              style={[fields.input, styles.note, !!errors.note && styles.bad]}
              accessibilityLabel="Ghi chú"
            />
          </Field>

          <LeavePhotos photos={photos} onChange={setPhotos} disabled={sending} />

          {failed && (
            <Text style={[styles.failed, styles.failedText]} accessibilityLiveRegion="polite">
              {failed}
            </Text>
          )}
          <Button title={requests > 1 ? `Gửi ${requests} đơn` : "Gửi đơn"} onPress={send} loading={sending} disabled={!list || !open.length} fullWidth />
        </ScrollView>
      </KeyboardAvoidingView>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.page },
  body: { padding: 16, gap: 16, paddingBottom: 40 },
  child: { fontSize: 16, fontWeight: "700", color: colors.ink },
  days: { flexDirection: "row", gap: 10 },
  day: { flex: 1 },
  wait: { minHeight: 56 },
  hint: { fontSize: 13, lineHeight: 19, color: colors.muted },
  sum: { fontSize: 15, fontWeight: "700", color: colors.ink },
  text: { fontSize: 15, lineHeight: 21, color: colors.ink },
  info: { flexDirection: "row", gap: 8, borderRadius: 12, padding: 12, backgroundColor: colors.brandSoft },
  infoText: { flex: 1, fontSize: 13, lineHeight: 19, color: colors.brandDark },
  note: { minHeight: 84, fontSize: 15, color: colors.ink },
  bad: { borderColor: colors.red },
  failed: { borderRadius: 12, padding: 12, backgroundColor: colors.redSoft },
  failedText: { fontSize: 14, lineHeight: 20, color: colors.red },
  retry: { minHeight: 44, justifyContent: "center", alignSelf: "flex-start" },
  retryText: { fontSize: 14, fontWeight: "700", color: colors.red },
});
