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
import { LinearGradient } from "expo-linear-gradient";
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
import { isSlotOver, subjectLine } from "@/lib/schedule/week-marks";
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
  isWithinClassTime: (
    scheduleDate: Date,
    startTime: string,
    endTime: string,
  ) => boolean;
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
  isWithinClassTime,
  onOpenAttendance,
  refreshing,
  onRefresh,
  children,
}: Props) {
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
            <Ionicons name="add" size={16} color="#FFFFFF" />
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
            <Ionicons name="chevron-back" size={18} color="#6B7280" />
          </TouchableOpacity>
          <Text style={styles.weekNavText}>
            Tuần{" "}
            {weekStart.toLocaleDateString("vi-VN", {
              day: "2-digit",
              month: "2-digit",
            })}{" "}
            -{" "}
            {new Date(
              weekStart.getTime() + 6 * 24 * 60 * 60 * 1000,
            ).toLocaleDateString("vi-VN", {
              day: "2-digit",
              month: "2-digit",
            })}
          </Text>
          <TouchableOpacity
            style={styles.weekNavBtnSmall}
            onPress={onNextWeek} accessibilityRole="button" accessibilityLabel="Tuần sau"
          >
            <Ionicons name="chevron-forward" size={18} color="#6B7280" />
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
              <LinearGradient
                colors={["#F3F4F6", "#E5E7EB"]}
                style={styles.emptyIconBg}
              >
                <Ionicons name="calendar-outline" size={48} color="#9CA3AF" />
              </LinearGradient>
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
              const canAttend =
                !isOff &&
                isWithinClassTime(selectedDate, item.startTime, item.endTime);
              const isOver = !canAttend && isSlotOver(selectedDate, item.endTime);

              return (
                <View
                  key={`${item.classId}-${index}`}
                  style={[
                    styles.teacherScheduleCard,
                    canAttend && styles.teacherScheduleCardActive,
                  ]}
                >
                  <View style={styles.timeColumn}>
                    <LinearGradient
                      colors={
                        canAttend
                          ? ["#10B981", "#059669"]
                          : ["#3B82F6", "#2563EB"]
                      }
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
                      {!isOff && (
                      <View
                        style={[
                          styles.statusBadge,
                          {
                            backgroundColor: canAttend
                              ? "#D1FAE5"
                              : isOver
                                ? "#F3F4F6"
                                : "#DBEAFE",
                          },
                        ]}
                      >
                        <Ionicons
                          name={canAttend ? "checkmark-circle" : "time"}
                          size={10}
                          color={canAttend ? "#059669" : isOver ? "#4B5563" : "#3B82F6"}
                        />
                        <Text
                          style={[
                            styles.statusText,
                            { color: canAttend ? "#059669" : isOver ? "#4B5563" : "#3B82F6" },
                          ]}
                        >
                          {canAttend ? "Đang diễn ra" : isOver ? "Đã kết thúc" : "Sắp tới"}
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
                          color={item.isSubstitute ? "#92400E" : "#6B7280"}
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
                            color="#6B7280"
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
                        !canAttend && styles.attendanceButtonDisabled,
                      ]}
                      onPress={() => {
                        if (!isOff) onOpenAttendance(item);
                      }}
                      disabled={isOff}
                      accessibilityState={{ disabled: isOff || !canAttend }}
                      activeOpacity={0.7}
                    >
                      <Ionicons
                        name="checkmark-done-circle"
                        size={16}
                        color={canAttend ? "#FFFFFF" : "#9CA3AF"}
                      />
                      <Text
                        style={[
                          styles.attendanceButtonText,
                          !canAttend && styles.attendanceButtonTextDisabled,
                        ]}
                      >
                        {isOff ? "Nghỉ" : canAttend ? "Điểm danh" : isOver ? "Đã hết giờ điểm danh" : "Chưa đến giờ"}
                      </Text>
                    </TouchableOpacity>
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

const substituteText = { color: "#92400E", fontWeight: "700" } as const;

const makeupButton = StyleSheet.create({
  button: {
    minHeight: 36,
    paddingHorizontal: 12,
    borderRadius: 18,
    backgroundColor: "#2563EB",
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
  },
  text: { color: "#FFFFFF", fontSize: 13, fontWeight: "700" },
});
