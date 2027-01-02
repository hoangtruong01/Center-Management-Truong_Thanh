import {
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
  Modal,
  FlatList,
  TextInput,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { Ionicons } from "@expo/vector-icons";
import { fullDaysOfWeek } from "@/lib/schedule/constants";
import { ATTENDANCE_NOTE_MAX } from "@/lib/offline/attendance-queue";
import { autoAbsentLabel } from "@/lib/attendance/auto";
import { autoAbsentTime, markingText, stateOf, type Marking } from "@/lib/attendance/marking-time";
import { withUnsaved } from "@/lib/attendance/sheet-lock";
import { useNow } from "@/lib/home/use-now";
import { markedKinds, markedText } from "@/lib/done-text";
import { canFill, leaveLabel, type RowLeave } from "@/lib/leave/attendance";
import { ClosingNote, LockNote, SavedMark, UnsavedMark } from "./SheetLockNote";
import { colors } from "@/lib/theme/colors";

/**
 * Teacher attendance sheet of the schedule screen. Moved out of
 * app/(tabs)/schedule.tsx without changing what it shows or does; the
 * screen keeps the state and the save logic and passes them in.
 * The student list is a FlatList (large classes no longer render every row
 * at once); the lesson note is its footer, as before at the end of the list.
 */

/** Order of the approved drawing. "Có phép" comes from an approved leave request and is only shown. */
const CHOICES = [
  { status: "present", label: "Có mặt", icon: "checkmark", color: colors.green },
  { status: "late", label: "Đi muộn", icon: "time", color: colors.amber },
  { status: "absent", label: "Vắng", icon: "close", color: colors.red },
] as const;

export type AttendanceStatus = "present" | "absent" | "late" | "excused";

export interface AttendanceRecordRow {
  studentId: string;
  name: string;
  email: string;
  /** Student code, shown instead of the email (substitute lesson). */
  code?: string;
  status: AttendanceStatus | null;
  /** The server's automatic absence (not marked by a teacher yet). */
  auto?: boolean;
  /** Leave request for this lesson, waiting or approved. */
  leave?: RowLeave;
  /** Chosen but not saved: the lesson was closed first. */
  unsaved?: AttendanceStatus;
}

interface Props {
  visible: boolean;
  onClose: () => void;
  /** class / session being marked (header) */
  item: { className: string; startTime: string; endTime: string; sessionId?: string; sessionStatus?: string } | null;
  date: Date;
  /** What the teacher has chosen. */
  records: AttendanceRecordRow[];
  /** What the server has: shown while the lesson is closed, the choices beside it. */
  saved: AttendanceRecordRow[];
  /** When the lesson can be marked. */
  marking: Marking;
  /** Closed while saving. */
  refused: boolean;
  /** The choices are on the phone, waiting to be sent. */
  kept: boolean;
  note: string;
  onChangeNote: (text: string) => void;
  onSetStatus: (studentId: string, status: AttendanceStatus | null) => void;
  onMarkRemainingPresent: () => void;
  onSave: () => void;
  saving: boolean;
  /** The leave requests of the lesson could not be loaded. */
  leavesFailed?: boolean;
  /** Opens a waiting request to answer it. */
  onOpenLeave?: (requestId: string) => void;
}

export default function AttendanceModal({
  visible,
  onClose,
  item,
  date,
  records: chosen,
  saved,
  marking,
  refused,
  kept,
  note,
  onChangeNote,
  onSetStatus,
  onMarkRemainingPresent,
  onSave,
  saving,
  leavesFailed,
  onOpenLeave,
}: Props) {
  // Every minute: the lesson closes and opens again while the sheet is on screen
  useNow();
  const now = new Date();
  const state = stateOf(marking, now);
  const closed = state !== "open";
  const records = closed ? withUnsaved(saved, chosen) : chosen;
  const unsaved = records.filter((r) => r.unsaved).length;
  const canKeep = state === "paused" && !kept && (unsaved > 0 || !!note);
  const autoAbsentAt = item && autoAbsentTime(date, item, now, marking);

  const renderRow = ({ item: record }: { item: AttendanceRecordRow }) => {
    const autoLabel = autoAbsentLabel(record);
    const { leave } = record;
    const waiting = leave?.status === "pending";
    const excused = record.status === "excused";
    return (
    <View style={styles.attendanceRow}>
      <View style={styles.attendanceStudentInfo}>
        <View style={styles.attendanceAvatar}>
          <Text style={styles.attendanceAvatarText}>
            {record.name.charAt(0).toUpperCase()}
          </Text>
        </View>
        <View style={styles.attendanceStudentDetails}>
          <Text style={styles.attendanceStudentName}>{record.name}</Text>
          {autoLabel ? (
            <View style={styles.autoAbsentPill} accessibilityLabel={`${record.name}: ${autoLabel}, chưa được giáo viên điểm danh`}>
              <Text style={styles.autoAbsentText}>{autoLabel}</Text>
            </View>
          ) : null}
          {waiting || (excused && !closed) ? (
            <View style={[styles.autoAbsentPill, !waiting && styles.excusedPill]}>
              <Text style={[styles.autoAbsentText, !waiting && styles.excusedText]}>{leave ? leaveLabel(leave) : "Có phép"}</Text>
            </View>
          ) : autoLabel ? null : (
            <Text style={styles.attendanceStudentEmail}>{record.code || record.email}</Text>
          )}
          <UnsavedMark record={record} kept={state === "paused" && kept} />
          {waiting && leave?.requestId && onOpenLeave && (
            <TouchableOpacity
              style={styles.leaveLink}
              onPress={() => onOpenLeave(leave.requestId as string)}
              disabled={saving}
              accessibilityRole="button"
              accessibilityLabel={`Xem đơn xin nghỉ của ${record.name}`}
            >
              <Text style={styles.leaveLinkText}>Xem đơn</Text>
            </TouchableOpacity>
          )}
        </View>
      </View>
      {closed ? <SavedMark status={record.status} /> : (
      <View style={styles.attendanceButtons}>
        {CHOICES.map(({ status, label, icon, color }) => {
          const selected = record.status === status;
          return (
            <TouchableOpacity
              key={status}
              style={[
                styles.attendanceStatusBtn,
                { borderColor: color },
                selected && { backgroundColor: color },
              ]}
              onPress={() => onSetStatus(record.studentId, status)}
              accessibilityRole="button"
              accessibilityLabel={`${label}: ${record.name}`}
              accessibilityState={{ selected }}
            >
              <Ionicons name={icon} size={20} color={selected ? colors.white : color} />
            </TouchableOpacity>
          );
        })}
      </View>
      )}
    </View>
    );
  };

  const unmarkedCount = records.filter(canFill).length;
  const kinds = markedKinds(records);
  const leftOut = records.filter((r) => !r.status).length;

  return (
    <Modal
      visible={visible}
      animationType="slide"
      presentationStyle="pageSheet"
      onRequestClose={onClose}
    >
      <SafeAreaView style={styles.attendanceModalContainer}>
        {/* Modal Header */}
        <View style={styles.attendanceModalHeader}>
          <TouchableOpacity
            onPress={onClose}
            style={styles.attendanceCloseBtn}
            accessibilityRole="button"
            accessibilityLabel="Đóng"
          >
            <Ionicons name="close" size={24} color={colors.muted} />
          </TouchableOpacity>
          <Text style={styles.attendanceModalTitle}>Điểm danh</Text>
          <View style={{ width: 44 }} />
        </View>

        {/* Class Info */}
        {item && (
          <View style={styles.attendanceClassInfo}>
            <Text style={styles.attendanceClassName}>{item.className}</Text>
            <Text style={styles.attendanceDateTime}>
              {fullDaysOfWeek[date.getDay()]},{" "}
              {date.toLocaleDateString("vi-VN", { day: "2-digit", month: "2-digit", year: "numeric" })} • {item.startTime} -{" "}
              {item.endTime}
            </Text>
          </View>
        )}

        {closed && <LockNote marking={marking} now={now} refused={refused} unsaved={unsaved} kept={kept} />}
        {!closed && !(autoAbsentAt && leftOut) && !!markingText(marking, now) && <ClosingNote text={markingText(marking, now)} />}

        {records.length > 0 && (
          <View style={styles.attendanceBulkRow}>
            <View style={styles.attendanceCount} accessibilityLiveRegion="polite">
              <Text style={styles.attendanceCountText}>{markedText(records)}</Text>
              {!!kinds && <Text style={styles.attendanceKinds}>{kinds}</Text>}
            </View>
            {!closed && (
            <TouchableOpacity
              style={[
                styles.attendanceBulkBtn,
                unmarkedCount === 0 && styles.attendanceBulkBtnDisabled,
              ]}
              onPress={onMarkRemainingPresent}
              disabled={saving || unmarkedCount === 0}
              accessibilityRole="button"
              accessibilityLabel="Tất cả có mặt"
              accessibilityHint="Đánh dấu có mặt cho các học sinh chưa được đánh dấu. Không đổi các em đã chọn vắng hoặc đi muộn, và bỏ qua em có đơn chưa duyệt."
            >
              <Ionicons name="checkmark-done" size={16} color={colors.green} />
              <Text style={styles.attendanceBulkBtnText}>Tất cả có mặt</Text>
            </TouchableOpacity>
            )}
          </View>
        )}

        {!closed && !!autoAbsentAt && leftOut > 0 && (
          <View style={styles.autoNote}>
            <Ionicons name="time-outline" size={18} color={colors.amber} />
            <Text style={styles.autoNoteText}>
              <Text style={styles.autoNoteTitle}>Còn {leftOut} em chưa điểm danh. </Text>
              Sau {autoAbsentAt} hệ thống tự ghi vắng các em này. Trước giờ đó chưa em nào bị tính là vắng.
            </Text>
          </View>
        )}

        {leavesFailed && (
          <Text style={styles.leavesFailed} accessibilityRole="alert">
            Chưa tải được đơn xin nghỉ. Em có đơn có thể chưa hiện ở đây.
          </Text>
        )}

        <FlatList
          style={styles.attendanceList}
          data={records}
          keyExtractor={(r) => r.studentId}
          renderItem={renderRow}
          ListEmptyComponent={
            <View style={styles.emptyContainer}>
              <Text style={styles.emptyTitle}>Lớp học chưa có học sinh</Text>
            </View>
          }
          ListFooterComponent={
            closed ? (note ? (
            <View style={styles.attendanceNoteSection}>
              <Text style={styles.attendanceNoteLabel}>{kept ? "Ghi chú chờ gửi" : "Ghi chú chưa lưu"}</Text>
              <Text style={styles.attendanceNoteKept} selectable>{note}</Text>
            </View>
            ) : null) : (
            <View style={styles.attendanceNoteSection}>
              <Text style={styles.attendanceNoteLabel}>Ghi chú buổi học</Text>
              <TextInput
                style={styles.attendanceNoteInput}
                placeholder="Nội dung dạy, bài tập giao..."
                placeholderTextColor={colors.muted}
                multiline
                numberOfLines={3}
                value={note}
                onChangeText={onChangeNote}
                maxLength={ATTENDANCE_NOTE_MAX}
              />
            </View>
            )
          }
        />

        {/* Save Button */}
        <View style={styles.attendanceSaveContainer}>
          <TouchableOpacity
            style={[
              styles.attendanceSaveBtn,
              saving && styles.attendanceSaveBtnDisabled,
            ]}
            onPress={closed && !canKeep ? onClose : onSave}
            accessibilityRole="button"
            disabled={saving}
          >
            <View style={styles.attendanceSaveBtnBody}>
              {closed && !canKeep ? (
                <Text style={styles.attendanceSaveBtnText}>Đóng</Text>
              ) : saving ? (
                <Text style={styles.attendanceSaveBtnText}>Đang lưu...</Text>
              ) : (
                <>
                  <Ionicons name="checkmark-circle" size={20} color={colors.white} />
                  <Text style={styles.attendanceSaveBtnText}>
                    {canKeep ? "Lưu trên máy" : "Lưu điểm danh"}
                  </Text>
                </>
              )}
            </View>
          </TouchableOpacity>
        </View>
      </SafeAreaView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  // copies of the screen's shared empty-state styles
  emptyContainer: {
    alignItems: "center",
    justifyContent: "center",
    paddingVertical: 48,
  },
  emptyTitle: {
    fontSize: 18,
    fontWeight: "600",
    color: colors.ink,
    marginBottom: 6,
  },
  // Attendance Modal Styles (moved from schedule.tsx)
  attendanceModalContainer: {
    flex: 1,
    backgroundColor: colors.page,
  },
  attendanceModalHeader: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    paddingHorizontal: 16,
    paddingVertical: 12,
    backgroundColor: colors.white,
    borderBottomWidth: 1,
    borderBottomColor: colors.line,
  },
  attendanceCloseBtn: {
    width: 44,
    height: 44,
    justifyContent: "center",
    alignItems: "center",
  },
  attendanceModalTitle: {
    fontSize: 17,
    fontWeight: "600",
    color: colors.ink,
  },
  attendanceClassInfo: {
    backgroundColor: colors.white,
    padding: 16,
    borderBottomWidth: 1,
    borderBottomColor: colors.line,
  },
  attendanceClassName: {
    fontSize: 18,
    fontWeight: "700",
    color: colors.ink,
    marginBottom: 4,
  },
  attendanceDateTime: {
    fontSize: 14,
    color: colors.muted,
  },
  attendanceCount: {
    flex: 1,
    gap: 2,
  },
  attendanceCountText: {
    fontSize: 16,
    fontWeight: "700",
    color: colors.ink,
  },
  attendanceKinds: {
    fontSize: 13,
    color: colors.muted,
  },
  attendanceList: {
    flex: 1,
    paddingHorizontal: 16,
    paddingTop: 8,
  },
  attendanceBulkRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: 16,
    paddingVertical: 12,
    backgroundColor: colors.white,
    gap: 12,
  },
  attendanceBulkBtn: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    paddingHorizontal: 12,
    paddingVertical: 8,
    minHeight: 44,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: colors.green,
    backgroundColor: colors.greenSoft,
  },
  attendanceBulkBtnDisabled: {
    opacity: 0.5,
  },
  attendanceBulkBtnText: {
    fontSize: 14,
    fontWeight: "600",
    color: colors.green,
  },
  attendanceRow: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    backgroundColor: colors.white,
    borderRadius: 12,
    padding: 12,
    marginBottom: 8,
    shadowColor: "#000",
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.05,
    shadowRadius: 4,
    elevation: 1,
  },
  attendanceStudentInfo: {
    flexDirection: "row",
    alignItems: "center",
    flex: 1,
  },
  attendanceAvatar: {
    backgroundColor: colors.brandSoft,
    width: 40,
    height: 40,
    borderRadius: 20,
    justifyContent: "center",
    alignItems: "center",
    marginRight: 10,
  },
  attendanceAvatarText: {
    fontSize: 16,
    fontWeight: "700",
    color: colors.brandDark,
  },
  attendanceStudentDetails: {
    flex: 1,
  },
  attendanceStudentName: {
    fontSize: 15,
    fontWeight: "600",
    color: colors.ink,
  },
  attendanceStudentEmail: {
    fontSize: 12,
    color: colors.muted,
  },
  autoAbsentPill: {
    alignSelf: "flex-start",
    marginTop: 2,
    paddingHorizontal: 6,
    paddingVertical: 1,
    borderRadius: 6,
    backgroundColor: colors.amberSoft,
  },
  autoAbsentText: {
    fontSize: 11,
    fontWeight: "600",
    color: colors.amber,
  },
  excusedPill: {
    backgroundColor: colors.violetSoft,
  },
  excusedText: {
    color: colors.violet,
  },
  leaveLink: {
    alignSelf: "flex-start",
    minHeight: 44,
    justifyContent: "center",
    paddingRight: 12,
  },
  leaveLinkText: {
    fontSize: 14,
    fontWeight: "700",
    color: colors.brandDark,
  },
  autoNote: {
    flexDirection: "row",
    gap: 10,
    paddingHorizontal: 16,
    paddingVertical: 10,
    backgroundColor: colors.amberSoft,
  },
  autoNoteText: {
    flex: 1,
    fontSize: 13,
    lineHeight: 18,
    color: colors.amber,
  },
  autoNoteTitle: {
    fontWeight: "700",
  },
  leavesFailed: {
    paddingHorizontal: 16,
    paddingVertical: 10,
    fontSize: 13,
    lineHeight: 18,
    color: colors.amber,
    backgroundColor: colors.amberSoft,
  },
  attendanceButtons: {
    flexDirection: "row",
    gap: 6,
  },
  attendanceStatusBtn: {
    width: 44,
    height: 44,
    borderRadius: 14,
    borderWidth: 2,
    justifyContent: "center",
    alignItems: "center",
    backgroundColor: colors.white,
  },
  attendanceNoteSection: {
    marginTop: 16,
    marginBottom: 20,
  },
  attendanceNoteLabel: {
    fontSize: 14,
    fontWeight: "600",
    color: colors.ink,
    marginBottom: 8,
  },
  attendanceNoteKept: {
    fontSize: 14,
    lineHeight: 20,
    color: colors.ink,
  },
  attendanceNoteInput: {
    backgroundColor: colors.white,
    borderRadius: 12,
    padding: 12,
    fontSize: 14,
    color: colors.ink,
    minHeight: 80,
    borderWidth: 1,
    borderColor: colors.line,
    textAlignVertical: "top",
  },
  attendanceSaveContainer: {
    padding: 16,
    backgroundColor: colors.white,
    borderTopWidth: 1,
    borderTopColor: colors.line,
  },
  attendanceSaveBtn: {
    borderRadius: 12,
    overflow: "hidden",
  },
  attendanceSaveBtnDisabled: {
    opacity: 0.7,
  },
  attendanceSaveBtnBody: {
    backgroundColor: colors.brand,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    paddingVertical: 14,
    gap: 8,
  },
  attendanceSaveBtnText: {
    fontSize: 16,
    fontWeight: "600",
    color: colors.white,
  },
});
