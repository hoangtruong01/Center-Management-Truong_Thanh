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
import { LinearGradient } from "expo-linear-gradient";
import { Ionicons } from "@expo/vector-icons";
import { fullDaysOfWeek } from "@/lib/schedule/constants";
import { ATTENDANCE_NOTE_MAX } from "@/lib/offline/attendance-queue";
import { autoAbsentLabel } from "@/lib/attendance/auto";
import { colors } from "@/lib/theme/colors";

/**
 * Teacher attendance sheet of the schedule screen. Moved out of
 * app/(tabs)/schedule.tsx without changing what it shows or does; the
 * screen keeps the state and the save logic and passes them in.
 * The student list is a FlatList (large classes no longer render every row
 * at once); the lesson note is its footer, as before at the end of the list.
 */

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
}

interface Props {
  visible: boolean;
  onClose: () => void;
  /** class / session being marked (header) */
  item: { className: string; startTime: string; endTime: string } | null;
  date: Date;
  records: AttendanceRecordRow[];
  note: string;
  onChangeNote: (text: string) => void;
  onSetStatus: (studentId: string, status: AttendanceStatus | null) => void;
  onMarkRemainingPresent: () => void;
  onSave: () => void;
  saving: boolean;
}

export default function AttendanceModal({
  visible,
  onClose,
  item,
  date,
  records,
  note,
  onChangeNote,
  onSetStatus,
  onMarkRemainingPresent,
  onSave,
  saving,
}: Props) {
  const renderRow = ({ item: record }: { item: AttendanceRecordRow }) => {
    const autoLabel = autoAbsentLabel(record);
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
          ) : (
            <Text style={styles.attendanceStudentEmail}>{record.code || record.email}</Text>
          )}
        </View>
      </View>
      <View style={styles.attendanceButtons}>
        <TouchableOpacity
          style={[
            styles.attendanceStatusBtn,
            record.status === "present" && styles.attendanceStatusBtnActive,
          ]}
          onPress={() => onSetStatus(record.studentId, "present")}
          accessibilityRole="button"
          accessibilityLabel={`Có mặt: ${record.name}`}
          accessibilityState={{
            selected: record.status === "present",
          }}
        >
          <Ionicons
            name="checkmark"
            size={16}
            color={record.status === "present" ? colors.white : colors.green}
          />
        </TouchableOpacity>
        <TouchableOpacity
          style={[
            styles.attendanceStatusBtn,
            styles.attendanceStatusBtnAbsent,
            record.status === "absent" &&
              styles.attendanceStatusBtnAbsentActive,
          ]}
          onPress={() => onSetStatus(record.studentId, "absent")}
          accessibilityRole="button"
          accessibilityLabel={`Vắng: ${record.name}`}
          accessibilityState={{
            selected: record.status === "absent",
          }}
        >
          <Ionicons
            name="close"
            size={16}
            color={record.status === "absent" ? colors.white : colors.red}
          />
        </TouchableOpacity>
        <TouchableOpacity
          style={[
            styles.attendanceStatusBtn,
            styles.attendanceStatusBtnLate,
            record.status === "late" && styles.attendanceStatusBtnLateActive,
          ]}
          onPress={() => onSetStatus(record.studentId, "late")}
          accessibilityRole="button"
          accessibilityLabel={`Đi muộn: ${record.name}`}
          accessibilityState={{
            selected: record.status === "late",
          }}
        >
          <Ionicons
            name="time"
            size={16}
            color={record.status === "late" ? colors.white : colors.amber}
          />
        </TouchableOpacity>
      </View>
    </View>
    );
  };

  const unmarkedCount = records.filter((r) => !r.status).length;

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
          <View style={{ width: 40 }} />
        </View>

        {/* Class Info */}
        {item && (
          <View style={styles.attendanceClassInfo}>
            <Text style={styles.attendanceClassName}>{item.className}</Text>
            <Text style={styles.attendanceDateTime}>
              {fullDaysOfWeek[date.getDay()]},{" "}
              {date.toLocaleDateString("vi-VN")} • {item.startTime} -{" "}
              {item.endTime}
            </Text>
          </View>
        )}

        {/* Stats */}
        <View style={styles.attendanceStats}>
          <View style={styles.attendanceStat}>
            <Text style={styles.attendanceStatValue}>{records.length}</Text>
            <Text style={styles.attendanceStatLabel}>Tổng số</Text>
          </View>
          <View style={[styles.attendanceStat, { backgroundColor: colors.greenSoft }]}>
            <Text style={[styles.attendanceStatValue, { color: colors.green }]}>
              {
                records.filter(
                  (r) => r.status === "present" || r.status === "late",
                ).length
              }
            </Text>
            <Text style={styles.attendanceStatLabel}>Có mặt</Text>
          </View>
          <View style={[styles.attendanceStat, { backgroundColor: colors.redSoft }]}>
            <Text style={[styles.attendanceStatValue, { color: colors.red }]}>
              {records.filter((r) => r.status === "absent").length}
            </Text>
            <Text style={styles.attendanceStatLabel}>Vắng</Text>
          </View>
        </View>

        {records.length > 0 && (
          <View style={styles.attendanceBulkRow}>
            <Text style={styles.attendanceBulkText}>
              {unmarkedCount > 0
                ? `Chưa đánh dấu: ${unmarkedCount} học sinh`
                : "Đã đánh dấu đủ học sinh"}
            </Text>
            <TouchableOpacity
              style={[
                styles.attendanceBulkBtn,
                unmarkedCount === 0 && styles.attendanceBulkBtnDisabled,
              ]}
              onPress={onMarkRemainingPresent}
              disabled={saving || unmarkedCount === 0}
              accessibilityRole="button"
              accessibilityLabel="Có mặt tất cả"
              accessibilityHint="Đánh dấu có mặt cho các học sinh chưa được đánh dấu. Không đổi các em đã chọn vắng hoặc đi muộn."
            >
              <Ionicons name="checkmark-done" size={16} color={colors.green} />
              <Text style={styles.attendanceBulkBtnText}>Có mặt tất cả</Text>
            </TouchableOpacity>
          </View>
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
          }
        />

        {/* Save Button */}
        <View style={styles.attendanceSaveContainer}>
          <TouchableOpacity
            style={[
              styles.attendanceSaveBtn,
              saving && styles.attendanceSaveBtnDisabled,
            ]}
            onPress={onSave}
            disabled={saving}
          >
            <LinearGradient
              colors={
                saving
                  ? [colors.muted, colors.muted]
                  : [colors.brand, colors.brandDark]
              }
              style={styles.attendanceSaveBtnGradient}
            >
              {saving ? (
                <Text style={styles.attendanceSaveBtnText}>Đang lưu...</Text>
              ) : (
                <>
                  <Ionicons name="checkmark-circle" size={20} color={colors.white} />
                  <Text style={styles.attendanceSaveBtnText}>
                    Lưu điểm danh
                  </Text>
                </>
              )}
            </LinearGradient>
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
    width: 40,
    height: 40,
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
  attendanceStats: {
    flexDirection: "row",
    padding: 16,
    gap: 12,
    backgroundColor: colors.white,
  },
  attendanceStat: {
    flex: 1,
    backgroundColor: colors.page,
    borderRadius: 12,
    padding: 12,
    alignItems: "center",
  },
  attendanceStatValue: {
    fontSize: 24,
    fontWeight: "700",
    color: colors.ink,
  },
  attendanceStatLabel: {
    fontSize: 12,
    color: colors.muted,
    marginTop: 2,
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
    paddingBottom: 8,
    backgroundColor: colors.white,
    gap: 12,
  },
  attendanceBulkText: {
    flex: 1,
    fontSize: 13,
    color: colors.muted,
  },
  attendanceBulkBtn: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    paddingHorizontal: 12,
    paddingVertical: 8,
    minHeight: 40,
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
  attendanceButtons: {
    flexDirection: "row",
    gap: 6,
  },
  attendanceStatusBtn: {
    width: 36,
    height: 36,
    borderRadius: 18,
    borderWidth: 2,
    borderColor: colors.green,
    justifyContent: "center",
    alignItems: "center",
    backgroundColor: colors.white,
  },
  attendanceStatusBtnActive: {
    backgroundColor: colors.green,
    borderColor: colors.green,
  },
  attendanceStatusBtnAbsent: {
    borderColor: colors.red,
  },
  attendanceStatusBtnAbsentActive: {
    backgroundColor: colors.red,
    borderColor: colors.red,
  },
  attendanceStatusBtnLate: {
    borderColor: colors.amber,
  },
  attendanceStatusBtnLateActive: {
    backgroundColor: colors.amber,
    borderColor: colors.amber,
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
  attendanceSaveBtnGradient: {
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
