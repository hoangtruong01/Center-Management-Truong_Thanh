import type { Dispatch, SetStateAction } from "react";
import {
  View,
  Text,
  ScrollView,
  TouchableOpacity,
  Modal,
  TextInput,
  Platform,
} from "react-native";
import { LinearGradient } from "expo-linear-gradient";
import { Ionicons } from "@expo/vector-icons";
import DateTimePicker, {
  DateTimePickerEvent,
} from "@react-native-community/datetimepicker";
import { getSubjectLabel } from "@/lib/constants/subjects";
import { styles } from "@/components/schedule/styles";
import type { Class } from "@/lib/stores/classes-store";
import type { Branch } from "@/lib/stores/branches-store";
import type { UsersStoreUser } from "@/lib/stores/users-store";
import { colors } from "@/lib/theme/colors";

/**
 * Admin "Tạo buổi học" sheet of the schedule screen (make-up / exam session:
 * branch, class, teacher pickers, date and time pickers). Moved out of
 * app/(tabs)/schedule.tsx unchanged: props keep the screen's variable names,
 * the form state and handleCreateSession stay in the screen.
 */

export interface SessionForm {
  branchId: string;
  classId: string;
  teacherId: string;
  subject: string;
  title: string;
  room: string;
  date: Date;
  startTime: string;
  endTime: string;
  type: "makeup" | "exam";
  note: string;
}

type SessionPicker = "branch" | "class" | "teacher" | null;
type Setter<T> = Dispatch<SetStateAction<T>>;

interface Props {
  classes: Class[];
  branches: Branch[];
  users: UsersStoreUser[];
  showCreateSessionModal: boolean;
  setShowCreateSessionModal: Setter<boolean>;
  sessionForm: SessionForm;
  setSessionForm: Setter<SessionForm>;
  showSessionDatePicker: boolean;
  setShowSessionDatePicker: Setter<boolean>;
  showSessionStartTimePicker: boolean;
  setShowSessionStartTimePicker: Setter<boolean>;
  showSessionEndTimePicker: boolean;
  setShowSessionEndTimePicker: Setter<boolean>;
  activeSessionPicker: SessionPicker;
  setActiveSessionPicker: Setter<SessionPicker>;
  isCreatingSession: boolean;
  sessionFormClasses: Class[];
  sessionTeachers: UsersStoreUser[];
  handleCreateSession: () => void;
}

export default function CreateSessionModal({
  classes,
  branches,
  users,
  showCreateSessionModal,
  setShowCreateSessionModal,
  sessionForm,
  setSessionForm,
  showSessionDatePicker,
  setShowSessionDatePicker,
  showSessionStartTimePicker,
  setShowSessionStartTimePicker,
  showSessionEndTimePicker,
  setShowSessionEndTimePicker,
  activeSessionPicker,
  setActiveSessionPicker,
  isCreatingSession,
  sessionFormClasses,
  sessionTeachers,
  handleCreateSession,
}: Props) {
  return (
    <Modal
      visible={showCreateSessionModal}
      transparent
      animationType="slide"
      onRequestClose={() => {
        setShowCreateSessionModal(false);
        setActiveSessionPicker(null);
      }}
    >
      <View style={styles.modalOverlay}>
        <View
          style={[styles.classDetailModal, { maxHeight: "90%", flex: 1 }]}
        >
          <View style={styles.modalHeader}>
            <View
              style={{
                flexDirection: "row",
                alignItems: "center",
                gap: 10,
              }}
            >
              <View
                style={{
                  width: 36,
                  height: 36,
                  borderRadius: 10,
                  backgroundColor: colors.brandSoft,
                  justifyContent: "center",
                  alignItems: "center",
                }}
              >
                <Ionicons name="calendar" size={20} color={colors.brand} />
              </View>
              <View>
                <Text style={styles.modalTitle}>
                  Thêm buổi học bất thường
                </Text>
                <Text style={{ fontSize: 12, color: colors.muted }}>
                  Tạo buổi học bù hoặc kiểm tra
                </Text>
              </View>
            </View>
            <TouchableOpacity
              onPress={() => {
                setShowCreateSessionModal(false);
                setActiveSessionPicker(null);
              }}
              accessibilityRole="button"
              accessibilityLabel="Đóng"
            >
              <Ionicons name="close" size={24} color={colors.muted} />
            </TouchableOpacity>
          </View>

          <ScrollView
            style={{ flex: 1 }}
            contentContainerStyle={{ padding: 16, paddingBottom: 8 }}
            showsVerticalScrollIndicator={false}
          >
            {/* Session Type Toggle */}
            <View style={{ marginBottom: 16 }}>
              <Text style={styles.formLabel}>Loại buổi học</Text>
              <View style={{ flexDirection: "row", gap: 8 }}>
                <TouchableOpacity
                  style={[
                    styles.typeChip,
                    sessionForm.type === "makeup" && styles.typeChipActive,
                  ]}
                  onPress={() =>
                    setSessionForm((prev) => ({ ...prev, type: "makeup" }))
                  }
                >
                  <Text
                    style={[
                      styles.typeChipText,
                      sessionForm.type === "makeup" &&
                        styles.typeChipTextActive,
                    ]}
                  >
                    Học bù
                  </Text>
                </TouchableOpacity>
                <TouchableOpacity
                  style={[
                    styles.typeChip,
                    sessionForm.type === "exam" && styles.typeChipActive,
                  ]}
                  onPress={() =>
                    setSessionForm((prev) => ({ ...prev, type: "exam" }))
                  }
                >
                  <Text
                    style={[
                      styles.typeChipText,
                      sessionForm.type === "exam" &&
                        styles.typeChipTextActive,
                    ]}
                  >
                    Kiểm tra
                  </Text>
                </TouchableOpacity>
              </View>
            </View>

            {/* Title */}
            <View style={{ marginBottom: 16 }}>
              <Text style={styles.formLabel}>Tiêu đề *</Text>
              <TextInput
                style={styles.formInput}
                placeholder="VD: Buổi ôn tập, Kiểm tra giữa kỳ..."
                placeholderTextColor={colors.muted}
                value={sessionForm.title}
                onChangeText={(text) =>
                  setSessionForm((prev) => ({ ...prev, title: text }))
                }
              />
            </View>

            {/* Branch Picker */}
            <View style={{ marginBottom: 16 }}>
              <Text style={styles.formLabel}>Cơ sở</Text>
              <TouchableOpacity
                style={[
                  styles.formPicker,
                  activeSessionPicker === "branch" && {
                    borderColor: colors.brand,
                  },
                ]}
                onPress={() =>
                  setActiveSessionPicker(
                    activeSessionPicker === "branch" ? null : "branch",
                  )
                }
              >
                <Ionicons
                  name="business-outline"
                  size={18}
                  color={colors.muted}
                />
                <Text
                  style={[
                    styles.formPickerText,
                    !sessionForm.branchId && { color: colors.muted },
                  ]}
                  numberOfLines={1}
                >
                  {sessionForm.branchId
                    ? branches.find((b) => b._id === sessionForm.branchId)
                        ?.name
                    : "Chọn cơ sở"}
                </Text>
                <Ionicons
                  name={
                    activeSessionPicker === "branch"
                      ? "chevron-up"
                      : "chevron-down"
                  }
                  size={16}
                  color={colors.muted}
                />
              </TouchableOpacity>
              {activeSessionPicker === "branch" && (
                <ScrollView
                  style={styles.inlineDropdown}
                  nestedScrollEnabled
                  showsVerticalScrollIndicator={false}
                >
                  <TouchableOpacity
                    style={[
                      styles.inlineDropdownItem,
                      !sessionForm.branchId &&
                        styles.inlineDropdownItemActive,
                    ]}
                    onPress={() => {
                      setSessionForm((prev) => ({
                        ...prev,
                        branchId: "",
                        classId: "",
                      }));
                      setActiveSessionPicker(null);
                    }}
                  >
                    <Text
                      style={[
                        styles.inlineDropdownText,
                        !sessionForm.branchId &&
                          styles.inlineDropdownTextActive,
                      ]}
                    >
                      Tất cả
                    </Text>
                    {!sessionForm.branchId && (
                      <Ionicons
                        name="checkmark"
                        size={16}
                        color={colors.brand}
                      />
                    )}
                  </TouchableOpacity>
                  {branches.map((branch) => (
                    <TouchableOpacity
                      key={branch._id}
                      style={[
                        styles.inlineDropdownItem,
                        sessionForm.branchId === branch._id &&
                          styles.inlineDropdownItemActive,
                      ]}
                      onPress={() => {
                        setSessionForm((prev) => ({
                          ...prev,
                          branchId: branch._id,
                          classId: "",
                        }));
                        setActiveSessionPicker(null);
                      }}
                    >
                      <Text
                        style={[
                          styles.inlineDropdownText,
                          sessionForm.branchId === branch._id &&
                            styles.inlineDropdownTextActive,
                        ]}
                      >
                        {branch.name}
                      </Text>
                      {sessionForm.branchId === branch._id && (
                        <Ionicons
                          name="checkmark"
                          size={16}
                          color={colors.brand}
                        />
                      )}
                    </TouchableOpacity>
                  ))}
                </ScrollView>
              )}
            </View>

            {/* Class Picker */}
            <View style={{ marginBottom: 16 }}>
              <Text style={styles.formLabel}>Lớp học</Text>
              <TouchableOpacity
                style={[
                  styles.formPicker,
                  activeSessionPicker === "class" && {
                    borderColor: colors.brand,
                  },
                ]}
                onPress={() =>
                  setActiveSessionPicker(
                    activeSessionPicker === "class" ? null : "class",
                  )
                }
              >
                <Ionicons name="school-outline" size={18} color={colors.muted} />
                <Text
                  style={[
                    styles.formPickerText,
                    !sessionForm.classId && { color: colors.muted },
                  ]}
                  numberOfLines={1}
                >
                  {sessionForm.classId
                    ? classes.find(
                        (c: any) => c._id === sessionForm.classId,
                      )?.name
                    : "Chọn lớp học"}
                </Text>
                <Ionicons
                  name={
                    activeSessionPicker === "class"
                      ? "chevron-up"
                      : "chevron-down"
                  }
                  size={16}
                  color={colors.muted}
                />
              </TouchableOpacity>
              {activeSessionPicker === "class" && (
                <ScrollView
                  style={styles.inlineDropdown}
                  nestedScrollEnabled
                  showsVerticalScrollIndicator={false}
                >
                  {sessionFormClasses.length === 0 ? (
                    <Text
                      style={{
                        padding: 12,
                        color: colors.muted,
                        textAlign: "center",
                        fontSize: 13,
                      }}
                    >
                      Không có lớp học phù hợp
                    </Text>
                  ) : (
                    sessionFormClasses.map((cls: any) => (
                      <TouchableOpacity
                        key={cls._id}
                        style={[
                          styles.inlineDropdownItem,
                          sessionForm.classId === cls._id &&
                            styles.inlineDropdownItemActive,
                        ]}
                        onPress={() => {
                          const teacherId =
                            typeof cls.teacherId === "object"
                              ? cls.teacherId?._id
                              : cls.teacherId;
                          setSessionForm((prev) => ({
                            ...prev,
                            classId: cls._id,
                            teacherId: teacherId || prev.teacherId,
                          }));
                          setActiveSessionPicker(null);
                        }}
                      >
                        <View style={{ flex: 1 }}>
                          <Text
                            style={[
                              styles.inlineDropdownText,
                              sessionForm.classId === cls._id &&
                                styles.inlineDropdownTextActive,
                            ]}
                          >
                            {cls.name}
                          </Text>
                          {cls.subject ? (
                            <Text
                              style={{ fontSize: 11, color: colors.muted }}
                            >
                              {getSubjectLabel(cls.subject)}
                            </Text>
                          ) : null}
                        </View>
                        {sessionForm.classId === cls._id && (
                          <Ionicons
                            name="checkmark"
                            size={16}
                            color={colors.brand}
                          />
                        )}
                      </TouchableOpacity>
                    ))
                  )}
                </ScrollView>
              )}
            </View>

            {/* Teacher Picker */}
            <View style={{ marginBottom: 16 }}>
              <Text style={styles.formLabel}>Giáo viên</Text>
              <TouchableOpacity
                style={[
                  styles.formPicker,
                  activeSessionPicker === "teacher" && {
                    borderColor: colors.brand,
                  },
                ]}
                onPress={() =>
                  setActiveSessionPicker(
                    activeSessionPicker === "teacher" ? null : "teacher",
                  )
                }
              >
                <Ionicons name="person-outline" size={18} color={colors.muted} />
                <Text
                  style={[
                    styles.formPickerText,
                    !sessionForm.teacherId && { color: colors.muted },
                  ]}
                  numberOfLines={1}
                >
                  {sessionForm.teacherId
                    ? (() => {
                        const t = users.find(
                          (u: any) => u._id === sessionForm.teacherId,
                        );
                        return t ? t.fullName || t.name : "Chọn giáo viên";
                      })()
                    : "Chọn giáo viên"}
                </Text>
                <Ionicons
                  name={
                    activeSessionPicker === "teacher"
                      ? "chevron-up"
                      : "chevron-down"
                  }
                  size={16}
                  color={colors.muted}
                />
              </TouchableOpacity>
              {activeSessionPicker === "teacher" && (
                <ScrollView
                  style={styles.inlineDropdown}
                  nestedScrollEnabled
                  showsVerticalScrollIndicator={false}
                >
                  {sessionTeachers.length === 0 ? (
                    <Text
                      style={{
                        padding: 12,
                        color: colors.muted,
                        textAlign: "center",
                        fontSize: 13,
                      }}
                    >
                      Không có giáo viên
                    </Text>
                  ) : (
                    sessionTeachers.map((teacher: any) => (
                      <TouchableOpacity
                        key={teacher._id}
                        style={[
                          styles.inlineDropdownItem,
                          sessionForm.teacherId === teacher._id &&
                            styles.inlineDropdownItemActive,
                        ]}
                        onPress={() => {
                          setSessionForm((prev) => ({
                            ...prev,
                            teacherId: teacher._id,
                          }));
                          setActiveSessionPicker(null);
                        }}
                      >
                        <View style={{ flex: 1 }}>
                          <Text
                            style={[
                              styles.inlineDropdownText,
                              sessionForm.teacherId === teacher._id &&
                                styles.inlineDropdownTextActive,
                            ]}
                          >
                            {teacher.fullName || teacher.name}
                          </Text>
                          <Text style={{ fontSize: 11, color: colors.muted }}>
                            {teacher.email}
                          </Text>
                        </View>
                        {sessionForm.teacherId === teacher._id && (
                          <Ionicons
                            name="checkmark"
                            size={16}
                            color={colors.brand}
                          />
                        )}
                      </TouchableOpacity>
                    ))
                  )}
                </ScrollView>
              )}
            </View>

            {/* Room */}
            <View style={{ marginBottom: 16 }}>
              <Text style={styles.formLabel}>Phòng học</Text>
              <TextInput
                style={styles.formInput}
                placeholder="VD: P201, Lab A..."
                placeholderTextColor={colors.muted}
                value={sessionForm.room}
                onChangeText={(text) =>
                  setSessionForm((prev) => ({ ...prev, room: text }))
                }
              />
            </View>

            {/* Date */}
            <View style={{ marginBottom: 16 }}>
              <Text style={styles.formLabel}>Ngày học *</Text>
              <TouchableOpacity
                style={styles.formPicker}
                onPress={() => setShowSessionDatePicker(true)}
              >
                <Ionicons
                  name="calendar-outline"
                  size={18}
                  color={colors.muted}
                />
                <Text style={styles.formPickerText}>
                  {sessionForm.date.toLocaleDateString("vi-VN", {
                    weekday: "long",
                    day: "numeric",
                    month: "long",
                    year: "numeric",
                  })}
                </Text>
              </TouchableOpacity>
              {showSessionDatePicker && (
                <DateTimePicker
                  value={sessionForm.date}
                  mode="date"
                  onChange={(event: DateTimePickerEvent, date?: Date) => {
                    setShowSessionDatePicker(Platform.OS === "ios");
                    if (date) setSessionForm((prev) => ({ ...prev, date }));
                  }}
                />
              )}
            </View>

            {/* Time Row */}
            <View
              style={{ flexDirection: "row", gap: 12, marginBottom: 16 }}
            >
              <View style={{ flex: 1 }}>
                <Text style={styles.formLabel}>Giờ bắt đầu *</Text>
                <TouchableOpacity
                  style={styles.formPicker}
                  onPress={() => setShowSessionStartTimePicker(true)}
                >
                  <Ionicons name="time-outline" size={18} color={colors.muted} />
                  <Text style={styles.formPickerText}>
                    {sessionForm.startTime}
                  </Text>
                </TouchableOpacity>
                {showSessionStartTimePicker && (
                  <DateTimePicker
                    value={(() => {
                      const d = new Date();
                      const [h, m] = sessionForm.startTime.split(":");
                      d.setHours(parseInt(h), parseInt(m));
                      return d;
                    })()}
                    mode="time"
                    is24Hour={true}
                    onChange={(event: DateTimePickerEvent, date?: Date) => {
                      setShowSessionStartTimePicker(Platform.OS === "ios");
                      if (date) {
                        const h = date
                          .getHours()
                          .toString()
                          .padStart(2, "0");
                        const m = date
                          .getMinutes()
                          .toString()
                          .padStart(2, "0");
                        setSessionForm((prev) => ({
                          ...prev,
                          startTime: `${h}:${m}`,
                        }));
                      }
                    }}
                  />
                )}
              </View>
              <View style={{ flex: 1 }}>
                <Text style={styles.formLabel}>Giờ kết thúc *</Text>
                <TouchableOpacity
                  style={styles.formPicker}
                  onPress={() => setShowSessionEndTimePicker(true)}
                >
                  <Ionicons name="time-outline" size={18} color={colors.muted} />
                  <Text style={styles.formPickerText}>
                    {sessionForm.endTime}
                  </Text>
                </TouchableOpacity>
                {showSessionEndTimePicker && (
                  <DateTimePicker
                    value={(() => {
                      const d = new Date();
                      const [h, m] = sessionForm.endTime.split(":");
                      d.setHours(parseInt(h), parseInt(m));
                      return d;
                    })()}
                    mode="time"
                    is24Hour={true}
                    onChange={(event: DateTimePickerEvent, date?: Date) => {
                      setShowSessionEndTimePicker(Platform.OS === "ios");
                      if (date) {
                        const h = date
                          .getHours()
                          .toString()
                          .padStart(2, "0");
                        const m = date
                          .getMinutes()
                          .toString()
                          .padStart(2, "0");
                        setSessionForm((prev) => ({
                          ...prev,
                          endTime: `${h}:${m}`,
                        }));
                      }
                    }}
                  />
                )}
              </View>
            </View>

            {/* Note */}
            <View style={{ marginBottom: 16 }}>
              <Text style={styles.formLabel}>Ghi chú</Text>
              <TextInput
                style={[
                  styles.formInput,
                  { height: 80, textAlignVertical: "top" },
                ]}
                placeholder="Ghi chú thêm..."
                placeholderTextColor={colors.muted}
                value={sessionForm.note}
                onChangeText={(text) =>
                  setSessionForm((prev) => ({ ...prev, note: text }))
                }
                multiline
              />
            </View>
          </ScrollView>

          {/* Submit Buttons */}
          <View
            style={{
              flexDirection: "row",
              gap: 10,
              padding: 16,
              paddingTop: 12,
              borderTopWidth: 1,
              borderTopColor: colors.line,
            }}
          >
            <TouchableOpacity
              style={[
                styles.formButton,
                { flex: 1, backgroundColor: colors.page },
              ]}
              onPress={() => {
                setShowCreateSessionModal(false);
                setActiveSessionPicker(null);
              }}
            >
              <Text style={[styles.formButtonText, { color: colors.muted }]}>
                Hủy
              </Text>
            </TouchableOpacity>
            <TouchableOpacity
              style={[styles.formButton, { flex: 2 }]}
              onPress={handleCreateSession}
              disabled={isCreatingSession}
            >
              <LinearGradient
                colors={[colors.brand, colors.brandDark]}
                style={[
                  styles.formButtonGradient,
                  isCreatingSession && { opacity: 0.7 },
                ]}
              >
                <Ionicons name="add-circle" size={18} color={colors.white} />
                <Text style={[styles.formButtonText, { color: colors.white }]}>
                  {isCreatingSession ? "Đang tạo..." : "Tạo buổi học"}
                </Text>
              </LinearGradient>
            </TouchableOpacity>
          </View>
        </View>
      </View>
    </Modal>
  );
}
