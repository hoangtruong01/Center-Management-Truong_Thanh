import {
  View,
  Text,
  ScrollView,
  TouchableOpacity,
  Modal,
  TextInput,
} from "react-native";
import { useState } from "react";
import { Ionicons } from "@expo/vector-icons";
import { styles } from "@/components/schedule/styles";
import SessionStatusBadge from "@/components/schedule/SessionStatusBadge";
import { fullDaysOfWeek, type TimetableItem } from "@/lib/schedule/constants";
import {
  SKIP_NOTICE,
  SKIP_REASON_MAX,
  skipReasonError,
} from "@/lib/schedule/skip-occurrence";

/**
 * Admin detail sheet of the schedule screen: an irregular session (make-up /
 * exam, with "Xóa buổi học bất thường") or a regular class with its weekly
 * schedule. For a regular slot of the selected day the admin can
 * "Nghỉ buổi này" (inline reason form) or "Khôi phục buổi"; the screen decides
 * when (canSkipSlot / canRestoreSlot) and does the request.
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
  /** show "Nghỉ buổi này" (admin, fixed slot, not started) */
  canSkip?: boolean;
  /** show "Khôi phục buổi" (admin, cancelled fixed slot, not started) */
  canRestore?: boolean;
  slotBusy?: boolean;
  /** resolves true when the slot was cancelled */
  onSkip?: (reason: string) => Promise<boolean>;
  onRestore?: () => void;
}

function SlotActions({
  item,
  canSkip,
  canRestore,
  busy,
  onSkip,
  onRestore,
}: {
  item: TimetableItem;
  canSkip: boolean;
  canRestore: boolean;
  busy: boolean;
  onSkip?: (reason: string) => Promise<boolean>;
  onRestore?: () => void;
}) {
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState("");
  const [touched, setTouched] = useState(false);
  const error = skipReasonError(reason);

  if (!canSkip && !canRestore && !item.isCancelledSlot) return null;

  const submit = async () => {
    setTouched(true);
    if (error || !onSkip) return;
    const ok = await onSkip(reason);
    if (ok) {
      setOpen(false);
      setReason("");
      setTouched(false);
    }
  };

  return (
    <View style={styles.classDetailSection}>
      <Text style={styles.sectionTitle}>
        Buổi {item.startTime} – {item.endTime}
      </Text>
      {item.isCancelledSlot ? (
        <View style={{ flexDirection: "row", marginBottom: 8 }}>
          <SessionStatusBadge
            status={item.sessionStatus}
            cancelledSlot
            reason={item.cancelReason}
          />
        </View>
      ) : null}

      {canRestore ? (
        <TouchableOpacity
          style={[
            styles.deleteSessionButton,
            { backgroundColor: "#0061FF" },
            busy && styles.deleteSessionButtonDisabled,
          ]}
          onPress={onRestore}
          disabled={busy}
          activeOpacity={0.8}
          accessibilityRole="button"
        >
          <Ionicons name="refresh" size={18} color="#FFFFFF" />
          <Text style={styles.deleteSessionButtonText}>
            {busy ? "Đang khôi phục..." : "Khôi phục buổi"}
          </Text>
        </TouchableOpacity>
      ) : null}

      {canSkip && !open ? (
        <TouchableOpacity
          style={styles.deleteSessionButton}
          onPress={() => setOpen(true)}
          activeOpacity={0.8}
          accessibilityRole="button"
        >
          <Ionicons name="close-circle-outline" size={18} color="#FFFFFF" />
          <Text style={styles.deleteSessionButtonText}>Nghỉ buổi này</Text>
        </TouchableOpacity>
      ) : null}

      {canSkip && open ? (
        <View style={{ marginTop: 8, gap: 8 }}>
          <Text style={styles.infoText}>Lý do nghỉ</Text>
          <TextInput
            value={reason}
            onChangeText={setReason}
            onBlur={() => setTouched(true)}
            placeholder="VD: Giáo viên ốm, nghỉ lễ..."
            maxLength={SKIP_REASON_MAX}
            multiline
            editable={!busy}
            accessibilityLabel="Lý do nghỉ"
            style={{
              borderWidth: 1,
              borderColor: touched && error ? "#EF4444" : "#D1D5DB",
              borderRadius: 10,
              padding: 10,
              minHeight: 70,
              textAlignVertical: "top",
              color: "#111827",
            }}
          />
          <View style={{ flexDirection: "row", justifyContent: "space-between" }}>
            <Text style={{ fontSize: 12, color: "#EF4444" }}>
              {touched && error ? error : ""}
            </Text>
            <Text style={{ fontSize: 12, color: "#6B7280" }}>
              {reason.trim().length}/{SKIP_REASON_MAX}
            </Text>
          </View>
          <View style={styles.infoRow}>
            <Ionicons name="notifications-outline" size={16} color="#6B7280" />
            <Text style={styles.infoText}>{SKIP_NOTICE}</Text>
          </View>
          <View style={{ flexDirection: "row", gap: 8 }}>
            <TouchableOpacity
              style={[
                styles.deleteSessionButton,
                { flex: 1, backgroundColor: "#E5E7EB" },
              ]}
              onPress={() => {
                setOpen(false);
                setReason("");
                setTouched(false);
              }}
              disabled={busy}
              accessibilityRole="button"
            >
              <Text style={[styles.deleteSessionButtonText, { color: "#374151" }]}>
                Huỷ
              </Text>
            </TouchableOpacity>
            <TouchableOpacity
              style={[
                styles.deleteSessionButton,
                { flex: 1 },
                (busy || (touched && !!error)) && styles.deleteSessionButtonDisabled,
              ]}
              onPress={submit}
              disabled={busy}
              accessibilityRole="button"
            >
              <Text style={styles.deleteSessionButtonText}>
                {busy ? "Đang gửi..." : "Cho nghỉ"}
              </Text>
            </TouchableOpacity>
          </View>
        </View>
      ) : null}
    </View>
  );
}

export default function ClassDetailModal({
  visible,
  onClose,
  item,
  classDetail,
  isAdmin,
  deleting,
  onDeleteSession,
  canSkip = false,
  canRestore = false,
  slotBusy = false,
  onSkip,
  onRestore,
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

              {item ? (
                <SlotActions
                  key={`${item.classId}|${item.startTime}|${item.cancelledSessionId ?? ""}`}
                  item={item}
                  canSkip={canSkip}
                  canRestore={canRestore}
                  busy={slotBusy}
                  onSkip={onSkip}
                  onRestore={onRestore}
                />
              ) : null}
            </ScrollView>
          ) : null}
        </View>
      </View>
    </Modal>
  );
}
