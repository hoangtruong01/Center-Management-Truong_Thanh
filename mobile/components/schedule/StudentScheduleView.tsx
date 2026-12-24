import {
  View,
  Text,
  ScrollView,
  RefreshControl,
  TouchableOpacity,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { LinearGradient } from "expo-linear-gradient";
import { Ionicons } from "@expo/vector-icons";
import ChildSelector from "@/components/ChildSelector";
import { styles } from "@/components/schedule/styles";
import {
  daysOfWeek,
  fullDaysOfWeek,
  CLASS_COLORS,
  type TimetableItem,
} from "@/lib/schedule/constants";
import { cancelledSlotLabel } from "@/lib/schedule/cancelled-slots";

/**
 * Student / parent view of the schedule screen (week strip + the day's
 * classes with attendance status). Moved out of app/(tabs)/schedule.tsx
 * unchanged: the screen keeps the state and passes it in.
 */

export type StudentTimetableItem = TimetableItem & { attendanceStatus?: string };

interface Props {
  isParent: boolean;
  weekStart: Date;
  weekDates: Date[];
  selectedDate: Date;
  onSelectDate: (date: Date) => void;
  onPrevWeek: () => void;
  onNextWeek: () => void;
  isSelected: (date: Date) => boolean;
  isToday: (date: Date) => boolean;
  formatDate: (date: Date) => string;
  hasClassesOnDate: (date: Date) => boolean;
  timetable: StudentTimetableItem[];
  refreshing: boolean;
  onRefresh: () => void;
}

export default function StudentScheduleView({
  isParent,
  weekStart,
  weekDates,
  selectedDate,
  onSelectDate,
  onPrevWeek,
  onNextWeek,
  isSelected,
  isToday,
  formatDate,
  hasClassesOnDate,
  timetable,
  refreshing,
  onRefresh,
}: Props) {
  return (
    <SafeAreaView style={styles.container} edges={["left", "right"]}>
      {/* Child Selector for Parent */}
      {isParent && <ChildSelector />}

      {/* Week Calendar Header */}
      <View style={styles.calendarContainer}>
        <View style={styles.weekHeader}>
          <TouchableOpacity
            style={styles.weekNavButton}
            onPress={onPrevWeek}
            accessibilityRole="button"
            accessibilityLabel="Quay lại"
          >
            <Ionicons name="chevron-back" size={20} color="#6B7280" />
          </TouchableOpacity>
          <Text style={styles.weekTitle}>
            Tháng {weekStart.getMonth() + 1},{" "}
            {weekStart.getFullYear()}
          </Text>
          <TouchableOpacity style={styles.weekNavButton} onPress={onNextWeek}>
            <Ionicons name="chevron-forward" size={20} color="#6B7280" />
          </TouchableOpacity>
        </View>
        <View style={styles.weekRow}>
          {weekDates.map((date, index) => {
            const selected = isSelected(date);
            const today = isToday(date);

            // Check if there are any classes for this date (from class schedule)
            const hasClasses = hasClassesOnDate(date);

            return (
              <TouchableOpacity
                key={index}
                style={[styles.dateCell, selected && styles.selectedDateCell]}
                onPress={() => onSelectDate(date)}
                activeOpacity={0.7}
              >
                <Text
                  style={[
                    styles.dayText,
                    selected && styles.selectedDayText,
                    today && !selected && styles.todayDayText,
                  ]}
                >
                  {daysOfWeek[(index + 1) % 7]}
                </Text>
                <View
                  style={[
                    styles.dateCircle,
                    selected && styles.selectedDateCircle,
                    today && !selected && styles.todayDateCircle,
                  ]}
                >
                  <Text
                    style={[
                      styles.dateText,
                      selected && styles.selectedDateText,
                      today && !selected && styles.todayDateText,
                    ]}
                  >
                    {formatDate(date)}
                  </Text>
                </View>
                {/* Class Indicator Dot */}
                {hasClasses && (
                  <View
                    style={[
                      styles.sessionDot,
                      selected
                        ? { backgroundColor: "#FFFFFF" }
                        : today
                          ? { backgroundColor: "#3B82F6" }
                          : { backgroundColor: "#10B981" },
                    ]}
                  />
                )}
              </TouchableOpacity>
            );
          })}
        </View>
      </View>

      {/* Selected Date Header */}
      <View style={styles.selectedDateHeader}>
        <View style={styles.selectedDateInfo}>
          <Text style={styles.selectedDateTitle}>
            {fullDaysOfWeek[selectedDate.getDay()]}
          </Text>
          <Text style={styles.selectedDateSubtitle}>
            {selectedDate.toLocaleDateString("vi-VN", {
              day: "numeric",
              month: "long",
              year: "numeric",
            })}
          </Text>
        </View>
        <View style={styles.sessionCount}>
          <Text style={styles.sessionCountText}>
            {timetable.length} buổi học
          </Text>
        </View>
      </View>

      {/* Schedule List */}
      <ScrollView
        style={styles.scheduleList}
        contentContainerStyle={styles.scheduleContent}
        refreshControl={
          <RefreshControl refreshing={refreshing} onRefresh={onRefresh} />
        }
        showsVerticalScrollIndicator={false}
      >
        {timetable.length === 0 ? (
          <View style={styles.emptyContainer}>
            <LinearGradient
              colors={["#F3F4F6", "#E5E7EB"]}
              style={styles.emptyIconBg}
            >
              <Ionicons name="calendar-outline" size={48} color="#9CA3AF" />
            </LinearGradient>
            <Text style={styles.emptyTitle}>Không có lịch học</Text>
            <Text style={styles.emptyText}>
              Bạn không có buổi học nào trong ngày này
            </Text>
          </View>
        ) : (
          timetable.map((item, index) => {
            const colors = CLASS_COLORS[item.colorIndex || 0];
            // Determine attendance status display
            const getAttendanceConfig = (status?: string) => {
              switch (status) {
                case "present":
                  return {
                    colors: ["#10B981", "#059669"],
                    icon: "checkmark-circle",
                    label: "Có mặt",
                  };
                case "absent":
                  return {
                    colors: ["#EF4444", "#DC2626"],
                    icon: "close-circle",
                    label: "Vắng",
                  };
                case "late":
                  return {
                    colors: ["#F59E0B", "#D97706"],
                    icon: "time",
                    label: "Đi trễ",
                  };
                case "excused":
                  return {
                    colors: ["#8B5CF6", "#7C3AED"],
                    icon: "document-text",
                    label: "Có phép",
                  };
                case "in_progress":
                  return {
                    colors: ["#06B6D4", "#0891B2"],
                    icon: "play-circle",
                    label: "Đang học",
                  };
                case "no_status":
                  // Ended with no attendance record: no label, never "Vắng".
                  return {
                    colors: ["#D1D5DB", "#9CA3AF"],
                    icon: "",
                    label: "",
                  };
                case "cancelled":
                  // Lesson cancelled by the centre: "Nghỉ · <lý do>"
                  return {
                    colors: ["#6B7280", "#4B5563"],
                    icon: "remove-circle",
                    label: cancelledSlotLabel(item.cancelReason),
                  };
                default:
                  return { colors: colors, icon: "calendar", label: "Sắp tới" };
              }
            };
            const attendanceConfig = getAttendanceConfig(item.attendanceStatus);

            return (
              <View
                key={`${item.classId}-${index}`}
                style={styles.scheduleCard}
              >
                <View style={styles.timeColumn}>
                  <LinearGradient
                    colors={attendanceConfig.colors as [string, string]}
                    style={styles.timeIndicator}
                  />
                  <Text style={styles.startTime}>{item.startTime}</Text>
                  <Text style={styles.endTime}>{item.endTime}</Text>
                </View>
                <View style={styles.scheduleInfo}>
                  <View style={styles.scheduleHeader}>
                    <Text
                      style={styles.className}
                      numberOfLines={1}
                      ellipsizeMode="tail"
                    >
                      {item.className}
                    </Text>
                    {!!attendanceConfig.label && (
                    <View
                      style={[
                        styles.statusBadge,
                        { backgroundColor: `${attendanceConfig.colors[0]}20` },
                      ]}
                    >
                      <Ionicons
                        name={attendanceConfig.icon as any}
                        size={10}
                        color={attendanceConfig.colors[0]}
                      />
                      <Text
                        style={[
                          styles.statusText,
                          { color: attendanceConfig.colors[0] },
                        ]}
                      >
                        {attendanceConfig.label}
                      </Text>
                    </View>
                    )}
                  </View>
                  <Text
                    style={styles.subject}
                    numberOfLines={1}
                    ellipsizeMode="tail"
                  >
                    {item.subject}
                  </Text>
                  <View style={styles.scheduleDetails}>
                    <View style={styles.detailItem}>
                      <Ionicons
                        name="person-outline"
                        size={12}
                        color="#6B7280"
                      />
                      <Text
                        style={styles.detailText}
                        numberOfLines={1}
                        ellipsizeMode="tail"
                      >
                        {item.teacherName || "Giáo viên"}
                      </Text>
                    </View>
                    {item.room && (
                      <View style={styles.detailItem}>
                        <Ionicons
                          name="location-outline"
                          size={12}
                          color="#6B7280"
                        />
                        <Text
                          style={styles.detailText}
                          numberOfLines={1}
                          ellipsizeMode="tail"
                        >
                          {item.room}
                        </Text>
                      </View>
                    )}
                  </View>
                </View>
              </View>
            );
          })
        )}
      </ScrollView>
    </SafeAreaView>
  );
}
