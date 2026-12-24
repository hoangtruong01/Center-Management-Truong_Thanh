import {
  View,
  Text,
  ScrollView,
  TouchableOpacity,
  Modal,
} from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { styles } from "@/components/schedule/styles";
import SessionStatusBadge from "@/components/schedule/SessionStatusBadge";
import { fullDaysOfWeek, type TimetableItem } from "@/lib/schedule/constants";

/**
 * Admin detail sheet of the schedule screen: an irregular session (make-up /
 * exam, with "Xóa buổi học bất thường") or a regular class with its weekly
 * schedule. Moved out of app/(tabs)/schedule.tsx unchanged.
 */

interface Props {
  visible: boolean;
  onClose: () => void;
  /** tapped timetable entry */
  item: TimetableItem | null;
  /** class of a regular entry (shape of the classes store) */
  classDetail: any;
  isAdmin: boolean;
  deleting: boolean;
  onDeleteSession: () => void;
}

export default function ClassDetailModal({
  visible,
  onClose,
  item,
  classDetail,
  isAdmin,
  deleting,
  onDeleteSession,
}: Props) {
  return (
    <Modal
      visible={visible}
      transparent
      animationType="slide"
      onRequestClose={() => onClose()}
    >
      <View style={styles.modalOverlay}>
        <View style={styles.classDetailModal}>
          <View style={styles.modalHeader}>
            <Text style={styles.modalTitle}>
              {item?.isIrregular
                ? "Chi tiết buổi học"
                : "Chi tiết lớp học"}
            </Text>
            <TouchableOpacity
              onPress={() => onClose()}
              accessibilityRole="button"
              accessibilityLabel="Đóng"
            >
              <Ionicons name="close" size={24} color="#6B7280" />
            </TouchableOpacity>
          </View>
          {item?.isIrregular ? (
            <ScrollView style={styles.classDetailContent}>
              {/* Session type badge */}
              <View style={styles.classDetailSection}>
                <View
                  style={{
                    flexDirection: "row",
                    alignItems: "center",
                    gap: 8,
                    marginBottom: 6,
                  }}
                >
                  <View
                    style={{
                      paddingHorizontal: 10,
                      paddingVertical: 4,
                      borderRadius: 20,
                      backgroundColor:
                        item.sessionType === "exam"
                          ? "#FEE2E2"
                          : "#D1FAE5",
                    }}
                  >
                    <Text
                      style={{
                        fontSize: 12,
                        fontWeight: "600",
                        color:
                          item.sessionType === "exam"
                            ? "#EF4444"
                            : "#10B981",
                      }}
                    >
                      {item.sessionType === "exam"
                        ? "Kiểm tra"
                        : "Học bù"}
                    </Text>
                  </View>
                  <SessionStatusBadge
                status={item.sessionStatus}
                cancelledSlot={item.isCancelledSlot}
                reason={item.cancelReason}
              />
                </View>
                <Text style={styles.classDetailName}>
                  {item.sessionTitle ||
                    item.className}
                </Text>
                {item.className &&
                  item.sessionTitle && (
                    <Text style={styles.classDetailSubject}>
                      Lớp: {item.className}
                    </Text>
                  )}
                {item.subject && (
                  <Text
                    style={[styles.classDetailSubject, { marginTop: 2 }]}
                  >
                    {item.subject}
                  </Text>
                )}
              </View>

              <View style={styles.classDetailSection}>
                <Text style={styles.sectionTitle}>Thời gian</Text>
                <View style={styles.infoRow}>
                  <Ionicons name="time" size={16} color="#6B7280" />
                  <Text style={styles.infoText}>
                    {item.startTime} –{" "}
                    {item.endTime}
                  </Text>
                </View>
                {item.room && (
                  <View style={styles.infoRow}>
                    <Ionicons name="location" size={16} color="#6B7280" />
                    <Text style={styles.infoText}>
                      Phòng: {item.room}
                    </Text>
                  </View>
                )}
              </View>

              <View style={styles.classDetailSection}>
                <Text style={styles.sectionTitle}>
                  Giảng viên & Chi nhánh
                </Text>
                {item.teacherName ? (
                  <View style={styles.infoRow}>
                    <Ionicons name="person" size={16} color="#6B7280" />
                    <Text style={styles.infoText}>
                      GV: {item.teacherName}
                    </Text>
                  </View>
                ) : null}
                {item.branchName ? (
                  <View style={styles.infoRow}>
                    <Ionicons name="business" size={16} color="#6B7280" />
                    <Text style={styles.infoText}>
                      Chi nhánh: {item.branchName}
                    </Text>
                  </View>
                ) : null}
              </View>

              {isAdmin && item?.sessionId ? (
                <TouchableOpacity
                  style={[
                    styles.deleteSessionButton,
                    deleting && styles.deleteSessionButtonDisabled,
                  ]}
                  onPress={onDeleteSession}
                  disabled={deleting}
                  activeOpacity={0.8}
                >
                  <Ionicons
                    name="trash-outline"
                    size={18}
                    color="#FFFFFF"
                  />
                  <Text style={styles.deleteSessionButtonText}>
                    {deleting
                      ? "Đang xóa..."
                      : "Xóa buổi học bất thường"}
                  </Text>
                </TouchableOpacity>
              ) : null}
            </ScrollView>
          ) : classDetail ? (
            <ScrollView style={styles.classDetailContent}>
              <View style={styles.classDetailSection}>
                <Text style={styles.classDetailName}>
                  {classDetail.name}
                </Text>
                <Text style={styles.classDetailSubject}>
                  {classDetail.subject || "Chưa xác định"}
                </Text>
              </View>

              <View style={styles.classDetailSection}>
                <Text style={styles.sectionTitle}>Thông tin giảng dạy</Text>
                <View style={styles.infoRow}>
                  <Ionicons name="person" size={16} color="#6B7280" />
                  <Text style={styles.infoText}>
                    GV: {classDetail.teacherName}
                  </Text>
                </View>
                {classDetail.branchName && (
                  <View style={styles.infoRow}>
                    <Ionicons name="business" size={16} color="#6B7280" />
                    <Text style={styles.infoText}>
                      Chi nhánh: {classDetail.branchName}
                    </Text>
                  </View>
                )}
                <View style={styles.infoRow}>
                  <Ionicons name="people" size={16} color="#6B7280" />
                  <Text style={styles.infoText}>
                    Sĩ số: {classDetail.studentIds?.length || 0} học
                    sinh
                  </Text>
                </View>
              </View>

              <View style={styles.classDetailSection}>
                <Text style={styles.sectionTitle}>Lịch học cố định</Text>
                {classDetail.schedule &&
                classDetail.schedule.length > 0 ? (
                  classDetail.schedule.map(
                    (sch: any, idx: number) => (
                      <View key={idx} style={styles.scheduleItem}>
                        <View style={styles.scheduleDay}>
                          <Text style={styles.scheduleDayText}>
                            {fullDaysOfWeek[sch.dayOfWeek]}
                          </Text>
                        </View>
                        <Text style={styles.scheduleTime}>
                          {sch.startTime} - {sch.endTime}
                        </Text>
                        {sch.room && (
                          <Text style={styles.scheduleRoom}>
                            Phòng: {sch.room}
                          </Text>
                        )}
                      </View>
                    ),
                  )
                ) : (
                  <Text style={styles.noScheduleText}>
                    Chưa có lịch học
                  </Text>
                )}
              </View>
            </ScrollView>
          ) : null}
        </View>
      </View>
    </Modal>
  );
}
