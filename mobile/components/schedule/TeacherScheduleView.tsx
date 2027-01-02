import type { ReactNode } from "react";
import {
  View,
  Text,
  ScrollView,
  RefreshControl,
  StyleSheet,
  TouchableOpacity,
} from "react-native";
import { router } from "expo-router";
import { SafeAreaView } from "react-native-safe-area-context";
import { Ionicons } from "@expo/vector-icons";
import PendingAttendanceBanner from "@/components/PendingAttendanceBanner";
import LeaveReason from "@/components/schedule/LeaveReason";
import LessonDot from "@/components/schedule/LessonDot";
import SessionStatusBadge from "@/components/schedule/SessionStatusBadge";
import { styles } from "@/components/schedule/styles";
import {
  daysOfWeek,
  fullDaysOfWeek,
  type TimetableItem,
} from "@/lib/schedule/constants";
import { markingText, stateOf, type Marking } from "@/lib/attendance/marking-time";
import { getSubjectStyle } from "@/lib/constants/subjects";
import { useNow } from "@/lib/home/use-now";
import { colors, tones } from "@/lib/theme/colors";
import { isSlotOver, subjectLine } from "@/lib/schedule/week-marks";
import { weekDaysText } from "@/lib/schedule/week-title";
import type { Class } from "@/lib/stores/classes-store";

/**
 * Teacher view of the schedule screen ("Lịch dạy của tôi": week strip, the
 * day's lessons, attendance button). Moved out of app/(tabs)/schedule.tsx
 * unchanged: the screen keeps the state and passes it in. The attendance
 * sheet is passed as children (rendered last, as before).
 */

interface Props {
  weekStart: Date;
  weekDates: Date[];
  selectedDate: Date;
  onSelectDate: (date: Date) => void;
  onPrevWeek: () => void;
  onNextWeek: () => void;
  isSelected: (date: Date) => boolean;
  isToday: (date: Date) => boolean;
  formatDate: (date: Date) => string;
  timetable: TimetableItem[];
  hasLessonOn: (date: Date) => boolean;
  classes: Class[];
  /** When the lesson can be marked. */
  markingOf: (date: Date, item: TimetableItem) => Marking;
  onOpenAttendance: (item: TimetableItem) => void;
  refreshing: boolean;
  onRefresh: () => void;
  children?: ReactNode;
}

export default function TeacherScheduleView({
  weekStart,
  weekDates,
  selectedDate,
  onSelectDate,
  onPrevWeek,
  onNextWeek,
  isSelected,
  isToday,
  formatDate,
  timetable,
  hasLessonOn,
  classes,
  markingOf,
  onOpenAttendance,
  refreshing,
  onRefresh,
  children,
}: Props) {
  // Every minute: lessons open and close while the list is on screen
  useNow();
  const now = new Date();
  return (
    <SafeAreaView style={styles.container} edges={["left", "right"]}>
      {/* Teacher Header */}
      <View style={styles.teacherHeader}>
        <View style={styles.teacherTitleRow}>
          <Text style={styles.teacherTitle}>Lịch dạy của tôi</Text>
          <TouchableOpacity
            onPress={() => {
              const d = selectedDate;
              const day = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
              router.push(`/makeup/form?date=${day}&then=list` as any);
            }}
            style={makeupButton.button}
            accessibilityRole="button"
            accessibilityLabel="Yêu cầu buổi bù"
          >
            <Ionicons name="add" size={16} color={colors.white} />
            <Text style={makeupButton.text}>Buổi bù</Text>
          </TouchableOpacity>
        </View>

        {/* Attendance saved offline, waiting to sync */}
        <PendingAttendanceBanner
          style={{ marginHorizontal: 0, marginTop: 10 }}
        />

        {/* Week Navigation */}
        <View style={styles.weekNavRow}>
          <TouchableOpacity
            style={styles.weekNavBtnSmall}
            onPress={onPrevWeek}
            accessibilityRole="button"
            accessibilityLabel="Tuần trước"
          >
            <Ionicons name="chevron-back" size={18} color={colors.muted} />
          </TouchableOpacity>
          <Text style={styles.weekNavText}>
            Tuần {weekDaysText(weekStart)}
          </Text>
          <TouchableOpacity
            style={styles.weekNavBtnSmall}
            onPress={onNextWeek} accessibilityRole="button" accessibilityLabel="Tuần sau"
          >
            <Ionicons name="chevron-forward" size={18} color={colors.muted} />
          </TouchableOpacity>
        </View>
      </View>

      {/* DAY VIEW */}
      <>
        {/* Week Calendar Header */}
        <View style={styles.calendarContainer}>
          <View style={styles.weekRow}>
            {weekDates.map((date, index) => {
              const selected = isSelected(date);
              const today = isToday(date);
              return (
                <TouchableOpacity
                  key={index}
                  style={[
                    styles.dateCell,
                    selected && styles.selectedDateCell,
                  ]}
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
                  {hasLessonOn(date) && <LessonDot selected={selected} today={today} />}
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
              {timetable.length} buổi dạy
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
              <View style={styles.emptyIconBg}>
                <Ionicons name="calendar-outline" size={48} color={colors.muted} />
              </View>
              <Text style={styles.emptyTitle}>Không có lịch dạy</Text>
              <Text style={styles.emptyText}>
                Bạn không có tiết dạy nào trong ngày này
              </Text>
            </View>
          ) : (
            timetable.map((item, index) => {
              const classData = classes.find((c) => c._id === item.classId);
              const studentCount =
                classData?.students?.length ||
                classData?.studentIds?.length ||
                0;
              // A cancelled lesson ("Nghỉ") is never open for attendance.
              const isOff = !!item.isCancelledSlot || item.sessionStatus === "cancelled";
              const marking = markingOf(selectedDate, item);
              const state = stateOf(marking, now);
              const canMark = !isOff && state === "open";
              // Closed for now or for good: the list is only shown
              const canSee = !isOff && (state === "paused" || state === "locked");
              const isOver = isSlotOver(selectedDate, item.endTime, now);
              const isRunning = !isOff && !isOver && state !== "not_open";
              const isActive = canMark || isRunning;
              const tone = isRunning ? tones.brand : tones.gray;

              return (
                <View
                  key={`${item.classId}-${index}`}
                  style={[
                    styles.teacherScheduleCard,
                    isActive && styles.teacherScheduleCardActive,
                  ]}
                >
                  <View style={styles.timeColumn}>
                    <View
                      style={[
                        styles.timeIndicator,
                        {
                          backgroundColor: isActive
                            ? colors.sun
                            : getSubjectStyle(item.subject).color,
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
                        numberOfLines={1}
                        ellipsizeMode="tail"
                      >
                        {item.className}
                      </Text>
                      {!isOff && (
                      <View
                        style={[
                          styles.statusBadge,
                          { backgroundColor: tone.soft },
                        ]}
                      >
                        <Ionicons
                          name={isRunning ? "checkmark-circle" : "time"}
                          size={10}
                          color={tone.color}
                        />
                        <Text
                          style={[
                            styles.statusText,
                            { color: tone.color },
                          ]}
                        >
                          {isRunning ? "Đang diễn ra" : isOver ? "Đã kết thúc" : "Sắp tới"}
                        </Text>
                      </View>
                      )}
                      <SessionStatusBadge
                status={item.sessionStatus}
                cancelledSlot={item.isCancelledSlot}
              />
                    </View>
                    <LeaveReason item={item} />
                    <Text
                      style={styles.subject}
                      numberOfLines={1}
                      ellipsizeMode="tail"
                    >
                      {subjectLine(item)}
                    </Text>

                    {/* Class info */}
                    <View style={styles.classInfoRow}>
                      {/* Someone else's class: its number of students is not known here */}
                      <View style={styles.detailItem}>
                        <Ionicons
                          name={item.isSubstitute ? "swap-horizontal" : "people-outline"}
                          size={12}
                          color={item.isSubstitute ? colors.amber : colors.muted}
                        />
                        <Text style={[styles.detailText, item.isSubstitute && substituteText]}>
                          {item.isSubstitute ? "Dạy thay" : `${studentCount} học sinh`}
                        </Text>
                      </View>
                      {item.room && (
                        <View style={styles.detailItem}>
                          <Ionicons
                            name="location-outline"
                            size={12}
                            color={colors.muted}
                          />
                          <Text style={styles.detailText} numberOfLines={1}>
                            {item.room}
                          </Text>
                        </View>
                      )}
                    </View>

                    {/* Attendance button */}
                    <TouchableOpacity
                      style={[
                        styles.attendanceButton,
                        !canMark && styles.attendanceButtonDisabled,
                        canSee && readOnly.button,
                      ]}
                      onPress={() => {
                        if (!isOff) onOpenAttendance(item);
                      }}
                      disabled={isOff}
                      accessibilityState={{ disabled: !canMark && !canSee }}
                      activeOpacity={0.7}
                    >
                      <Ionicons
                        name={canSee ? (state === "locked" ? "lock-closed" : "eye-outline") : "checkmark-done-circle"}
                        size={16}
                        color={canMark ? colors.white : canSee ? colors.brandDark : colors.muted}
                      />
                      <Text
                        style={[
                          styles.attendanceButtonText,
                          !canMark && styles.attendanceButtonTextDisabled,
                          canSee && readOnly.text,
                        ]}
                      >
                        {isOff ? "Nghỉ" : canMark ? "Điểm danh" : canSee ? "Xem điểm danh" : markingText(marking, now)}
                      </Text>
                    </TouchableOpacity>
                    {(canMark || (canSee && state === "paused")) && (
                      <Text style={readOnly.hint}>{markingText(marking, now)}</Text>
                    )}
                  </View>
                </View>
              );
            })
          )}
        </ScrollView>
      </>

      {children}
    </SafeAreaView>
  );
}

const substituteText = { color: colors.amber, fontWeight: "700" } as const;

/** The attendance is only shown. */
const readOnly = StyleSheet.create({
  button: { backgroundColor: colors.brandSoft },
  text: { color: colors.brandDark },
  hint: { marginTop: 4, fontSize: 13, textAlign: "center", color: colors.muted },
});

const makeupButton = StyleSheet.create({
  button: {
    minHeight: 44,
    paddingHorizontal: 14,
    borderRadius: 22,
    backgroundColor: colors.brand,
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
  },
  text: { color: colors.white, fontSize: 13, fontWeight: "700" },
});
