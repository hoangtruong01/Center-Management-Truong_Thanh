import {
  View,
  Text,
  ScrollView,
  RefreshControl,
  TouchableOpacity,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { Ionicons } from "@expo/vector-icons";
import ChildSelector from "@/components/ChildSelector";
import LeaveReason from "@/components/schedule/LeaveReason";
import LessonDot from "@/components/schedule/LessonDot";
import { styles } from "@/components/schedule/styles";
import {
  daysOfWeek,
  fullDaysOfWeek,
  type TimetableItem,
} from "@/lib/schedule/constants";
import { LessonLeave } from "@/components/leave/LessonLeave";
import { lessonBadge } from "@/lib/leave/text";
import { useWeekLeaves } from "@/lib/leave/use-week-leaves";
import SavedCopyNote from "@/components/SavedCopyNote";
import { subjectLine } from "@/lib/schedule/week-marks";
import { weekTitle } from "@/lib/schedule/week-title";
import { getSubjectStyle } from "@/lib/constants/subjects";
import { colors, tones } from "@/lib/theme/colors";

/**
 * Student / parent view of the schedule screen (week strip + the day's
 * classes with attendance status). Moved out of app/(tabs)/schedule.tsx
 * unchanged: the screen keeps the state and passes it in.
 */

export type StudentTimetableItem = TimetableItem & { attendanceStatus?: string };

interface Props {
  isParent: boolean;
  /** The learner shown: the signed-in student, or the parent's selected child. */
  studentId?: string;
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
  studentId,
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
  const leaves = useWeekLeaves(studentId, weekStart);
  return (
    <SafeAreaView style={styles.container} edges={["left", "right"]}>
      {/* Child Selector for Parent */}
      {isParent && <ChildSelector />}
      <SavedCopyNote kind="schedule" />

      {/* Week Calendar Header */}
      <View style={styles.calendarContainer}>
        <View style={styles.weekHeader}>
          <TouchableOpacity
            style={styles.weekNavButton}
            onPress={onPrevWeek}
            accessibilityRole="button"
            accessibilityLabel="Tuần trước"
          >
            <Ionicons name="chevron-back" size={20} color={colors.muted} />
          </TouchableOpacity>
          <Text style={styles.weekTitle}>
            {weekTitle(weekStart)}
          </Text>
          <TouchableOpacity style={styles.weekNavButton} onPress={onNextWeek} accessibilityRole="button" accessibilityLabel="Tuần sau">
            <Ionicons name="chevron-forward" size={20} color={colors.muted} />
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
                {hasClasses && <LessonDot selected={selected} today={today} />}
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
          <RefreshControl
            refreshing={refreshing}
            onRefresh={() => {
              onRefresh();
              void leaves.reload();
            }}
          />
        }
        showsVerticalScrollIndicator={false}
      >
        {timetable.length === 0 ? (
          <View style={styles.emptyContainer}>
            <View style={styles.emptyIconBg}>
              <Ionicons name="calendar-outline" size={48} color={colors.muted} />
            </View>
            <Text style={styles.emptyTitle}>Không có lịch học</Text>
            <Text style={styles.emptyText}>
              Bạn không có buổi học nào trong ngày này
            </Text>
          </View>
        ) : (
          timetable.map((item, index) => {
            // Determine attendance status display
            const getAttendanceConfig = (status?: string) => {
              switch (status) {
                case "present":
                  return {
                    tone: tones.green,
                    icon: "checkmark-circle",
                    label: "Có mặt",
                  };
                case "absent":
                  return {
                    tone: tones.red,
                    icon: "close-circle",
                    label: "Vắng",
                  };
                case "late":
                  return {
                    tone: tones.amber,
                    icon: "time",
                    label: "Đi trễ",
                  };
                case "excused":
                  return {
                    tone: tones.violet,
                    icon: "document-text",
                    label: "Có phép",
                  };
                case "in_progress":
                  return {
                    tone: tones.brand,
                    strip: colors.sun,
                    icon: "play-circle",
                    label: "Đang học",
                  };
                case "no_status":
                  // Ended with no attendance record: no label, never "Vắng".
                  return {
                    tone: tones.gray,
                    strip: colors.line,
                    icon: "",
                    label: "",
                  };
                case "cancelled":
                  // Lesson cancelled by the centre: "Nghỉ", the reason below
                  return {
                    tone: tones.gray,
                    icon: "remove-circle",
                    label: "Nghỉ",
                  };
                default:
                  return {
                    tone: tones.gray,
                    strip: getSubjectStyle(item.subject).color,
                    icon: "calendar",
                    label: "Sắp tới",
                  };
              }
            };
            const lesson = leaves.lessonAt(item.classId, selectedDate, item.startTime);
            const leaveBadge = lessonBadge(lesson?.leave, item.attendanceStatus);
            const attendanceConfig = leaveBadge
              ? { ...leaveBadge, tone: tones[leaveBadge.tone], strip: leaveBadge.tone === "amber" ? getSubjectStyle(item.subject).color : undefined }
              : getAttendanceConfig(item.attendanceStatus);

            return (
              <View
                key={`${item.classId}-${index}`}
                style={styles.scheduleCard}
              >
                <View style={styles.timeColumn}>
                  <View
                    style={[
                      styles.timeIndicator,
                      {
                        backgroundColor:
                          attendanceConfig.strip ?? attendanceConfig.tone.color,
                      },
                    ]}
                  />
                  <Text style={styles.startTime}>{item.startTime}</Text>
                  <Text style={styles.endTime}>{item.endTime}</Text>
                </View>
                <View style={styles.scheduleInfo}>
                  <View style={styles.scheduleHeader}>
                    <Text
                      style={styles.className}
                      numberOfLines={leaveBadge ? 2 : 1}
                      ellipsizeMode="tail"
                    >
                      {item.className}
                    </Text>
                    {!!attendanceConfig.label && (
                    <View
                      style={[
                        styles.statusBadge,
                        { backgroundColor: attendanceConfig.tone.soft },
                      ]}
                    >
                      <Ionicons
                        name={attendanceConfig.icon as any}
                        size={10}
                        color={attendanceConfig.tone.color}
                      />
                      <Text
                        style={[
                          styles.statusText,
                          { color: attendanceConfig.tone.color },
                        ]}
                      >
                        {attendanceConfig.label}
                      </Text>
                    </View>
                    )}
                  </View>
                  <LeaveReason item={item} />
                  <Text
                    style={styles.subject}
                    numberOfLines={1}
                    ellipsizeMode="tail"
                  >
                    {subjectLine(item)}
                  </Text>
                  <View style={styles.scheduleDetails}>
                    <View style={styles.detailItem}>
                      <Ionicons
                        name="person-outline"
                        size={12}
                        color={colors.muted}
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
                          color={colors.muted}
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
                  <LessonLeave lesson={lesson} studentId={studentId} />
                </View>
              </View>
            );
          })
        )}
      </ScrollView>
    </SafeAreaView>
  );
}
