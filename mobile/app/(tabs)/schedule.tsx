import { toLocalDateString, toLocalNoonISO } from "@/lib/date";
import { useEffect, useState, useMemo, useCallback, useRef } from "react";
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  RefreshControl,
  TouchableOpacity,
  Dimensions,
  Modal,
  FlatList,
  TextInput,
  Alert,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { useFocusEffect, useLocalSearchParams } from "expo-router";
import { errorCode, friendlyError } from "@/lib/errors";
import { LinearGradient } from "expo-linear-gradient";
import { Ionicons } from "@expo/vector-icons";
import {
  useScheduleStore,
  useAuthStore,
  useClassesStore,
  useBranchesStore,
  useUsersStore,
  useAttendanceStore,
  useSessionsStore,
  useChildrenStore,
} from "@/lib/stores";
import DateTimePicker, {
  DateTimePickerEvent,
} from "@react-native-community/datetimepicker";
import { Platform } from "react-native";
import { getSubjectLabel, getSubjectStyle } from "@/lib/constants/subjects";
import { classSheetRows, keepSheets, sessionSheet, sheetErrorMessage, type SheetRow } from "@/lib/attendance/sheet-rows";
import { excusedRefusedText, isKept, sessionMarking, slotMarking, withChoices } from "@/lib/attendance/sheet-lock";
import api from "@/lib/api";
import ChildSelector from "@/components/ChildSelector";
import LeaveReason from "@/components/schedule/LeaveReason";
import LessonDot from "@/components/schedule/LessonDot";
import PendingAttendanceBanner from "@/components/PendingAttendanceBanner";
import { showDone } from "@/lib/stores/done-store";
import { clockText, lessonMarking, markingText, nextWindow, stateOf, type Marking } from "@/lib/attendance/marking-time";
import { findLesson, useLessonLink } from "@/lib/attendance/use-lesson-link";
import { useAttendanceRules } from "@/lib/attendance/use-rules";
import AttendanceModal from "@/components/schedule/AttendanceModal";
import { styles } from "@/components/schedule/styles";
import StudentScheduleView from "@/components/schedule/StudentScheduleView";
import { excusedText, fillPresent, statusWith, unmarkedQuestion, withLeaves } from "@/lib/leave/attendance";
import { useOpenLeave } from "@/lib/leave/use-open-leave";
import { useSheetLeaves } from "@/lib/leave/use-sheet-leaves";
import TeacherScheduleView from "@/components/schedule/TeacherScheduleView";
import BranchPickerModal from "@/components/schedule/BranchPickerModal";
import ClassDetailModal from "@/components/schedule/ClassDetailModal";
import CreateSessionModal from "@/components/schedule/CreateSessionModal";
import SessionStatusBadge from "@/components/schedule/SessionStatusBadge";
import { extraKind, extraTone, hasExtraSessionOn, hasStaffLessonOn, isExtraSession } from "@/lib/schedule/week-marks";
import { weekTitle } from "@/lib/schedule/week-title";
import { extraFields, matchDay, slotFields, toHHMM } from "@/lib/schedule/match-slots";
import { isSubstitute, substituteRows, substituteSessionIds } from "@/lib/schedule/substitute";
import { confirmRemoveSession } from "@/lib/archive/confirm-remove-session";
import { useArchivedSessionsStore } from "@/lib/archive/archived-sessions";
import ArchiveFilter from "@/components/archive/ArchiveFilter";
import ArchivedSessionsView from "@/components/archive/ArchivedSessionsView";
import { sessionErrorMessage } from "@/lib/schedule/session-errors";
import { takeScheduleChanged } from "@/lib/schedule/changed";
import {
  useOfflineAttendanceStore,
  isLockedRefusal,
  EXCUSED_BY_LEAVE_ONLY,
  attendanceErrorMessage,
  skippedMessage,
} from "@/lib/offline/attendance-queue";
import {
  daysOfWeek,
  fullDaysOfWeek,
  getWeekRange,
  weeksApart,
  TIME_SLOTS,
  type TimetableItem,
} from "@/lib/schedule/constants";
import {
  cancelledCacheKey,
  localDateKey,
  loadCancelledSessions,
} from "@/lib/schedule/cancelled-slots";
import {
  RESTORE_BODY,
  SKIP_NOTICE,
  canRestoreSlot,
  canSkipSlot,
  skipOccurrenceBody,
  skipReasonError,
} from "@/lib/schedule/skip-occurrence";
import {
  attendanceIndex,
  studentSlotStatus,
} from "@/lib/schedule/student-slot-status";
import { colors, tones } from "@/lib/theme/colors";


export default function ScheduleScreen() {
  const {
    sessions,
    isLoading: sessionsLoading,
    fetchTeacherSchedule,
    fetchStudentSchedule,
  } = useScheduleStore();
  const {
    classes,
    isLoading: classesLoading,
    fetchClasses,
  } = useClassesStore();
  const { branches, fetchBranches } = useBranchesStore();
  const { users, fetchUsers } = useUsersStore();
  const { user } = useAuthStore();
  const [selectedDate, setSelectedDate] = useState(new Date());
  const [weekOffset, setWeekOffset] = useState(0);

  useOpenLeave();

  // Opened from the home screen on a given day
  const { date: askedDay, at: askedAt } = useLocalSearchParams<{ date?: string; at?: string }>();
  useEffect(() => {
    const day = new Date(`${askedDay}T12:00:00`);
    if (!askedDay || Number.isNaN(day.getTime())) return;
    setSelectedDate(day);
    setWeekOffset(weeksApart(new Date(), day));
  }, [askedDay, askedAt]);

  // Opened from a reminder: the lesson to mark
  const { asked, wanted, done: lessonOpened } = useLessonLink();
  const weekKey = `${weekOffset}|${asked}`;
  const [loadedWeek, setLoadedWeek] = useState("");

  // Admin filters
  const [selectedBranch, setSelectedBranch] = useState("");
  const [selectedClass, setSelectedClass] = useState("");
  const [searchQuery, setSearchQuery] = useState("");
  const [showBranchPicker, setShowBranchPicker] = useState(false);
  const [showArchived, setShowArchived] = useState(false);
  const loadArchived = useArchivedSessionsStore((s) => s.load);
  const [showClassPicker, setShowClassPicker] = useState(false);
  const [viewMode, setViewMode] = useState<"day" | "list">("day"); // Admin view modes
  const [selectedClassDetail, setSelectedClassDetail] = useState<any>(null);
  const [showClassDetailModal, setShowClassDetailModal] = useState(false);
  const [isSlotBusy, setIsSlotBusy] = useState(false);

  // Teacher attendance states
  const [showAttendanceModal, setShowAttendanceModal] = useState(false);
  const [attendanceClassId, setAttendanceClassId] = useState<string | null>(
    null,
  );
  const [attendanceRecords, setAttendanceRecords] = useState<SheetRow[]>([]);
  /** What the server has for the open sheet, and when the lesson can be marked. */
  const [savedRecords, setSavedRecords] = useState<SheetRow[]>([]);
  const [sheetMarking, setSheetMarking] = useState<{ marking: Marking; refused: boolean }>({ marking: { windows: [] }, refused: false });
  // Tapping another lesson while one is loading: only the last one opens
  const openingSheet = useRef(0);
  const [attendanceNote, setAttendanceNote] = useState("");
  const [isSavingAttendance, setIsSavingAttendance] = useState(false);
  const submitOfflineAttendance = useOfflineAttendanceStore((s) => s.submit);
  const [selectedScheduleItem, setSelectedScheduleItem] =
    useState<TimetableItem | null>(null);

  // Admin: Add irregular session states
  const {
    createSession: createNewSession,
    fetchSessions,
    sessions: extraSessions,
  } = useSessionsStore();
  // Teacher/admin: every session of the week, cancelled and pending ones included.
  const [weekSessions, setWeekSessions] = useState<any[]>([]);
  const weekLoad = useRef(0);
  const extraWeekSessions = useMemo(
    () => weekSessions.filter((s) => isExtraSession(s, classes) || isSubstitute(s, user?._id)),
    [weekSessions, classes, user?._id],
  );
  // Student/parent: cancelled sessions of the week (/sessions/student has none).
  const [weekCancelledSessions, setWeekCancelledSessions] = useState<any[]>([]);
  // Student/parent: cancelled sessions per week (kept on error, reused when a
  // parent switches child), plus the last list shown.
  const cancelledCache = useRef(new Map<string, unknown[]>());
  const lastCancelled = useRef<unknown[]>([]);
  const [showCreateSessionModal, setShowCreateSessionModal] = useState(false);
  const [sessionForm, setSessionForm] = useState({
    branchId: "",
    classId: "",
    teacherId: "",
    subject: "",
    title: "",
    room: "",
    date: new Date(),
    startTime: "08:00",
    endTime: "09:30",
    type: "makeup" as "makeup" | "exam",
    note: "",
  });
  const [showSessionDatePicker, setShowSessionDatePicker] = useState(false);
  const [showSessionStartTimePicker, setShowSessionStartTimePicker] =
    useState(false);
  const [showSessionEndTimePicker, setShowSessionEndTimePicker] =
    useState(false);
  const [activeSessionPicker, setActiveSessionPicker] = useState<
    "branch" | "class" | "teacher" | null
  >(null);
  const [isCreatingSession, setIsCreatingSession] = useState(false);
  const [isDeletingSession, setIsDeletingSession] = useState(false);

  const isAdmin = user?.role === "admin";
  const isTeacher = user?.role === "teacher";
  const rules = useAttendanceRules(isTeacher);
  const isLoading = sessionsLoading || classesLoading;

  // Calculate current week based on offset
  const currentWeekStart = useMemo(() => {
    const today = new Date();
    const dayOfWeek = today.getDay();
    const diffToMonday = dayOfWeek === 0 ? -6 : 1 - dayOfWeek;
    const monday = new Date(today);
    monday.setDate(today.getDate() + diffToMonday + weekOffset * 7);
    monday.setHours(0, 0, 0, 0);
    return monday;
  }, [weekOffset]);

  // Multi-child support for parent
  const { children, selectedChild, fetchChildren } = useChildrenStore();

  // State to store attendance records for student/parent
  const [studentAttendanceRecords, setStudentAttendanceRecords] = useState<
    any[]
  >([]);

  // Fetch children for parent on mount
  useEffect(() => {
    if (user?.role === "parent" && user?._id) {
      fetchChildren(user._id);
    }
  }, [user]);

  useEffect(() => {
    loadSchedule();
  }, [user, weekOffset, selectedChild?._id, asked]);

  // Back from the make-up screens after a request was sent, moved or withdrawn
  useFocusEffect(
    useCallback(() => {
      if (takeScheduleChanged()) loadSchedule(true);
    }, [user, weekOffset, selectedChild?._id]),
  );

  useEffect(() => {
    if (isAdmin) {
      fetchBranches();
      fetchUsers({ role: "teacher" });
      void loadArchived();
    }
  }, [isAdmin]);

  /** force: pull to refresh (skip the week cache). */
  const loadSchedule = async (force = false) => {
    if (!user) return;

    if (user.role === "teacher" || user.role === "admin") {
      // Fetch classes for teacher/admin to build timetable
      const seq = ++weekLoad.current;
      await fetchClasses();
      // Real sessions of the week: paired with the weekly slots, or own rows
      try {
        const { startDate, endDate } = getWeekRange(currentWeekStart);
        const res = await api.get("/sessions/schedule", {
          params: {
            startDate,
            endDate,
            ...(user.role === "teacher" ? { teacherId: user._id } : {}),
          },
        });
        // Late answer of a week the user already left
        if (seq !== weekLoad.current) return;
        const list = Array.isArray(res.data) ? res.data : [];
        setWeekSessions(list);
        void keepSheets(substituteSessionIds(new Date(), list, user._id));
      } catch {
        // Keep the list already shown: clearing it would hide the substitute
        // lessons and show a lesson that is off as a normal one
      }
      if (seq === weekLoad.current) setLoadedWeek(weekKey);
    } else if (user.role === "student") {
      // Fetch classes to get schedule for student
      await fetchClasses();
      // Also fetch sessions for attendance status
      const { startDate, endDate } = getWeekRange(currentWeekStart);
      // /sessions/student leaves cancelled sessions out; get them separately,
      // in parallel.
      const [, cancelled] = await Promise.all([
        fetchStudentSchedule(user._id, startDate, endDate),
        getCancelled(startDate, endDate, force),
      ]);
      showCancelled(cancelled);
      // Fetch attendance records for student
      try {
        const attendanceRes = await api.get("/attendance", {
          params: { studentId: user._id },
        });
        setStudentAttendanceRecords(
          Array.isArray(attendanceRes.data) ? attendanceRes.data : [],
        );
      } catch (error) {
        console.error("Error fetching attendance records:", error);
        setStudentAttendanceRecords([]);
      }
    } else if (user.role === "parent") {
      // For parent, use selected child from children store
      const cId = selectedChild?._id;
      // Parent switched child while this was loading: stop, the effect on
      // selectedChild loads the new child (a late call would mix both).
      const isCurrentChild = () =>
        useChildrenStore.getState().selectedChild?._id === cId;
      if (cId) {
        await fetchClasses(undefined, cId);
        if (!isCurrentChild()) return;
        const { startDate, endDate } = getWeekRange(currentWeekStart);
        // Cancelled sessions of all the parent's children (one list per week,
        // reused across children); matched by classId, so only the selected
        // child's classes are affected.
        const [, cancelled] = await Promise.all([
          fetchStudentSchedule(cId, startDate, endDate),
          getCancelled(startDate, endDate, force),
        ]);
        if (!isCurrentChild()) return;
        showCancelled(cancelled);
        // Fetch attendance records for child
        try {
          const attendanceRes = await api.get("/attendance", {
            params: { studentId: cId },
          });
          // Parent switched to another child meanwhile: drop this response
          if (useChildrenStore.getState().selectedChild?._id !== cId) return;
          setStudentAttendanceRecords(
            Array.isArray(attendanceRes.data) ? attendanceRes.data : [],
          );
        } catch (error) {
          console.error("Error fetching attendance records:", error);
          setStudentAttendanceRecords([]);
        }
      }
      // If no selectedChild yet, wait for children store to load
    }
  };

  const onRefresh = async () => {
    await loadSchedule(true);
  };

  /**
   * Cancelled sessions of the week (GET /sessions/schedule?status=cancelled).
   * Cached per user + week; on error the last list stays (no false "Vắng").
   */
  function getCancelled(startDate: string, endDate: string, force: boolean) {
    return loadCancelledSessions(
      cancelledCache.current,
      cancelledCacheKey(user?._id ?? "", startDate),
      async () => {
        const res = await api.get("/sessions/schedule", {
          params: { startDate, endDate, status: "cancelled" },
        });
        return Array.isArray(res.data) ? res.data : [];
      },
      lastCancelled.current,
      force,
    );
  }

  function showCancelled(list: unknown[]) {
    lastCancelled.current = list;
    setWeekCancelledSessions(list as any[]);
  }

  // Generate dates for the week
  const getWeekDates = () => {
    const dates = [];
    for (let i = 0; i < 7; i++) {
      const date = new Date(currentWeekStart);
      date.setDate(currentWeekStart.getDate() + i);
      dates.push(date);
    }
    return dates;
  };

  const weekDates = getWeekDates();

  const isToday = (date: Date) => {
    const today = new Date();
    return date.toDateString() === today.toDateString();
  };

  const isSelected = (date: Date) => {
    return date.toDateString() === selectedDate.toDateString();
  };

  const formatDate = (date: Date) => {
    return date.getDate().toString();
  };

  // Classes taught by this teacher
  const teacherClasses = useMemo(
    () =>
      user?.role !== "teacher"
        ? []
        : classes.filter((cls) => {
            const teacherId =
              typeof cls.teacherId === "object" && cls.teacherId
                ? (cls.teacherId as any)._id
                : cls.teacherId;
            return teacherId === user._id;
          }),
    [classes, user],
  );

  // Build timetable for teacher from class schedules
  const teacherTimetable = useMemo((): TimetableItem[] => {
    if (user?.role !== "teacher") return [];

    const timetable: TimetableItem[] = [];
    // All classes are given, so a session of a class not listed here stays out
    const own = weekSessions.filter((s) => !isSubstitute(s, user._id));
    const day = matchDay(selectedDate, classes, own);
    timetable.push(...substituteRows(selectedDate, weekSessions, user._id));

    day.slots.forEach((match) => {
      const cls = match.cls;
      if (!teacherClasses.includes(cls)) return;
      timetable.push({
        classId: cls._id,
        className: cls.name,
        subject: cls.subject || "Chưa xác định",
        ...slotFields(match),
      });
    });

    // Sessions with their own row: makeup, exam, lesson moved out of its slot
    day.extras.forEach((session: any) => {
      const classId = String(session.classId?._id ?? session.classId ?? "");
      const classObj = classes.find((c) => c._id === classId);
      timetable.push({
        classId,
        className: session.classId?.name || classObj?.name || "Buổi học bất thường",
        subject: getSubjectLabel(session.classId?.subject || classObj?.subject || "Chưa xác định"),
        ...extraFields(session),
      });
    });
    timetable.sort((a, b) => a.startTime.localeCompare(b.startTime));

    return timetable;
  }, [teacherClasses, selectedDate, user, weekSessions, classes]);

  // Build timetable for admin - all classes with filters
  const adminTimetable = useMemo((): TimetableItem[] => {
    if (user?.role !== "admin") return [];

    const timetable: TimetableItem[] = [];
    // Every class is paired first; the filters only choose which rows to show
    const day = matchDay(selectedDate, classes as any[], weekSessions);

    // Apply filters
    let filteredClasses: any[] = classes;

    if (selectedBranch) {
      filteredClasses = filteredClasses.filter((cls) => {
        const branchId =
          typeof cls.branchId === "string" ? cls.branchId : cls.branchId?._id;
        return branchId === selectedBranch;
      });
    }

    if (selectedClass) {
      filteredClasses = filteredClasses.filter(
        (cls) => cls._id === selectedClass,
      );
    }

    if (searchQuery) {
      const query = searchQuery.toLowerCase();
      filteredClasses = filteredClasses.filter(
        (cls) =>
          cls.name.toLowerCase().includes(query) ||
          (cls.subject && cls.subject.toLowerCase().includes(query)),
      );
    }

    filteredClasses.forEach((cls) => {
      const teacherName =
        typeof cls.teacherId === "object" && cls.teacherId?.name
          ? cls.teacherId.name
          : users.find((u) => u._id === cls.teacherId)?.name ||
            "Chưa phân công";

      const branchName =
        typeof cls.branchId === "object" && cls.branchId?.name
          ? cls.branchId.name
          : branches.find((b) => b._id === cls.branchId)?.name || "";

      day.slots.forEach((match) => {
        if (match.cls._id !== cls._id) return;
        // A cancelled lesson keeps its slot, shown "Nghỉ · <lý do>".
        timetable.push({
          classId: cls._id,
          className: cls.name,
          subject: cls.subject || "Chưa xác định",
          teacherName,
          branchName,
          ...slotFields(match),
        });
      });
    });

    // Sort by start time
    timetable.sort((a, b) => a.startTime.localeCompare(b.startTime));

    // Sessions with their own row: makeup, exam, lesson moved out of its slot
    const isFiltered = filteredClasses.length !== classes.length;
    day.extras.forEach((session: any) => {
        const classId = String(session.classId?._id ?? session.classId ?? "");
        if (isFiltered && !filteredClasses.some((c) => c._id === classId)) return;
        const classObj = classes.find((c) => c._id === classId);
        const teacherName =
          typeof session.teacherId === "object" && session.teacherId
            ? session.teacherId.fullName || session.teacherId.name || ""
            : users.find((u) => u._id === session.teacherId)?.name || "";
        const branchName = classObj
          ? typeof classObj.branchId === "object" &&
            (classObj.branchId as any)?.name
            ? (classObj.branchId as any).name
            : branches.find((b) => b._id === classObj.branchId)?.name || ""
          : "";
        timetable.push({
          classId,
          className:
            typeof session.classId === "object"
              ? session.classId.name || "Buổi học bất thường"
              : classObj?.name || "Buổi học bất thường",
          subject: getSubjectLabel(
            (typeof session.classId === "object"
              ? session.classId.subject
              : classObj?.subject) || session.subject || "Chưa xác định",
          ),
          startTime: toHHMM(session.startTime),
          endTime: toHHMM(session.endTime),
          room: session.room,
          teacherName,
          branchName,
          sessionId: session._id,
          sessionTitle: session.title,
          sessionType: session.type,
          isIrregular: true,
          sessionStatus: session.status,
        });
    });

    // Re-sort after adding irregular sessions
    timetable.sort((a, b) => a.startTime.localeCompare(b.startTime));
    return timetable;
  }, [
    classes,
    selectedDate,
    user,
    selectedBranch,
    selectedClass,
    searchQuery,
    users,
    branches,
    weekSessions,
  ]);

  // Admin list view - all classes regardless of selected day
  const adminClassList = useMemo(() => {
    if (user?.role !== "admin") return [];

    let filteredClasses: any[] = classes;

    if (selectedBranch) {
      filteredClasses = filteredClasses.filter((cls) => {
        const branchId =
          typeof cls.branchId === "string" ? cls.branchId : cls.branchId?._id;
        return branchId === selectedBranch;
      });
    }

    if (selectedClass) {
      filteredClasses = filteredClasses.filter(
        (cls) => cls._id === selectedClass,
      );
    }

    if (searchQuery) {
      const query = searchQuery.toLowerCase();
      filteredClasses = filteredClasses.filter(
        (cls) =>
          cls.name.toLowerCase().includes(query) ||
          (cls.subject && cls.subject.toLowerCase().includes(query)),
      );
    }

    return filteredClasses.map((cls, index) => {
      const teacherName =
        typeof cls.teacherId === "object" && cls.teacherId?.name
          ? cls.teacherId.name
          : users.find((u) => u._id === cls.teacherId)?.name ||
            "Chưa phân công";

      const branchName =
        typeof cls.branchId === "object" && cls.branchId?.name
          ? cls.branchId.name
          : branches.find((b) => b._id === cls.branchId)?.name || "";

      return {
        ...cls,
        teacherName,
        branchName,
      };
    });
  }, [
    classes,
    user,
    selectedBranch,
    selectedClass,
    searchQuery,
    users,
    branches,
  ]);

  // Build timetable for student from class schedules (when no sessions available)
  const studentTimetable = useMemo((): (TimetableItem & {
    attendanceStatus?: string;
  })[] => {
    if (user?.role !== "student" && user?.role !== "parent") return [];

    const timetable: (TimetableItem & { attendanceStatus?: string })[] = [];
    const attendance = attendanceIndex(studentAttendanceRecords);

    // Filter classes where student is enrolled
    // For parent: API already returns child's classes, so we can use all classes
    // For student: filter by studentIds
    const studentClasses =
      user?.role === "parent"
        ? classes // Parent: classes already filtered by selectedChild from API
        : classes.filter((cls) => {
            // Check if user is in studentIds
            if (cls.studentIds && cls.studentIds.includes(user._id))
              return true;
            // Check if user is in students array
            if (cls.students && cls.students.some((s) => s._id === user._id))
              return true;
            return false;
          });

    // A pending session is not shown: its slot keeps the fixed time
    const day = matchDay(selectedDate, studentClasses, [...sessions, ...weekCancelledSessions], {
      hidePending: true,
    });

    studentClasses.forEach((cls) => {
      const teacherName =
        typeof cls.teacherId === "object" && cls.teacherId
          ? (cls.teacherId as any).fullName ||
            (cls.teacherId as any).name ||
            "Giáo viên"
          : "Giáo viên";

      day.slots.forEach((match) => {
        if (match.cls !== cls) return;
        const fields = slotFields(match);
        // BE record > "Nghỉ" > "Đang học" (approved session) > nothing.
        // Never an app-made "Vắng" (BE returns its automatic absences).
        const attendanceStatus = studentSlotStatus(
          {
            classId: cls._id,
            date: selectedDate,
            startTime: fields.startTime,
            endTime: fields.endTime,
            session: match.session,
          },
          attendance,
        );
        timetable.push({
          classId: cls._id,
          className: cls.name,
          subject: cls.subject || "Chưa xác định",
          teacherName,
          ...fields,
          isCancelledSlot: attendanceStatus === "cancelled",
          attendanceStatus,
        });
      });
    });

    // Sessions with their own row: makeup, exam, lesson moved out of its slot
    day.extras.forEach((session) => {
      if (String(session.status || "").toLowerCase() === "cancelled") return;
      const classId =
        typeof session.classId === "object"
          ? session.classId._id
          : session.classId;
      const cls = classes.find((c) => c._id === classId);
      const teacherName = cls
        ? typeof cls.teacherId === "object"
          ? (cls.teacherId as any).fullName ||
            (cls.teacherId as any).name ||
            "Giáo viên"
          : "Giáo viên"
        : "Giáo viên";
      timetable.push({
        classId: classId || "",
        className:
          (typeof session.classId === "object"
            ? (session.classId as any).name
            : cls?.name) || "Buổi học bất thường",
        subject: getSubjectLabel(
          (typeof session.classId === "object"
            ? (session.classId as any).subject
            : cls?.subject) || "",
        ),
        startTime: toHHMM(session.startTime),
        endTime: toHHMM(session.endTime),
        room: session.room,
        teacherName,
        isIrregular: true,
        sessionId: session._id,
        sessionType: session.type,
        attendanceStatus: studentSlotStatus(
          {
            classId: classId || "",
            date: selectedDate,
            startTime: toHHMM(session.startTime),
            endTime: toHHMM(session.endTime),
            session,
          },
          attendance,
        ),
      });
    });

    // Sort by start time
    timetable.sort((a, b) => a.startTime.localeCompare(b.startTime));
    return timetable;
  }, [
    classes,
    selectedDate,
    user,
    sessions,
    studentAttendanceRecords,
    weekCancelledSessions,
  ]);

  // Check if day has classes for student
  const studentHasClassesOnDate = useCallback(
    (date: Date) => {
      if (user?.role !== "student" && user?.role !== "parent") return false;
      if (hasExtraSessionOn(sessions, date, classes)) return true;

      const dayIndex = date.getDay();

      // For parent: use all classes (already filtered by selectedChild from API)
      // For student: filter by studentIds
      const studentClasses =
        user?.role === "parent"
          ? classes
          : classes.filter((cls) => {
              if (cls.studentIds && cls.studentIds.includes(user._id))
                return true;
              if (cls.students && cls.students.some((s) => s._id === user._id))
                return true;
              return false;
            });

      return studentClasses.some(
        (cls) =>
          cls.schedule &&
          cls.schedule.some((sch) => sch.dayOfWeek === dayIndex),
      );
    },
    [classes, user, sessions],
  );

  // Get class name from session
  const getClassName = (session: any) => {
    if (typeof session.classId === "object" && session.classId?.name) {
      return session.classId.name;
    }
    // Try to find in classes store
    if (typeof session.classId === "string") {
      const cls = classes.find((c) => c._id === session.classId);
      if (cls) return cls.name;
    }
    return "Chưa xác định";
  };

  // Get subject from session
  const getSubject = (session: any) => {
    if (typeof session.classId === "object" && session.classId?.subject) {
      return session.classId.subject;
    }
    // Try to find in classes store
    if (typeof session.classId === "string") {
      const cls = classes.find((c) => c._id === session.classId);
      if (cls && cls.subject) return cls.subject;
    }
    return session.subject || "";
  };

  // Format time from session
  const formatTime = (dateString: string) => {
    const date = new Date(dateString);
    return date.toLocaleTimeString("vi-VN", {
      hour: "2-digit",
      minute: "2-digit",
    });
  };

  // Navigate weeks
  const goToPreviousWeek = () => {
    setWeekOffset(weekOffset - 1);
    const newDate = new Date(selectedDate);
    newDate.setDate(newDate.getDate() - 7);
    setSelectedDate(newDate);
  };

  const goToNextWeek = () => {
    setWeekOffset(weekOffset + 1);
    const newDate = new Date(selectedDate);
    newDate.setDate(newDate.getDate() + 7);
    setSelectedDate(newDate);
  };

  // Format schedule for display
  const formatScheduleText = (schedule: any[]) => {
    if (!schedule || schedule.length === 0) return "Chưa có lịch";
    const dayNames = ["CN", "T2", "T3", "T4", "T5", "T6", "T7"];
    return schedule
      .map((s) => `${dayNames[s.dayOfWeek]} ${s.startTime}-${s.endTime}`)
      .join(", ");
  };

  // Handle class detail click
  const handleClassPress = (cls: any) => {
    setSelectedScheduleItem(null);
    setSelectedClassDetail(cls);
    setShowClassDetailModal(true);
  };

  const markingOf = (date: Date, item: TimetableItem) => lessonMarking(date, item, rules);

  // Handle attendance for teacher
  // State to track which date is being used for attendance
  const [attendanceDate, setAttendanceDate] = useState<Date>(selectedDate);

  // Saved on the phone for the open sheet, not sent yet
  const pendingSheet = useOfflineAttendanceStore((s) =>
    attendanceClassId && selectedScheduleItem
      ? s.findPending(attendanceClassId, attendanceDate, selectedScheduleItem.startTime)
      : undefined,
  );
  const sheetLeaves = useSheetLeaves(attendanceClassId, attendanceDate, {
    hide: () => setShowAttendanceModal(false),
    show: (leaves) => {
      if (leaves && selectedScheduleItem)
        for (const setRows of [setAttendanceRecords, setSavedRecords]) setRows((prev) => withLeaves(prev, leaves, selectedScheduleItem));
      setShowAttendanceModal(true);
    },
  });

  /** Students with what is saved; throws when that cannot be read and `mustLoad`. */
  const loadSheet = async (item: TimetableItem, date: Date, mustLoad: boolean) => {
    if (item.isSubstitute && item.sessionId) {
      // Requests and opening times come with the students
      const sheet = await sessionSheet(item.sessionId);
      sheetLeaves.setFailed(false);
      return { ...sheet, sure: true };
    }
    const students = classes.find((c) => c._id === item.classId)?.students || [];
    const [marked, leaves, marking] = await Promise.all([
      classSheetRows(students, item, date, teacherTimetable, mustLoad),
      sheetLeaves.loadLeaves(item.classId, date),
      item.sessionId ? sessionMarking(item.sessionId) : slotMarking(item, date),
    ]);
    return { rows: withLeaves(marked, leaves ?? [], item), marking, sure: !!leaves };
  };

  const handleOpenAttendance = async (
    item: TimetableItem,
    scheduleDate?: Date,
  ) => {
    const classData = classes.find((c) => c._id === item.classId);
    if (!classData && !item.isSubstitute) {
      Alert.alert("Lỗi", "Không tìm thấy thông tin lớp học");
      return;
    }

    // Use scheduleDate if provided (from week view), otherwise use selectedDate
    const dateForAttendance = scheduleDate || selectedDate;

    const counted = markingOf(dateForAttendance, item);
    const notOpen = (marking: Marking) => {
      if (stateOf(marking, new Date()) !== "not_open") return false;
      Alert.alert("Chưa đến giờ", `${markingText(marking, new Date())}.`);
      return true;
    };
    if (notOpen(counted)) return;
    const opening = ++openingSheet.current;
    let rows: SheetRow[];
    let said: Marking | null;
    let sure: boolean;
    try {
      ({ rows, marking: said, sure } = await loadSheet(item, dateForAttendance, stateOf(counted, new Date()) !== "open"));
    } catch (error) {
      if (opening === openingSheet.current)
        Alert.alert("Chưa mở được điểm danh", sheetErrorMessage(error));
      return;
    }
    if (opening !== openingSheet.current) return;
    // The server decides; the app's own count is for one that does not say
    const marking = said ?? counted;
    if (notOpen(marking)) return;
    if (rows.length === 0) {
      Alert.alert("Thông báo", "Lớp học này chưa có học sinh nào");
      return;
    }

    setAttendanceDate(dateForAttendance);
    setAttendanceClassId(item.classId);
    setSelectedScheduleItem(item);
    setAttendanceNote("");
    setSheetMarking({ marking, refused: false });

    // Attendance saved on the phone but not yet synced is newer than what the
    // server returned: show it so the teacher doesn't redo or overwrite it.
    const pending = useOfflineAttendanceStore
      .getState()
      .findPending(item.classId, dateForAttendance, item.startTime);
    const choices = pending?.records ?? [];
    setSavedRecords(rows);
    // Closed: every choice stays, beside what is saved
    setAttendanceRecords(withChoices(rows, choices, sure && stateOf(marking, new Date()) === "open"));
    if (pending?.note) setAttendanceNote(pending.note);

    setShowAttendanceModal(true);
  };

  // Once the week of the reminder is there. A sheet already open is left alone:
  // the other lesson opens when it is closed.
  useEffect(() => {
    if (!wanted || loadedWeek !== weekKey || localDateKey(selectedDate) !== wanted.date) return;
    const lesson = isTeacher ? findLesson(teacherTimetable, wanted) : null;
    if (showAttendanceModal) {
      if (lesson && localDateKey(attendanceDate) === wanted.date && selectedScheduleItem?.classId === lesson.classId && selectedScheduleItem.startTime === lesson.startTime)
        lessonOpened();
      return;
    }
    lessonOpened();
    if (!isTeacher) return;
    if (!lesson) Alert.alert("Không thấy buổi này", "Buổi học không còn trong lịch dạy của bạn.");
    else if (lesson.isCancelledSlot || lesson.sessionStatus === "cancelled")
      Alert.alert("Buổi này đã nghỉ", "Bạn không cần điểm danh.");
    else void handleOpenAttendance(lesson);
  }, [wanted, loadedWeek, weekKey, selectedDate, teacherTimetable, showAttendanceModal]);

  // Update attendance status for a student
  const updateAttendanceStatus = (
    studentId: string,
    status: "present" | "absent" | "late" | "excused" | null,
  ) => {
    setAttendanceRecords((prev) =>
      // Chosen by the teacher: no longer the server's automatic absence
      prev.map((r) => (r.studentId === studentId ? { ...r, status: statusWith(status, r.leave), auto: false } : r)),
    );
  };

  // Mark every student not marked yet as present (never overrides a student
  // already marked absent / late, nor one whose leave request waits).
  const markRemainingPresent = () => setAttendanceRecords(fillPresent);

  // Save attendance: warn first when some students are not marked, so a
  // teacher doesn't silently skip them (they'd get no record at all).
  const handleSaveAttendance = () => {
    if (!attendanceClassId || !selectedScheduleItem || isSavingAttendance) {
      return;
    }
    const unmarked = attendanceRecords.filter((r) => !r.status);
    if (unmarked.length === attendanceRecords.length) {
      Alert.alert(
        "Chưa điểm danh",
        'Bạn chưa đánh dấu học sinh nào. Chọn trạng thái cho từng em hoặc bấm "Tất cả có mặt".',
      );
      return;
    }
    if (unmarked.length === 0) {
      saveAttendance(attendanceRecords);
      return;
    }

    const { title, text, canMark } = unmarkedQuestion(attendanceRecords);
    Alert.alert(title, text, [
      { text: "Quay lại", style: "cancel" },
      {
        text: "Chỉ lưu các em đã chọn",
        onPress: () => saveAttendance(attendanceRecords),
      },
      ...(canMark
        ? [
            {
              text: "Đánh dấu có mặt rồi lưu",
              onPress: () => {
                const all = fillPresent(attendanceRecords);
                setAttendanceRecords(all);
                saveAttendance(all);
              },
            },
          ]
        : []),
    ]);
  };

  const saveAttendance = async (records: typeof attendanceRecords) => {
    if (!attendanceClassId || !selectedScheduleItem) return;

    setIsSavingAttendance(true);
    try {
      const payloadRecords = records
        .filter((record) => record.status)
        .map((record) => ({
          studentId: record.studentId,
          status: record.status!,
        }));

      // Saves now, or keeps it on the phone and resends automatically when the
      // connection is back. The server warns students/parents (?notify=1).
      const result = await submitOfflineAttendance({
        classId: attendanceClassId,
        className: selectedScheduleItem.className,
        date: toLocalNoonISO(attendanceDate),
        startTime: selectedScheduleItem.startTime,
        sessionId: selectedScheduleItem.sessionId,
        records: payloadRecords,
        note: attendanceNote || undefined,
      });

      if (result.result === "sent") {
        const skipped = result.skippedStudentIds.length;
        if (skipped > 0) {
          Alert.alert("Đã lưu điểm danh", `Lưu ý: ${skippedMessage(skipped)}`);
        } else {
          const excused = excusedText(records, result.excusedIds);
          showDone([`Đã lưu điểm danh ${selectedScheduleItem.className}`, excused].filter(Boolean).join(". "));
        }
      } else if (result.opensAt) {
        Alert.alert("Đã lưu trên máy", waitingText(result.opensAt));
      } else {
        Alert.alert(
          "Đã lưu trên máy",
          "Mạng đang yếu nên chưa gửi được. Điểm danh đã được lưu trên điện thoại và sẽ tự gửi khi có mạng trở lại.",
        );
      }
      setShowAttendanceModal(false);
    } catch (error: any) {
      const code = errorCode(error);
      if (isLockedRefusal(error) && (await showLocked(selectedScheduleItem))) return;
      if (code === EXCUSED_BY_LEAVE_ONLY) {
        const text = await askAgain(selectedScheduleItem, records);
        Alert.alert("Chưa lưu được điểm danh", text ?? attendanceErrorMessage(error));
        return;
      }
      console.error("Error saving attendance:", error);
      // Cancelled meanwhile: nothing to mark any more, and the schedule on screen is out of date
      const isCancelled = code === "SESSION_CANCELLED";
      const closeAndReload = () => {
        setShowAttendanceModal(false);
        void loadSchedule(true);
      };
      // Always a string (validation errors are string[]); 404 explained
      Alert.alert(
        "Chưa lưu được điểm danh",
        attendanceErrorMessage(error),
        isCancelled ? [{ text: "Tải lại lịch", onPress: closeAndReload }] : undefined,
      );
    } finally {
      setIsSavingAttendance(false);
    }
  };

  /** The lesson was closed meanwhile: what is saved, with the teacher's choices beside it. */
  const showLocked = async (item: TimetableItem) => {
    const sheet = await loadSheet(item, attendanceDate, true).catch(() => null);
    if (!sheet) return false;
    setSavedRecords(sheet.rows);
    const { windows } = sheet.marking ?? sheetMarking.marking;
    setSheetMarking({ marking: { windows, said: { state: "locked", at: new Date() } }, refused: true });
    return true;
  };

  /** Saved between the two windows: when it is sent, and that the app has to be open then. */
  const waitingText = (opensAt: string) => {
    const now = new Date();
    const closes = nextWindow(sheetMarking.marking, now)?.closesAt;
    const from = clockText(new Date(opensAt), now);
    return `Điểm danh đang tạm đóng, mở lại lúc ${from}. Lựa chọn của bạn đã lưu trên điện thoại và tự gửi khi mở lại. Bạn nhớ mở app ${closes && closes > now ? `trong khoảng ${from} đến ${clockText(closes, now)}` : "lúc đó"}.`;
  };

  /** "Có phép" refused: the students to mark again, the other choices kept. */
  const askAgain = async (item: TimetableItem, chosen: SheetRow[]) => {
    const sheet = await loadSheet(item, attendanceDate, true).catch(() => null);
    if (!sheet?.sure) return null;
    const next = withChoices(sheet.rows, chosen);
    setSavedRecords(sheet.rows);
    setAttendanceRecords(next);
    return excusedRefusedText(chosen, next);
  };

  // Render admin class card (list view)
  const renderAdminClassCard = (cls: any) => {
    const subject = getSubjectStyle(cls.subject || "");
    return (
      <TouchableOpacity
        key={cls._id}
        style={styles.adminClassCard}
        onPress={() => handleClassPress(cls)}
        activeOpacity={0.7}
      >
        <View
          style={[styles.adminClassIndicator, { backgroundColor: subject.color }]}
        />
        <View style={styles.adminClassContent}>
          <View style={styles.adminClassHeader}>
            <Text style={styles.adminClassName} numberOfLines={1}>
              {cls.name}
            </Text>
            <View
              style={[
                styles.statusBadge,
                { backgroundColor: subject.soft },
              ]}
            >
              <Text style={[styles.statusText, { color: subject.color }]}>
                {cls.schedule?.length || 0} buổi/tuần
              </Text>
            </View>
          </View>
          <Text style={styles.adminClassSubject} numberOfLines={1}>
            {cls.subject || "Chưa xác định"}
          </Text>
          <View style={styles.adminClassDetails}>
            <View style={styles.detailItem}>
              <Ionicons name="person-outline" size={12} color={colors.muted} />
              <Text style={styles.detailText} numberOfLines={1}>
                {cls.teacherName}
              </Text>
            </View>
            {cls.branchName && (
              <View style={styles.detailItem}>
                <Ionicons name="business-outline" size={12} color={colors.muted} />
                <Text style={styles.detailText} numberOfLines={1}>
                  {cls.branchName}
                </Text>
              </View>
            )}
          </View>
          <Text style={styles.schedulePreview} numberOfLines={1}>
            <Ionicons name="time-outline" size={11} color={colors.muted} />{" "}
            {formatScheduleText(cls.schedule)}
          </Text>
        </View>
        <Ionicons name="chevron-forward" size={20} color={colors.muted} />
      </TouchableOpacity>
    );
  };

  // Render admin timetable item (day view)
  const renderAdminTimetableItem = (item: TimetableItem, index: number) => {
    const subject = getSubjectStyle(item.subject);
    const tone = item.isIrregular ? tones[extraTone(item.sessionType)] : subject;
    return (
      <TouchableOpacity
        key={`${item.classId}-${index}`}
        style={styles.scheduleCard}
        onPress={() => {
          setSelectedScheduleItem(item);
          if (item.isIrregular) {
            setShowClassDetailModal(true);
          } else {
            const cls = adminClassList.find((c) => c._id === item.classId);
            if (cls) {
              setSelectedClassDetail(cls);
              setShowClassDetailModal(true);
            }
          }
        }}
        activeOpacity={0.7}
      >
        <View style={styles.timeColumn}>
          <View
            style={[styles.timeIndicator, { backgroundColor: subject.color }]}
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
              {item.isIrregular && item.sessionTitle
                ? item.sessionTitle
                : item.className}
            </Text>
            <View
              style={[
                styles.statusBadge,
                { backgroundColor: tone.soft },
              ]}
            >
              {item.isIrregular ? (
                <Ionicons
                  name={
                    item.sessionType === "exam" ? "document-text" : "refresh"
                  }
                  size={10}
                  color={tone.color}
                />
              ) : (
                <Ionicons name="repeat" size={10} color={tone.color} />
              )}
              <Text
                style={[
                  styles.statusText,
                  { color: tone.color },
                ]}
              >
                {item.isIrregular ? extraKind(item.sessionType) : "Cố định"}
              </Text>
            </View>
            <SessionStatusBadge
                status={item.sessionStatus}
                cancelledSlot={item.isCancelledSlot}
              />
          </View>
          <LeaveReason item={item} />
          <Text style={styles.subject} numberOfLines={1} ellipsizeMode="tail">
            {item.isIrregular && item.sessionTitle
              ? item.className
                ? `${item.className} – ${item.subject}`
                : item.subject
              : item.subject}
          </Text>
          <View style={styles.scheduleDetails}>
            <View style={styles.detailItem}>
              <Ionicons name="person-outline" size={12} color={colors.muted} />
              <Text style={styles.detailText} numberOfLines={1}>
                {item.teacherName}
              </Text>
            </View>
            {item.branchName && (
              <View style={styles.detailItem}>
                <Ionicons name="business-outline" size={12} color={colors.muted} />
                <Text style={styles.detailText} numberOfLines={1}>
                  {item.branchName}
                </Text>
              </View>
            )}
            {item.room && (
              <View style={styles.detailItem}>
                <Ionicons name="location-outline" size={12} color={colors.muted} />
                <Text style={styles.detailText} numberOfLines={1}>
                  {item.room}
                </Text>
              </View>
            )}
          </View>
        </View>
      </TouchableOpacity>
    );
  };

  // Get selected branch name for display
  const selectedBranchName =
    branches.find((b) => b._id === selectedBranch)?.name || "Tất cả chi nhánh";

  // Filtered classes for session form (by branch and subject)
  const sessionFormClasses = useMemo(() => {
    let result = classes;
    if (sessionForm.branchId) {
      result = result.filter((cls: any) => {
        const branchId =
          typeof cls.branchId === "string" ? cls.branchId : cls.branchId?._id;
        return branchId === sessionForm.branchId;
      });
    }
    return result;
  }, [classes, sessionForm.branchId]);

  // Teachers list for session form
  const sessionTeachers = useMemo(() => {
    return users.filter((u: any) => u.role === "teacher");
  }, [users]);

  // Reset session form
  const resetSessionForm = () => {
    setSessionForm({
      branchId: "",
      classId: "",
      teacherId: "",
      subject: "",
      title: "",
      room: "",
      date: new Date(),
      startTime: "08:00",
      endTime: "09:30",
      type: "makeup",
      note: "",
    });
    setActiveSessionPicker(null);
  };

  // Handle create session submit
  const handleCreateSession = async () => {
    if (!sessionForm.title.trim()) {
      Alert.alert("Lỗi", "Vui lòng nhập tiêu đề buổi học");
      return;
    }
    if (sessionForm.startTime >= sessionForm.endTime) {
      Alert.alert("Lỗi", "Giờ kết thúc phải sau giờ bắt đầu");
      return;
    }

    setIsCreatingSession(true);
    try {
      const dateStr = toLocalDateString(sessionForm.date);
      const startDateTime = new Date(`${dateStr}T${sessionForm.startTime}:00`);
      const endDateTime = new Date(`${dateStr}T${sessionForm.endTime}:00`);

      const created: any = await createNewSession({
        classId: sessionForm.classId || undefined,
        teacherId: sessionForm.teacherId || undefined,
        subject:
          classes.find((c: any) => c._id === sessionForm.classId)?.subject ||
          undefined,
        title: sessionForm.title || undefined,
        room: sessionForm.room || undefined,
        startTime: startDateTime.toISOString(),
        endTime: endDateTime.toISOString(),
        type: sessionForm.type,
        note: sessionForm.note || undefined,
      } as any);

      // Students and parents are told by the server once a make-up session
      // is approved (or created approved by an admin): no client call here.

      // Message follows the status the server gave the new session
      if (String(created?.status || "").toLowerCase() === "pending") {
        Alert.alert(
          "Đã tạo buổi học",
          "Buổi học bất thường đang ở trạng thái Chờ duyệt.",
        );
      } else {
        Alert.alert("Thành công", "Đã tạo buổi học");
      }
      setShowCreateSessionModal(false);
      resetSessionForm();
      // Refresh both classes and sessions so the new session appears in the calendar
      await loadSchedule();
    } catch (error: any) {
      Alert.alert("Chưa tạo được buổi học", sessionErrorMessage(error, "Không thể tạo buổi học"));
    } finally {
      setIsCreatingSession(false);
    }
  };

  // Admin "Nghỉ buổi này": BE cancels the slot and notifies students,
  // parents and the teacher. Force-refresh past the week cache.
  const handleSkipSlot = async (reason: string): Promise<boolean> => {
    const item = selectedScheduleItem;
    if (!item || item.isIrregular || skipReasonError(reason)) return false;
    try {
      setIsSlotBusy(true);
      await api.post(
        "/sessions/skip-occurrence",
        skipOccurrenceBody({
          classId: item.classId,
          date: selectedDate,
          startTime: item.startTime,
          reason,
        }),
      );
      setShowClassDetailModal(false);
      setSelectedScheduleItem(null);
      Alert.alert("Đã cho nghỉ buổi học", SKIP_NOTICE);
      await loadSchedule(true);
      return true;
    } catch (error: any) {
      Alert.alert(
        "Không cho nghỉ được",
        friendlyError(error, "Không cho nghỉ được buổi này"),
      );
      return false;
    } finally {
      setIsSlotBusy(false);
    }
  };

  // Admin "Khôi phục buổi": cancelled session back to approved.
  const handleRestoreSlot = () => {
    const id = selectedScheduleItem?.cancelledSessionId;
    if (!id) return;
    Alert.alert(
      "Khôi phục buổi học",
      "Buổi này sẽ học lại theo lịch cố định.",
      [
        { text: "Huỷ", style: "cancel" },
        {
          text: "Khôi phục",
          onPress: async () => {
            try {
              setIsSlotBusy(true);
              await api.patch(`/sessions/${id}`, RESTORE_BODY);
              setShowClassDetailModal(false);
              setSelectedScheduleItem(null);
              Alert.alert("Thành công", "Đã khôi phục buổi học");
              await loadSchedule(true);
            } catch (error: any) {
              Alert.alert(
                "Không khôi phục được",
                sessionErrorMessage(error, "Không khôi phục được buổi học"),
              );
              // Moved by someone else meanwhile: what is on screen is out of date
              if (["SESSION_MOVED", "SESSION_OLD_SLOT_RESTORED"].includes(errorCode(error) ?? "")) {
                setShowClassDetailModal(false);
                setSelectedScheduleItem(null);
                await loadSchedule(true);
              }
            } finally {
              setIsSlotBusy(false);
            }
          },
        },
      ],
    );
  };

  const handleDeleteIrregularSession = async () => {
    if (!selectedScheduleItem?.isIrregular || !selectedScheduleItem.sessionId) {
      return;
    }

    await confirmRemoveSession(selectedScheduleItem.sessionId, {
      name: `${selectedScheduleItem.className} · ${selectedScheduleItem.startTime}`,
      setBusy: setIsDeletingSession,
      onDone: async () => {
        setShowClassDetailModal(false);
        setSelectedScheduleItem(null);
        void loadArchived();
        await loadSchedule();
      },
    });
  };

  // Admin View
  if (isAdmin && showArchived) {
    return (
      <ArchivedSessionsView
        onClose={() => setShowArchived(false)}
        onRestored={() => void loadSchedule(true)}
      />
    );
  }

  if (isAdmin) {
    return (
      <SafeAreaView style={styles.container} edges={["left", "right"]}>
        {/* Admin Header with Filters */}
        <View style={styles.adminHeader}>
          <View style={styles.adminTitleRow}>
            <Text style={styles.adminTitle}>Lịch dạy học</Text>
            <View style={styles.viewModeToggle}>
              <TouchableOpacity
                style={[
                  styles.viewModeBtn,
                  viewMode === "day" && styles.viewModeBtnActive,
                ]}
                onPress={() => setViewMode("day")}
              >
                <Ionicons
                  name="calendar"
                  size={16}
                  color={viewMode === "day" ? colors.white : colors.muted}
                />
              </TouchableOpacity>
              <TouchableOpacity
                style={[
                  styles.viewModeBtn,
                  viewMode === "list" && styles.viewModeBtnActive,
                ]}
                onPress={() => setViewMode("list")}
              >
                <Ionicons
                  name="list"
                  size={16}
                  color={viewMode === "list" ? colors.white : colors.muted}
                />
              </TouchableOpacity>
            </View>
          </View>

          <ArchiveFilter archived={false} onChange={setShowArchived} />

          {/* Search Bar */}
          <View style={styles.searchContainer}>
            <Ionicons
              name="search"
              size={18}
              color={colors.muted}
              style={styles.searchIcon}
            />
            <TextInput
              style={styles.searchInput}
              placeholder="Tìm kiếm lớp học..."
              placeholderTextColor={colors.muted}
              value={searchQuery}
              onChangeText={setSearchQuery}
            />
            {searchQuery ? (
              <TouchableOpacity onPress={() => setSearchQuery("")} accessibilityRole="button" accessibilityLabel="Đóng">
                <Ionicons name="close-circle" size={18} color={colors.muted} />
              </TouchableOpacity>
            ) : null}
          </View>

          {/* Branch Filter */}
          <TouchableOpacity
            style={styles.filterPicker}
            onPress={() => setShowBranchPicker(true)}
          >
            <Ionicons name="business-outline" size={16} color={colors.muted} />
            <Text style={styles.filterPickerText} numberOfLines={1}>
              {selectedBranchName}
            </Text>
            <Ionicons name="chevron-down" size={16} color={colors.muted} />
          </TouchableOpacity>
        </View>

        {/* Week Calendar - only for day view */}
        {viewMode === "day" && (
          <View style={styles.calendarContainer}>
            <View style={styles.weekHeader}>
              <TouchableOpacity
                style={styles.weekNavButton}
                onPress={goToPreviousWeek}
                accessibilityRole="button"
                accessibilityLabel="Tuần trước"
              >
                <Ionicons name="chevron-back" size={20} color={colors.muted} />
              </TouchableOpacity>
              <Text style={styles.weekTitle}>
                {weekTitle(currentWeekStart)}
              </Text>
              <TouchableOpacity
                style={styles.weekNavButton}
                onPress={goToNextWeek} accessibilityRole="button" accessibilityLabel="Tuần sau"
              >
                <Ionicons name="chevron-forward" size={20} color={colors.muted} />
              </TouchableOpacity>
            </View>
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
                    onPress={() => setSelectedDate(date)}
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
                    {hasStaffLessonOn(adminClassList, extraWeekSessions, date) && (
                      <LessonDot selected={selected} today={today} />
                    )}
                  </TouchableOpacity>
                );
              })}
            </View>
          </View>
        )}

        {/* Selected Date Header - only for day view */}
        {viewMode === "day" && (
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
                {adminTimetable.length} lớp học
              </Text>
            </View>
          </View>
        )}

        {/* Stats for list view */}
        {viewMode === "list" && (
          <View style={styles.adminStats}>
            <View style={styles.statCard}>
              <View
                style={[styles.statIcon, { backgroundColor: tones.brand.soft }]}
              >
                <Ionicons name="school" size={18} color={tones.brand.color} />
              </View>
              <Text style={styles.statValue}>{adminClassList.length}</Text>
              <Text style={styles.statLabel}>Lớp học</Text>
            </View>
            <View style={styles.statCard}>
              <View
                style={[styles.statIcon, { backgroundColor: tones.green.soft }]}
              >
                <Ionicons name="person" size={18} color={tones.green.color} />
              </View>
              <Text style={styles.statValue}>
                {users.filter((u) => u.role === "teacher").length}
              </Text>
              <Text style={styles.statLabel}>Giáo viên</Text>
            </View>
            <View style={styles.statCard}>
              <View
                style={[styles.statIcon, { backgroundColor: tones.violet.soft }]}
              >
                <Ionicons name="business" size={18} color={tones.violet.color} />
              </View>
              <Text style={styles.statValue}>{branches.length}</Text>
              <Text style={styles.statLabel}>Chi nhánh</Text>
            </View>
          </View>
        )}

        {/* Content */}
        <ScrollView
          style={styles.scheduleList}
          contentContainerStyle={[
            styles.scheduleContent,
            { paddingBottom: 100 },
          ]}
          refreshControl={
            <RefreshControl refreshing={isLoading} onRefresh={onRefresh} />
          }
          showsVerticalScrollIndicator={false}
        >
          {viewMode === "day" ? (
            // Day View - show timetable for selected day
            adminTimetable.length === 0 ? (
              <View style={styles.emptyContainer}>
                <View style={styles.emptyIconBg}>
                  <Ionicons name="calendar-outline" size={48} color={colors.muted} />
                </View>
                <Text style={styles.emptyTitle}>Không có lịch dạy</Text>
                <Text style={styles.emptyText}>
                  Không có lớp học nào trong ngày này
                </Text>
                <TouchableOpacity
                  style={{
                    marginTop: 16,
                    flexDirection: "row",
                    alignItems: "center",
                    gap: 6,
                    backgroundColor: colors.brandSoft,
                    paddingHorizontal: 16,
                    paddingVertical: 10,
                    borderRadius: 10,
                  }}
                  onPress={() => {
                    resetSessionForm();
                    fetchClasses();
                    setShowCreateSessionModal(true);
                  }}
                >
                  <Ionicons
                    name="add-circle-outline"
                    size={18}
                    color={colors.brandDark}
                  />
                  <Text
                    style={{
                      color: colors.brandDark,
                      fontWeight: "600",
                      fontSize: 14,
                    }}
                  >
                    Thêm buổi học bất thường
                  </Text>
                </TouchableOpacity>
              </View>
            ) : (
              adminTimetable.map((item, index) =>
                renderAdminTimetableItem(item, index),
              )
            )
          ) : // List View - show all classes
          adminClassList.length === 0 ? (
            <View style={styles.emptyContainer}>
              <View style={styles.emptyIconBg}>
                <Ionicons name="school-outline" size={48} color={colors.muted} />
              </View>
              <Text style={styles.emptyTitle}>Không có lớp học</Text>
              <Text style={styles.emptyText}>
                Chưa có lớp học nào trong hệ thống
              </Text>
            </View>
          ) : (
            adminClassList.map((cls) => renderAdminClassCard(cls))
          )}
        </ScrollView>

        {/* Branch Picker Modal */}
        <BranchPickerModal
          visible={showBranchPicker}
          onClose={() => setShowBranchPicker(false)}
          branches={branches}
          selectedBranchId={selectedBranch}
          onSelect={setSelectedBranch}
        />

        {/* Class Detail Modal */}
        <ClassDetailModal
          visible={showClassDetailModal}
          onClose={() => setShowClassDetailModal(false)}
          item={selectedScheduleItem}
          classDetail={selectedClassDetail}
          isAdmin={isAdmin}
          deleting={isDeletingSession}
          onDeleteSession={handleDeleteIrregularSession}
          canSkip={canSkipSlot(isAdmin, selectedScheduleItem, selectedDate)}
          canRestore={canRestoreSlot(isAdmin, selectedScheduleItem, selectedDate)}
          slotBusy={isSlotBusy}
          onSkip={handleSkipSlot}
          onRestore={handleRestoreSlot}
        />

        {/* FAB - Add Irregular Session */}
        <TouchableOpacity
          style={styles.fab}
          onPress={() => {
            resetSessionForm();
            fetchClasses(); // ensure fresh class data before opening modal
            setShowCreateSessionModal(true);
          }}
          activeOpacity={0.8}
          accessibilityRole="button"
          accessibilityLabel="Thêm buổi học bất thường"
        >
          <LinearGradient
            colors={[colors.brand, colors.brandDark]}
            style={styles.fabGradient}
          >
            <Ionicons name="add" size={28} color={colors.white} />
          </LinearGradient>
        </TouchableOpacity>

        {/* Create Session Modal */}
        <CreateSessionModal
          classes={classes}
          branches={branches}
          users={users}
          showCreateSessionModal={showCreateSessionModal}
          setShowCreateSessionModal={setShowCreateSessionModal}
          sessionForm={sessionForm}
          setSessionForm={setSessionForm}
          showSessionDatePicker={showSessionDatePicker}
          setShowSessionDatePicker={setShowSessionDatePicker}
          showSessionStartTimePicker={showSessionStartTimePicker}
          setShowSessionStartTimePicker={setShowSessionStartTimePicker}
          showSessionEndTimePicker={showSessionEndTimePicker}
          setShowSessionEndTimePicker={setShowSessionEndTimePicker}
          activeSessionPicker={activeSessionPicker}
          setActiveSessionPicker={setActiveSessionPicker}
          isCreatingSession={isCreatingSession}
          sessionFormClasses={sessionFormClasses}
          sessionTeachers={sessionTeachers}
          handleCreateSession={handleCreateSession}
        />
      </SafeAreaView>
    );
  }
  if (isTeacher) {
    return (
      <TeacherScheduleView
        weekStart={currentWeekStart}
        weekDates={weekDates}
        selectedDate={selectedDate}
        onSelectDate={setSelectedDate}
        onPrevWeek={goToPreviousWeek}
        onNextWeek={goToNextWeek}
        isSelected={isSelected}
        isToday={isToday}
        formatDate={formatDate}
        timetable={teacherTimetable}
        hasLessonOn={(date) => hasStaffLessonOn(teacherClasses, extraWeekSessions, date)}
        classes={classes}
        markingOf={markingOf}
        onOpenAttendance={handleOpenAttendance}
        refreshing={isLoading}
        onRefresh={onRefresh}
      >
        {/* Teacher Attendance Modal */}
        <AttendanceModal
          visible={showAttendanceModal}
          onClose={() => setShowAttendanceModal(false)}
          item={selectedScheduleItem}
          date={attendanceDate}
          records={attendanceRecords}
          saved={savedRecords}
          {...sheetMarking}
          kept={isKept(pendingSheet, attendanceRecords, attendanceNote)}
          note={attendanceNote}
          onChangeNote={setAttendanceNote}
          onSetStatus={updateAttendanceStatus}
          onMarkRemainingPresent={markRemainingPresent}
          onSave={handleSaveAttendance}
          saving={isSavingAttendance}
          leavesFailed={sheetLeaves.failed}
          onOpenLeave={sheetLeaves.openLeave}
        />
      </TeacherScheduleView>
    );
  }

  // Student View (original)
  return (
    <StudentScheduleView
      isParent={user?.role === "parent"}
      studentId={user?.role === "parent" ? selectedChild?._id : user?._id}
      weekStart={currentWeekStart}
      weekDates={weekDates}
      selectedDate={selectedDate}
      onSelectDate={setSelectedDate}
      onPrevWeek={goToPreviousWeek}
      onNextWeek={goToNextWeek}
      isSelected={isSelected}
      isToday={isToday}
      formatDate={formatDate}
      hasClassesOnDate={studentHasClassesOnDate}
      timetable={studentTimetable}
      refreshing={isLoading}
      onRefresh={onRefresh}
    />
  );
}
