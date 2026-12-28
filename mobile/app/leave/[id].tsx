import { useCallback, useState } from "react";
import { ActivityIndicator, Alert, ScrollView, StyleSheet, Text, TouchableOpacity, View } from "react-native";
import { useFocusEffect, useLocalSearchParams } from "expo-router";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { Ionicons } from "@expo/vector-icons";
import { ImageViewer } from "@/components/assignments/files";
import { LoadingState, MessageState, Pill, ScreenHeader, styles as ui } from "@/components/assignments/ui";
import { CancelButton, LeaveAnswer } from "@/components/leave/LeaveCard";
import { RejectSheet } from "@/components/leave/RejectSheet";
import { ReviewButtons } from "@/components/leave/ReviewCard";
import { openPrivateFile } from "@/lib/assignments/files";
import { formatPhone } from "@/lib/attendance/alerts";
import { callPhone } from "@/lib/call-phone";
import { formatTimeRangeVN } from "@/lib/format/date";
import { fetchLeave, isNotOpen, leaveError, type LeaveImage, type LeaveRequest } from "@/lib/leave/api";
import { historyText, lessonText, REASON_TEXT, STATUS_PILL } from "@/lib/leave/text";
import { useCancelLeave } from "@/lib/leave/use-cancel-leave";
import { useReviewLeave } from "@/lib/leave/use-review-leave";
import { goBack } from "@/lib/navigation/go-back";
import { colors } from "@/lib/theme/colors";

const LESSON_NOTE = { active: "", cancelled: " (lớp nghỉ buổi này)", moved: " (đã dời sang ngày khác)" };

/** One leave request. Opened from the list, the timetable, attendance or a notification; the server decides who sees and does what. */
export default function LeaveScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const [leave, setLeave] = useState<LeaveRequest | null>(null);
  const [error, setError] = useState<{ text: string; final: boolean } | null>(null);

  const load = useCallback(async () => {
    setError(null);
    try {
      setLeave(await fetchLeave(id));
    } catch (e: any) {
      const gone = e?.response?.status === 404 && !isNotOpen(e);
      setError({
        text: gone ? "Đơn không còn, hoặc bạn không xem được đơn này." : leaveError(e, "Không tải được đơn xin nghỉ."),
        final: gone || isNotOpen(e),
      });
    }
  }, [id]);
  useFocusEffect(
    useCallback(() => {
      void load();
    }, [load]),
  );
  const { busyId, ask } = useCancelLeave(load);
  const review = useReviewLeave(load);
  const insets = useSafeAreaInsets();

  if (!leave) {
    return (
      <View style={styles.screen}>
        <ScreenHeader title="Đơn xin nghỉ" />
        {error ? (
          <MessageState
            icon="alert-circle-outline"
            title="Không mở được đơn"
            text={error.text}
            actionLabel={error.final ? "Quay lại" : "Thử lại"}
            onAction={error.final ? () => goBack() : load}
          />
        ) : (
          <LoadingState />
        )}
      </View>
    );
  }

  const phone = leave.sender?.phone;
  return (
    <View style={styles.screen}>
      <ScreenHeader title="Đơn xin nghỉ" subtitle={[leave.student?.name, leave.class?.name].filter(Boolean).join(" · ")} />
      <ScrollView contentContainerStyle={styles.body}>
        <View style={ui.card}>
          <View style={styles.row}>
            <Text style={styles.label}>Trạng thái</Text>
            <Pill pill={STATUS_PILL[leave.status]} />
          </View>
          <Text style={styles.muted}>{historyText(leave)}</Text>
          {leave.status === "rejected" && <LeaveAnswer item={leave} />}
        </View>

        <View style={ui.card}>
          <Text style={styles.label}>{leave.lessons.length > 1 ? `${leave.lessons.length} buổi xin nghỉ` : "Buổi xin nghỉ"}</Text>
          {leave.lessons.map((l) => (
            <Text key={l.startTime} style={styles.text}>
              {lessonText(l.startTime).replace(/, .*/, "")}, {formatTimeRangeVN(l.startTime, l.endTime)}
              {LESSON_NOTE[l.state]}
            </Text>
          ))}
          {leave.teacher && <Text style={styles.muted}>Giáo viên: {leave.teacher.name}</Text>}
        </View>

        <View style={ui.card}>
          <Text style={styles.label}>Lý do</Text>
          <Text style={styles.text}>{REASON_TEXT[leave.reason]}</Text>
          {leave.note && <Text style={styles.text}>{leave.note}</Text>}
          {leave.images.map((image, i) => (
            <ImageRow key={image._id} image={image} index={i} />
          ))}
        </View>

        {leave.sender && (phone || leave.canReview) && (
          <View style={ui.card}>
            <Text style={styles.label}>Người gửi</Text>
            <View style={styles.row}>
              <Text style={[styles.text, styles.sender]}>{leave.sender.name}</Text>
              {phone && (
                <TouchableOpacity style={styles.call} onPress={() => callPhone(phone)} accessibilityRole="button">
                  <Ionicons name="call-outline" size={18} color={colors.brandDark} />
                  <Text style={styles.open}>Gọi {formatPhone(phone)}</Text>
                </TouchableOpacity>
              )}
            </View>
          </View>
        )}

        {leave.canCancel && <CancelButton busy={busyId === leave._id} onPress={() => ask(leave._id)} />}
      </ScrollView>
      {leave.canReview && (
        <View style={[styles.bar, { paddingBottom: insets.bottom + 14 }]}>
          <ReviewButtons busy={!!review.busyId} onApprove={() => review.approve(leave)} onReject={() => review.askReject(leave)} />
        </View>
      )}
      <RejectSheet {...review.sheet} />
    </View>
  );
}

function ImageRow({ image, index }: { image: LeaveImage; index: number }) {
  const [opening, setOpening] = useState(false);
  const [shown, setShown] = useState<{ uri: string; name: string } | null>(null);
  const name = `Ảnh kèm ${index + 1}`;

  const open = async () => {
    setOpening(true);
    try {
      const file = await openPrivateFile(`/leave-requests/images/${image._id}`, {
        cacheFolder: "leave-images",
        key: image._id,
        nameHint: image.fileName,
        inlineImages: true,
      });
      if (file.kind === "image") setShown({ uri: file.uri, name });
    } catch (e: any) {
      Alert.alert("Không mở được ảnh", e?.message || "Vui lòng thử lại sau.");
    } finally {
      setOpening(false);
    }
  };

  return (
    <>
      <TouchableOpacity
        style={styles.image}
        onPress={open}
        disabled={opening}
        accessibilityRole="button"
        accessibilityLabel={`Xem ${name.toLowerCase()}`}
        accessibilityState={{ busy: opening }}
      >
        <Ionicons name="image-outline" size={20} color={colors.brandDark} />
        <Text style={styles.imageText}>{name}</Text>
        {opening ? <ActivityIndicator size="small" color={colors.brand} /> : <Text style={styles.open}>Xem</Text>}
      </TouchableOpacity>
      <ImageViewer image={shown} onClose={() => setShown(null)} />
    </>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.page },
  body: { padding: 16, gap: 12, paddingBottom: 40 },
  row: { flexDirection: "row", alignItems: "center", justifyContent: "space-between" },
  label: { fontSize: 13, fontWeight: "700", color: colors.ink },
  text: { fontSize: 15, lineHeight: 21, color: colors.ink },
  muted: { fontSize: 13, color: colors.muted },
  sender: { flex: 1 },
  call: { minHeight: 44, flexDirection: "row", alignItems: "center", gap: 6 },
  bar: { backgroundColor: colors.white, borderTopWidth: 1, borderTopColor: colors.line, paddingTop: 14, paddingHorizontal: 14 },
  image: {
    minHeight: 44,
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    paddingHorizontal: 10,
    borderRadius: 10,
    backgroundColor: colors.page,
  },
  imageText: { flex: 1, fontSize: 14, color: colors.ink },
  open: { fontSize: 14, fontWeight: "600", color: colors.brandDark },
});
