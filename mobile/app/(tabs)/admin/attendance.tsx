import { useEffect, useState, useMemo, useRef } from "react";
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  TouchableOpacity,
  RefreshControl,
  FlatList,
  ActivityIndicator,
  Modal,
  TextInput,
  Platform,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { Ionicons } from "@expo/vector-icons";
import { IconText } from "@/components/ui/IconText";
import DateTimePicker, {
  DateTimePickerEvent,
} from "@react-native-community/datetimepicker";
import { router } from "expo-router";
import api from "@/lib/api";
import { formatTimeRangeVN, formatWeekdayDateVN } from "@/lib/format/date";
import {
  AlertsData,
  alertsFailure,
  casesText,
  ClassSummary,
  NO_CASES,
  countForClass,
  fetchAlerts,
  fetchClassSummary,
  RATE_COLORS,
  rateBand,
  rateText,
  ruleText,
  SUMMARY_LIMIT,
} from "@/lib/attendance/alerts";
import {
  useClassesStore,
  useAttendanceStore,
  useBranchesStore,
} from "@/lib/stores";
import type { Session as StoreSession } from "@/lib/stores/sessions-store";
import {
  dayRange,
  scheduleParams,
  sessionClassId,
  sessionClassName,
  sessionStatusOf,
  sessionTeacherName,
  shiftDateKey,
  toDateKey,
  weekLabel,
  weekRange,
} from "@/lib/attendance/admin-sessions";
import { AttendanceRecord as StoreAttendanceRecord } from "@/lib/stores/attendance-store";
import { Class as StoreClass } from "@/lib/stores/classes-store";
import { colors } from "@/lib/theme/colors";

const attendanceStatusConfig = {
  present: {
    label: "Có mặt",
    color: colors.green,
    bg: colors.greenSoft,
    icon: "checkmark-circle",
  },
  absent: {
    label: "Vắng",
    color: colors.red,
    bg: colors.redSoft,
    icon: "close-circle",
  },
  late: { label: "Đi muộn", color: colors.amber, bg: colors.amberSoft, icon: "time" },
  excused: {
    label: "Có phép",
    color: colors.brandDark,
    bg: colors.brandSoft,
    icon: "document-text",
  },
};

// View mode: 'classes' for class list view like web, 'sessions' for session-based view
type ViewMode = "classes" | "sessions";

/** "Cảnh báo vắng" card (GET /attendance/alerts, limit 1: only total and byClass are used). */
type AlertCardState =
  | { status: "loading" }
  | { status: "ready"; data: AlertsData }
  | { status: "unavailable" }
  | { status: "error"; offline: boolean };

/** 30-day rate per class (GET /attendance/class-summary). */
type SummaryStatus = "loading" | "ready" | "error" | "unavailable";

export default function AdminAttendanceScreen() {
  const { classes, fetchClasses } = useClassesStore();
  const { branches, fetchBranches } = useBranchesStore();
  const { fetchSessionAttendance } = useAttendanceStore();

  const [isRefreshing, setIsRefreshing] = useState(false);
  const [selectedBranch, setSelectedBranch] = useState<string | null>(null);
  const [searchQuery, setSearchQuery] = useState("");
  const [selectedDate, setSelectedDate] = useState(() => {
    const t = new Date();
    return `${t.getFullYear()}-${String(t.getMonth() + 1).padStart(2, "0")}-${String(t.getDate()).padStart(2, "0")}`;
  });
  const [showDatePicker, setShowDatePicker] = useState(false);
  const [viewMode, setViewMode] = useState<ViewMode>("classes");

  // Session-based states: one week (containing selectedDate) from
  // GET /sessions/schedule, kept here so the schedule tab's store is untouched.
  const week = useMemo(() => weekRange(selectedDate), [selectedDate]);
  const [sessions, setSessions] = useState<StoreSession[]>([]);
  const [sessionsLoading, setSessionsLoading] = useState(false);
  const [sessionsError, setSessionsError] = useState<string | null>(null);
  const sessionsRequest = useRef(0);
  const [selectedSessionFilter, setSelectedSessionFilter] = useState<
    string | null
  >(null);
  const [selectedSession, setSelectedSession] = useState<StoreSession | null>(
    null,
  );
  const [sessionAttendance, setSessionAttendance] = useState<
    StoreAttendanceRecord[]
  >([]);

  // Class detail modal
  const [selectedClassDetail, setSelectedClassDetail] =
    useState<StoreClass | null>(null);
  const [isDetailVisible, setIsDetailVisible] = useState(false);
  const [isLoadingAttendance, setIsLoadingAttendance] = useState(false);
  const [classAttendanceData, setClassAttendanceData] = useState<
    StoreAttendanceRecord[]
  >([]);
  const [classUnrecorded, setClassUnrecorded] = useState(0);
  const [classAttendanceError, setClassAttendanceError] = useState<
    string | null
  >(null);

  // Stats
  const [stats, setStats] = useState({
    totalClasses: 0,
    totalStudents: 0,
  });
  // Today's real attendance rate, summed over today's classes (null = no
  // attendance recorded today yet, or it could not be loaded).
  const [todayRate, setTodayRate] = useState<number | null>(null);
  const [todayRecorded, setTodayRecorded] = useState(0);
  const [todayRateFailed, setTodayRateFailed] = useState(false);

  const [alertState, setAlertState] = useState<AlertCardState>({
    status: "loading",
  });
  const [summaryStatus, setSummaryStatus] = useState<SummaryStatus>("loading");
  const [summary, setSummary] = useState<Map<string, ClassSummary>>(
    () => new Map(),
  );
  const insightsRequest = useRef(0);

  useEffect(() => {
    loadData();
  }, []);

  // Alerts and 30-day rates follow the branch chip ("Tất cả" = no branchId).
  const loadInsights = async (branchId: string | null) => {
    const req = ++insightsRequest.current;
    setAlertState({ status: "loading" });
    setSummaryStatus("loading");
    const [alerts, rates] = await Promise.allSettled([
      fetchAlerts({ branchId, limit: SUMMARY_LIMIT }),
      fetchClassSummary({ branchId }),
    ]);
    if (req !== insightsRequest.current) return;

    if (alerts.status === "fulfilled") {
      setAlertState({ status: "ready", data: alerts.value });
    } else {
      const f = alertsFailure(alerts.reason, false, "");
      setAlertState(
        f.kind === "unavailable"
          ? { status: "unavailable" }
          : { status: "error", offline: f.kind === "error" && f.offline },
      );
    }

    if (rates.status === "fulfilled") {
      setSummary(rates.value);
      setSummaryStatus("ready");
    } else {
      const f = alertsFailure(rates.reason, false, "");
      setSummaryStatus(f.kind === "unavailable" ? "unavailable" : "error");
    }
  };

  useEffect(() => {
    loadInsights(selectedBranch);
  }, [selectedBranch]);

  const openAlerts = (classId?: string) => {
    const params: Record<string, string> = {};
    if (selectedBranch) params.branchId = selectedBranch;
    if (classId) params.classId = classId;
    router.push({ pathname: "/attendance/alerts", params } as any);
  };

  const loadData = async () => {
    await Promise.all([fetchClasses(), fetchBranches()]);
    calculateStats();
    await loadTodayRate();
  };

  /** Sessions of the selected week (GET /sessions/schedule, populated). */
  const loadWeekSessions = async () => {
    const req = ++sessionsRequest.current;
    setSessionsLoading(true);
    setSessionsError(null);
    try {
      const res = await api.get("/sessions/schedule", {
        params: scheduleParams(week),
      });
      if (req !== sessionsRequest.current) return;
      setSessions(Array.isArray(res.data) ? res.data : []);
    } catch (error) {
      if (req !== sessionsRequest.current) return;
      console.warn("[attendance] schedule failed", (error as any)?.message);
      setSessions([]);
      setSessionsError("Không tải được buổi học. Kéo xuống để thử lại.");
    } finally {
      if (req === sessionsRequest.current) setSessionsLoading(false);
    }
  };

  useEffect(() => {
    if (viewMode === "sessions") loadWeekSessions();
  }, [viewMode, week]);

  const loadTodayRate = async () => {
    const today = toDateKey(new Date());
    const classIds = new Set<string>();
    let todaySessions: StoreSession[] = [];
    try {
      const res = await api.get("/sessions/schedule", {
        params: scheduleParams(dayRange(today)),
      });
      todaySessions = Array.isArray(res.data) ? res.data : [];
    } catch (error) {
      console.warn("[attendance] today schedule failed", (error as any)?.message);
      setTodayRecorded(0);
      setTodayRateFailed(true);
      setTodayRate(null);
      return;
    }
    for (const s of todaySessions) {
      if ((s as any).status === "cancelled") continue;
      const id = sessionClassId(s as any);
      if (id) classIds.add(id);
    }
    const results = await Promise.allSettled(
      [...classIds].map((classId) =>
        api.get("/attendance/by-class-date", { params: { classId, date: today } }),
      ),
    );
    let attended = 0;
    let total = 0;
    let failed = false;
    for (const r of results) {
      if (r.status !== "fulfilled") {
        failed = true;
        continue;
      }
      const records = Array.isArray(r.value.data) ? r.value.data : [];
      for (const rec of records) {
        total += 1;
        if (rec?.status === "present" || rec?.status === "late") attended += 1;
      }
    }
    setTodayRecorded(total);
    setTodayRateFailed(failed && total === 0);
    setTodayRate(total > 0 ? Math.round((attended / total) * 100) : null);
  };

  const calculateStats = () => {
    const totalStudents = classes.reduce(
      (acc, c) => acc + (c.students?.length || c.studentIds?.length || 0),
      0,
    );
    setStats({
      totalClasses: classes.length,
      totalStudents,
    });
  };

  const todayRateText = todayRate === null ? "—" : `${todayRate}%`;
  const todayRateSubtitle =
    todayRate !== null
      ? `Tỷ lệ có mặt hôm nay · ${todayRecorded} lượt điểm danh`
      : todayRateFailed
        ? "Không tải được điểm danh hôm nay"
        : "Hôm nay chưa có điểm danh";

  useEffect(() => {
    calculateStats();
  }, [classes]);

  const onRefresh = async () => {
    setIsRefreshing(true);
    await Promise.all([
      loadData(),
      loadInsights(selectedBranch),
      viewMode === "sessions" ? loadWeekSessions() : Promise.resolve(),
    ]);
    setIsRefreshing(false);
  };

  // Filter classes by branch and search
  const filteredClasses = useMemo(() => {
    let result = classes;

    if (selectedBranch) {
      result = result.filter(
        (c) =>
          c.branchId === selectedBranch || c.branch?._id === selectedBranch,
      );
    }

    if (searchQuery.trim()) {
      const query = searchQuery.toLowerCase();
      result = result.filter(
        (c) =>
          c.name?.toLowerCase().includes(query) ||
          (c.teacher?.fullName ?? c.teacher?.name)
            ?.toLowerCase()
            .includes(query),
      );
    }

    return result;
  }, [classes, selectedBranch, searchQuery]);

  const filteredSessions = selectedSessionFilter
    ? sessions.filter((s) => sessionClassId(s as any) === selectedSessionFilter)
    : sessions;

  // Get attendance stats for a class
  const getClassAttendanceStats = (classData: StoreClass) => {
    const totalStudents =
      classData.students?.length || classData.studentIds?.length || 0;
    const item = summary.get(classData._id);
    const atRisk =
      alertState.status === "ready"
        ? countForClass(alertState.data.byClass, classData._id)
        : 0;
    return { totalStudents, summaryItem: item, atRisk };
  };

  const renderAlertCard = () => {
    if (alertState.status === "unavailable") return null;

    if (alertState.status === "loading") {
      return (
        <View
          style={[styles.alertCard, styles.alertCardNeutral]}
          accessibilityLabel="Đang tải cảnh báo vắng"
        >
          <View style={[styles.skeletonLine, { width: "45%" }]} />
          <View style={[styles.skeletonLine, { width: "75%" }]} />
        </View>
      );
    }

    if (alertState.status === "error") {
      return (
        <View style={[styles.alertCard, styles.alertCardNeutral]}>
          <View style={styles.alertCardRow}>
            <Ionicons name="warning-outline" size={20} color={colors.muted} />
            <Text style={[styles.alertCardTitle, { color: colors.muted }]}>
              Cảnh báo vắng
            </Text>
            <Text style={[styles.alertCardCount, { color: colors.muted }]}>—</Text>
          </View>
          <View style={styles.alertCardRow}>
            <Text style={[styles.alertCardSub, { flex: 1 }]}>
              {alertState.offline
                ? "Không có kết nối mạng"
                : "Chưa tải được cảnh báo vắng"}
            </Text>
            {!alertState.offline && (
              <TouchableOpacity
                onPress={() => loadInsights(selectedBranch)}
                accessibilityRole="button"
              >
                <Text style={styles.alertCardRetry}>Thử lại</Text>
              </TouchableOpacity>
            )}
          </View>
        </View>
      );
    }

    const { data } = alertState;
    if (data.total === 0) {
      return (
        <View style={[styles.alertCard, styles.alertCardGood]}>
          <View style={styles.alertCardRow}>
            <Ionicons name="checkmark-circle" size={20} color={colors.green} />
            <Text style={[styles.alertCardTitle, { color: colors.green }]}>
              {NO_CASES}
            </Text>
          </View>
          <Text style={[styles.alertCardSub, { color: colors.green }]}>
            {ruleText(data)}
          </Text>
        </View>
      );
    }

    return (
      <TouchableOpacity
        style={[styles.alertCard, styles.alertCardWarn]}
        onPress={() => openAlerts()}
        activeOpacity={0.7}
        accessibilityRole="button"
        accessibilityLabel={`Cảnh báo vắng: ${casesText(data.total)} cần chú ý. Mở danh sách`}
      >
        <View style={styles.alertCardRow}>
          <Ionicons name="warning" size={20} color={colors.amber} />
          <Text style={styles.alertCardTitle}>Cảnh báo vắng</Text>
          <Text style={styles.alertCardCount}>{casesText(data.total)}</Text>
          <Ionicons name="chevron-forward" size={18} color={colors.amber} />
        </View>
        <Text style={styles.alertCardSub}>{ruleText(data)}</Text>
      </TouchableOpacity>
    );
  };

  // Handle view class detail
  const handleViewClassDetail = async (classData: StoreClass) => {
    setSelectedClassDetail(classData);
    setIsDetailVisible(true);
    setIsLoadingAttendance(true);

    setClassAttendanceError(null);
    setClassUnrecorded(0);
    setClassAttendanceData([]);
    try {
      // Use the dedicated endpoint that finds sessions + attendance for the class on the given day
      const attendanceRes = await api.get("/attendance/by-class-date", {
        params: { classId: classData._id, date: selectedDate },
      });
      const attendanceRecords: StoreAttendanceRecord[] = Array.isArray(
        attendanceRes.data,
      )
        ? attendanceRes.data
        : [];

      // Only real records. Students without a record are counted, not shown
      // as absent: the day may have no session, be in the future, or not be
      // marked yet (the server records absences for past sessions itself).
      const recordedIds = new Set(
        attendanceRecords.map((r) =>
          String(
            typeof r.studentId === "object" ? r.studentId._id : r.studentId,
          ),
        ),
      );
      const roster = classData.students?.length
        ? classData.students.map((s) => String(s._id))
        : (classData.studentIds || []).map((id) => String(id));
      setClassUnrecorded(roster.filter((id) => !recordedIds.has(id)).length);
      setClassAttendanceData(attendanceRecords);
    } catch (error) {
      console.warn("[attendance] by-class-date failed", (error as any)?.message);
      setClassAttendanceError("Không tải được điểm danh. Kéo xuống để thử lại.");
    } finally {
      setIsLoadingAttendance(false);
    }
  };

  const handleViewSessionAttendance = async (session: StoreSession) => {
    setSelectedSession(session);
    setIsDetailVisible(true);
    setIsLoadingAttendance(true);

    try {
      // The server already adds automatic absences, only for approved
      // sessions that have ended; show its list as is.
      const attendance = await fetchSessionAttendance(session._id);
      setSessionAttendance(attendance || []);
    } catch (error) {
      console.error("Error fetching attendance:", error);
      setSessionAttendance([]);
    } finally {
      setIsLoadingAttendance(false);
    }
  };

  // Helper to get student name
  const getStudentName = (record: StoreAttendanceRecord): string => {
    if (
      typeof record.studentId === "object" &&
      (record.studentId?.fullName || record.studentId?.name)
    ) {
      return record.studentId.fullName || record.studentId.name || "Học sinh";
    }
    return "Học sinh";
  };

  const getClassName = (session: StoreSession): string =>
    sessionClassName(session as any);

  const getTeacherName = (session: StoreSession): string | null =>
    sessionTeacherName(session as any);

  // Helper to get branch name
  const getBranchName = (classData: StoreClass): string => {
    if (typeof classData.branch === "object" && classData.branch?.name) {
      return classData.branch.name;
    }
    const branch = branches.find((b) => b._id === classData.branchId);
    return branch?.name || "Chưa xác định";
  };

  // Helper to get teacher name from class
  const getClassTeacherName = (classData: StoreClass): string => {
    if (
      typeof classData.teacher === "object" &&
      (classData.teacher?.fullName || classData.teacher?.name)
    ) {
      return (
        classData.teacher.fullName || classData.teacher.name || "Chưa phân công"
      );
    }
    return "Chưa phân công";
  };

  // Render class card (new web-like view)
  const renderClassCard = ({ item: classData }: { item: StoreClass }) => {
    const stats = getClassAttendanceStats(classData);

    return (
      <TouchableOpacity
        style={styles.classCard}
        onPress={() => handleViewClassDetail(classData)}
        activeOpacity={0.7}
      >
        <View style={styles.classCardContent}>
          <View style={styles.classCardLeft}>
            <View style={[styles.classCardIcon, { backgroundColor: colors.brand }]}>
              <Ionicons name="people" size={20} color={colors.white} />
            </View>

            <View style={styles.classCardInfo}>
              <Text style={styles.classCardName}>{classData.name}</Text>
              <Text style={styles.classCardTeacher}>
                GV: {getClassTeacherName(classData)} •{" "}
                {getBranchName(classData)}
              </Text>
            </View>
          </View>

          <View style={styles.classCardStats}>
            <View style={styles.statItem}>
              <Text style={styles.statItemLabel}>HS</Text>
              <Text style={styles.statItemValue}>{stats.totalStudents}</Text>
            </View>
            {summaryStatus === "unavailable" ? (
              <View style={styles.statItem}>
                <Text style={styles.statItemLabel}>Điểm danh</Text>
                <Text
                  style={[
                    styles.statItemValue,
                    { color: colors.muted, fontSize: 11 },
                  ]}
                >
                  Chọn để xem
                </Text>
              </View>
            ) : (
              <View style={styles.statItem}>
                <Text style={styles.statItemLabel}>Có mặt 30 ngày</Text>
                <Text
                  style={[
                    styles.statItemValue,
                    {
                      color:
                        RATE_COLORS[rateBand(stats.summaryItem?.rate ?? null)],
                    },
                  ]}
                >
                  {summaryStatus === "loading"
                    ? "…"
                    : rateText(stats.summaryItem?.rate ?? null)}
                </Text>
                {summaryStatus === "ready" &&
                  stats.summaryItem &&
                  stats.summaryItem.rate === null && (
                    <Text style={styles.noRateText}>
                      Chưa có buổi điểm danh
                    </Text>
                  )}
              </View>
            )}
          </View>
          {typeof stats.summaryItem?.rate === "number" &&
            summaryStatus === "ready" && (
              <View
                style={styles.rateTrack}
                accessibilityLabel={`Có mặt 30 ngày ${stats.summaryItem.rate}%`}
              >
                <View
                  style={[
                    styles.rateFill,
                    {
                      width: `${Math.max(0, Math.min(100, stats.summaryItem.rate))}%`,
                      backgroundColor:
                        RATE_COLORS[rateBand(stats.summaryItem.rate)],
                    },
                  ]}
                />
              </View>
            )}
        </View>

        <View style={styles.classCardFooter}>
          {stats.atRisk > 0 && (
            <TouchableOpacity
              style={styles.riskPill}
              onPress={() => openAlerts(classData._id)}
              accessibilityRole="button"
              accessibilityLabel={`${stats.atRisk} học sinh nguy cơ vắng. Mở danh sách`}
            >
              <Ionicons name="warning" size={14} color={colors.amber} />
              <Text style={styles.riskPillText}>
                {stats.atRisk} HS nguy cơ
              </Text>
            </TouchableOpacity>
          )}
          <TouchableOpacity
            style={styles.viewDetailButton}
            onPress={() => handleViewClassDetail(classData)}
          >
            <Ionicons name="eye-outline" size={16} color={colors.brandDark} />
            <Text style={styles.viewDetailText}>Xem chi tiết</Text>
            <Ionicons name="chevron-forward" size={16} color={colors.line} />
          </TouchableOpacity>
        </View>
      </TouchableOpacity>
    );
  };

  const renderSessionCard = ({ item: session }: { item: StoreSession }) => {
    const statusView = sessionStatusOf(session);
    return (
    <TouchableOpacity
      style={styles.sessionCard}
      onPress={() => handleViewSessionAttendance(session)}
      activeOpacity={0.7}
    >
      <View style={styles.sessionHeader}>
        <View style={[styles.sessionIcon, { backgroundColor: statusView.color }]}>
          <Ionicons name="calendar" size={20} color={colors.white} />
        </View>

        <View style={styles.sessionInfo}>
          <Text style={styles.sessionClass}>{getClassName(session)}</Text>
          <Text style={styles.sessionDate}>{formatWeekdayDateVN(session.startTime)}</Text>
          <Text style={styles.sessionTime}>
            {formatTimeRangeVN(session.startTime, session.endTime)}
          </Text>
        </View>

        <View style={styles.sessionRight}>
          <View
            style={[
              styles.statusBadge,
              { backgroundColor: statusView.bg },
            ]}
          >
            <Text style={[styles.statusText, { color: statusView.color }]}>
              {statusView.label}
            </Text>
          </View>
          <Ionicons name="chevron-forward" size={20} color={colors.line} />
        </View>
      </View>

      {getTeacherName(session) && (
        <View style={styles.sessionFooter}>
          <Ionicons name="person-outline" size={14} color={colors.muted} />
          <Text style={styles.teacherText}>GV: {getTeacherName(session)}</Text>
        </View>
      )}
    </TouchableOpacity>
    );
  };

  const renderAttendanceItem = ({
    item: record,
  }: {
    item: StoreAttendanceRecord;
  }) => {
    const status =
      attendanceStatusConfig[
        record.status as keyof typeof attendanceStatusConfig
      ] || attendanceStatusConfig.absent;

    return (
      <View style={styles.attendanceItem}>
        <View style={styles.attendanceLeft}>
          <View
            style={[styles.attendanceAvatar, { backgroundColor: status.bg }]}
          >
            <Text
              style={[styles.attendanceAvatarText, { color: status.color }]}
            >
              {getStudentName(record).charAt(0) || "?"}
            </Text>
          </View>
          <View>
            <Text style={styles.attendanceName}>{getStudentName(record)}</Text>
            <Text style={styles.attendanceSubtext}>{status.label}</Text>
          </View>
        </View>
        <View style={[styles.attendanceBadge, { backgroundColor: status.bg }]}>
          <Ionicons name={status.icon as any} size={16} color={status.color} />
          <Text style={[styles.attendanceBadgeText, { color: status.color }]}>
            {status.label}
          </Text>
        </View>
      </View>
    );
  };

  // List header component - scrolls with the list to fix scroll issues
  const renderListHeader = () => (
    <>
      {/* Summary Header */}
      <View style={[styles.header, { backgroundColor: colors.brand }]}>
        <View style={styles.headerContent}>
          <Ionicons name="checkbox" size={28} color={colors.white} />
          <View style={styles.headerInfo}>
            <Text style={styles.headerValue}>{todayRateText}</Text>
            <Text style={styles.headerSubtitle}>{todayRateSubtitle}</Text>
          </View>
        </View>
      </View>

      {/* Stats Cards */}
      <View style={styles.statsContainer}>
        <View style={styles.statCard}>
          <View style={[styles.statCardIcon, { backgroundColor: colors.brand }]}>
            <Ionicons name="book" size={14} color={colors.white} />
          </View>
          <Text style={[styles.statValue, { color: colors.brandDark }]}>
            {stats.totalClasses}
          </Text>
          <Text style={styles.statLabel}>Lớp đã điểm danh</Text>
        </View>
        <View style={styles.statCard}>
          <View style={[styles.statCardIcon, { backgroundColor: colors.green }]}>
            <Ionicons name="checkmark" size={14} color={colors.white} />
          </View>
          <Text style={[styles.statValue, { color: colors.green }]}>
            {todayRateText}
          </Text>
          <Text style={styles.statLabel}>Có mặt hôm nay</Text>
        </View>
        <View style={styles.statCard}>
          <View style={[styles.statCardIcon, { backgroundColor: colors.amber }]}>
            <Ionicons name="people" size={14} color={colors.white} />
          </View>
          <Text style={[styles.statValue, { color: colors.amber }]}>
            {stats.totalStudents}
          </Text>
          <Text style={styles.statLabel}>Học sinh đã điểm danh</Text>
        </View>
      </View>

      {renderAlertCard()}

      {/* View Mode Toggle */}
      <View style={styles.viewModeContainer}>
        <TouchableOpacity
          style={[
            styles.viewModeTab,
            viewMode === "classes" && styles.viewModeTabActive,
          ]}
          onPress={() => setViewMode("classes")}
        >
          <Ionicons
            name="list"
            size={18}
            color={viewMode === "classes" ? colors.white : colors.muted}
          />
          <Text
            style={[
              styles.viewModeText,
              viewMode === "classes" && styles.viewModeTextActive,
            ]}
          >
            Theo lớp
          </Text>
        </TouchableOpacity>
        <TouchableOpacity
          style={[
            styles.viewModeTab,
            viewMode === "sessions" && styles.viewModeTabActive,
          ]}
          onPress={() => setViewMode("sessions")}
        >
          <Ionicons
            name="calendar"
            size={18}
            color={viewMode === "sessions" ? colors.white : colors.muted}
          />
          <Text
            style={[
              styles.viewModeText,
              viewMode === "sessions" && styles.viewModeTextActive,
            ]}
          >
            Theo buổi học
          </Text>
        </TouchableOpacity>
      </View>

      {/* Date Picker */}
      <View style={styles.datePickerRow}>
        <TouchableOpacity
          style={styles.datePickerButton}
          onPress={() => setShowDatePicker(true)}
        >
          <Ionicons name="calendar-outline" size={18} color={colors.brandDark} />
          <Text style={styles.datePickerText}>
            {new Date(selectedDate).toLocaleDateString("vi-VN", {
              weekday: "long",
              day: "2-digit",
              month: "2-digit",
              year: "numeric",
            })}
          </Text>
          <Ionicons name="chevron-down" size={16} color={colors.muted} />
        </TouchableOpacity>
      </View>
      <Modal
        transparent
        animationType="fade"
        visible={showDatePicker}
        onRequestClose={() => setShowDatePicker(false)}
      >
        <TouchableOpacity
          style={{
            flex: 1,
            backgroundColor: "rgba(0,0,0,0.45)",
            justifyContent: "center",
            alignItems: "center",
          }}
          activeOpacity={1}
          onPress={() => setShowDatePicker(false)}
        >
          <View
            style={{
              backgroundColor: colors.white,
              borderRadius: 20,
              overflow: "hidden",
              marginHorizontal: 16,
              shadowColor: "#000",
              shadowOffset: { width: 0, height: 4 },
              shadowOpacity: 0.15,
              shadowRadius: 12,
              elevation: 8,
            }}
            onStartShouldSetResponder={() => true}
          >
            <View
              style={{
                paddingHorizontal: 16,
                paddingTop: 14,
                paddingBottom: 4,
                borderBottomWidth: 1,
                borderBottomColor: colors.line,
                flexDirection: "row",
                alignItems: "center",
                justifyContent: "space-between",
              }}
            >
              <Text
                style={{ fontSize: 16, fontWeight: "700", color: colors.ink }}
              >
                Chọn ngày
              </Text>
              <TouchableOpacity onPress={() => setShowDatePicker(false)} accessibilityRole="button" accessibilityLabel="Đóng">
                <Ionicons name="close" size={22} color={colors.muted} />
              </TouchableOpacity>
            </View>
            <DateTimePicker
              value={(() => {
                const [y, mo, d] = selectedDate.split("-").map(Number);
                return new Date(y, mo - 1, d);
              })()}
              mode="date"
              display={Platform.OS === "ios" ? "inline" : "calendar"}
              themeVariant="light"
              onChange={(event: DateTimePickerEvent, date?: Date) => {
                if (date) {
                  const localDate = `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
                  setSelectedDate(localDate);
                }
                if (event.type === "set") {
                  setShowDatePicker(false);
                }
              }}
              style={{ backgroundColor: colors.white }}
            />
            {false && (
              <TouchableOpacity
                onPress={() => setShowDatePicker(false)}
                style={{
                  margin: 12,
                  paddingVertical: 12,
                  borderRadius: 10,
                  backgroundColor: colors.brand,
                  alignItems: "center",
                }}
              >
                <Text
                  style={{
                    color: colors.white,
                    fontWeight: "700",
                    fontSize: 16,
                  }}
                >
                  Xác nhận
                </Text>
              </TouchableOpacity>
            )}
          </View>
        </TouchableOpacity>
      </Modal>

      {/* Search and Filter */}
      <View style={styles.searchContainer}>
        <View style={styles.searchInputWrapper}>
          <Ionicons
            name="search"
            size={18}
            color={colors.muted}
            style={styles.searchIcon}
          />
          <TextInput
            style={styles.searchInput}
            placeholder={
              viewMode === "classes"
                ? "Tìm kiếm lớp học..."
                : "Tìm kiếm buổi học..."
            }
            placeholderTextColor={colors.muted}
            value={searchQuery}
            onChangeText={setSearchQuery}
          />
        </View>
      </View>

      {/* Branch Filter - for classes view */}
      {viewMode === "classes" && (
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          style={styles.filterScrollView}
          contentContainerStyle={styles.filterContainer}
        >
          <TouchableOpacity
            style={[
              styles.filterChip,
              !selectedBranch && styles.filterChipActive,
            ]}
            onPress={() => setSelectedBranch(null)}
          >
            <Text
              style={[
                styles.filterChipText,
                !selectedBranch && styles.filterChipTextActive,
              ]}
            >
              Tất cả
            </Text>
          </TouchableOpacity>
          {branches.map((branch) => (
            <TouchableOpacity
              key={branch._id}
              style={[
                styles.filterChip,
                selectedBranch === branch._id && styles.filterChipActive,
              ]}
              onPress={() => setSelectedBranch(branch._id)}
            >
              <Text
                style={[
                  styles.filterChipText,
                  selectedBranch === branch._id && styles.filterChipTextActive,
                ]}
              >
                {branch.name}
              </Text>
            </TouchableOpacity>
          ))}
        </ScrollView>
      )}

      {/* Class Filter - for sessions view */}
      {viewMode === "sessions" && (
        <>
          <View style={styles.weekNavRow}>
            <TouchableOpacity
              style={styles.weekNavButton}
              onPress={() => setSelectedDate((d) => shiftDateKey(d, -7))}
              accessibilityRole="button"
              accessibilityLabel="Tuần trước"
            >
              <Ionicons name="chevron-back" size={20} color={colors.brandDark} />
            </TouchableOpacity>
            <Text style={styles.weekNavText}>Tuần {weekLabel(week)}</Text>
            <TouchableOpacity
              style={styles.weekNavButton}
              onPress={() => setSelectedDate((d) => shiftDateKey(d, 7))}
              accessibilityRole="button"
              accessibilityLabel="Tuần sau"
            >
              <Ionicons name="chevron-forward" size={20} color={colors.brandDark} />
            </TouchableOpacity>
          </View>
          <Text style={styles.filterTitle}>Lọc theo lớp</Text>
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            style={styles.filterScrollView}
            contentContainerStyle={styles.filterContainer}
          >
            <TouchableOpacity
              style={[
                styles.filterChip,
                !selectedSessionFilter && styles.filterChipActive,
              ]}
              onPress={() => setSelectedSessionFilter(null)}
            >
              <Text
                style={[
                  styles.filterChipText,
                  !selectedSessionFilter && styles.filterChipTextActive,
                ]}
              >
                Tất cả
              </Text>
            </TouchableOpacity>
            {classes.map((cls) => (
              <TouchableOpacity
                key={cls._id}
                style={[
                  styles.filterChip,
                  selectedSessionFilter === cls._id && styles.filterChipActive,
                ]}
                onPress={() => setSelectedSessionFilter(cls._id)}
              >
                <Text
                  style={[
                    styles.filterChipText,
                    selectedSessionFilter === cls._id &&
                      styles.filterChipTextActive,
                  ]}
                >
                  {cls.name}
                </Text>
              </TouchableOpacity>
            ))}
          </ScrollView>
        </>
      )}

      {/* List Section Title */}
      <View style={styles.sectionHeader}>
        <Ionicons name="stats-chart" size={18} color={colors.ink} />
        <Text style={styles.sectionTitle}>
          {viewMode === "classes" ? `Điểm danh theo lớp` : "Danh sách buổi học"}
        </Text>
      </View>
    </>
  );

  return (
    <SafeAreaView style={styles.container} edges={["left", "right"]}>
      {/* Content */}
      {viewMode === "classes" ? (
        <FlatList
          style={{ flex: 1 }}
          data={filteredClasses}
          renderItem={renderClassCard}
          keyExtractor={(item) => item._id}
          contentContainerStyle={styles.listContent}
          showsVerticalScrollIndicator={false}
          ListHeaderComponent={renderListHeader}
          refreshControl={
            <RefreshControl refreshing={isRefreshing} onRefresh={onRefresh} />
          }
          ListEmptyComponent={() => (
            <View style={styles.emptyContainer}>
              <Ionicons name="school-outline" size={48} color={colors.line} />
              <Text style={styles.emptyTitle}>Chưa có lớp học</Text>
              <Text style={styles.emptyText}>
                Tạo lớp học mới trong tab Khóa học
              </Text>
            </View>
          )}
        />
      ) : (
        <FlatList
          style={{ flex: 1 }}
          data={sessionsLoading && !isRefreshing ? [] : filteredSessions}
          renderItem={renderSessionCard}
          keyExtractor={(item) => item._id}
          contentContainerStyle={styles.listContent}
          showsVerticalScrollIndicator={false}
          ListHeaderComponent={renderListHeader}
          refreshControl={
            <RefreshControl refreshing={isRefreshing} onRefresh={onRefresh} />
          }
          ListEmptyComponent={() =>
            sessionsLoading ? (
              <View style={styles.loadingContainer}>
                <ActivityIndicator size="large" color={colors.brandDark} />
                <Text style={styles.loadingText}>Đang tải...</Text>
              </View>
            ) : (
            <View style={styles.emptyContainer}>
              <Ionicons name="calendar-outline" size={48} color={colors.line} />
              <Text style={styles.emptyTitle}>
                {sessionsError ? "Không tải được" : "Không có buổi học"}
              </Text>
              <Text style={styles.emptyText}>
                {sessionsError ??
                  (selectedSessionFilter
                    ? "Lớp này không có buổi học trong tuần đã chọn"
                    : "Không có buổi học trong tuần đã chọn")}
              </Text>
            </View>
            )
          }
        />
      )}

      {/* Attendance Detail Modal */}
      <Modal
        visible={isDetailVisible}
        animationType="slide"
        presentationStyle="pageSheet"
        onRequestClose={() => {
          setIsDetailVisible(false);
          setSelectedClassDetail(null);
          setSelectedSession(null);
        }}
      >
        <SafeAreaView style={styles.modalContainer}>
          <View style={styles.modalHeader}>
            <TouchableOpacity
              style={styles.modalBackButton}
              onPress={() => {
                setIsDetailVisible(false);
                setSelectedClassDetail(null);
                setSelectedSession(null);
              }}
              accessibilityRole="button"
              accessibilityLabel="Quay lại"
            >
              <Ionicons name="arrow-back" size={22} color={colors.ink} />
            </TouchableOpacity>
            <Text style={styles.modalTitle}>Chi tiết điểm danh</Text>
            <View style={{ width: 40 }} />
          </View>

          <ScrollView
            style={styles.modalContent}
            showsVerticalScrollIndicator={false}
          >
            {/* Class-based detail */}
            {selectedClassDetail && (
              <>
                {/* Class Info Card */}
                <View style={[styles.detailInfoCard, { backgroundColor: colors.brand }]}>
                  <View style={styles.detailInfoIconBg}>
                    <Ionicons name="school" size={24} color={colors.brandDark} />
                  </View>
                  <Text style={styles.detailInfoClass}>
                    {selectedClassDetail.name}
                  </Text>
                  <Text style={styles.detailInfoDate}>
                    {new Date(selectedDate).toLocaleDateString("vi-VN", {
                      weekday: "long",
                      day: "2-digit",
                      month: "2-digit",
                      year: "numeric",
                    })}
                  </Text>
                  <Text style={styles.detailInfoTeacher}>
                    GV: {getClassTeacherName(selectedClassDetail)}
                  </Text>
                </View>

                {/* Attendance Stats */}
                <View style={styles.attendanceStats}>
                  <View
                    style={[
                      styles.attendanceStatItem,
                      { backgroundColor: colors.greenSoft },
                    ]}
                  >
                    <Text
                      style={[styles.attendanceStatValue, { color: colors.green }]}
                    >
                      {
                        classAttendanceData.filter(
                          (a) => a.status === "present",
                        ).length
                      }
                    </Text>
                    <Text style={styles.attendanceStatLabel}>Có mặt</Text>
                  </View>
                  <View
                    style={[
                      styles.attendanceStatItem,
                      { backgroundColor: colors.redSoft },
                    ]}
                  >
                    <Text
                      style={[styles.attendanceStatValue, { color: colors.red }]}
                    >
                      {
                        classAttendanceData.filter((a) => a.status === "absent")
                          .length
                      }
                    </Text>
                    <Text style={styles.attendanceStatLabel}>Vắng</Text>
                  </View>
                  <View
                    style={[
                      styles.attendanceStatItem,
                      { backgroundColor: colors.amberSoft },
                    ]}
                  >
                    <Text
                      style={[styles.attendanceStatValue, { color: colors.amber }]}
                    >
                      {
                        classAttendanceData.filter((a) => a.status === "late")
                          .length
                      }
                    </Text>
                    <Text style={styles.attendanceStatLabel}>Đi muộn</Text>
                  </View>
                </View>

                {/* Student List */}
                <Text style={styles.attendanceListTitle}>
                  Danh sách học sinh
                </Text>
                {isLoadingAttendance ? (
                  <View style={styles.loadingContainer}>
                    <ActivityIndicator size="small" color={colors.brandDark} />
                  </View>
                ) : classAttendanceError ? (
                  <View style={styles.emptyAttendance}>
                    <Ionicons name="cloud-offline-outline" size={40} color={colors.line} />
                    <Text style={styles.emptyAttendanceText}>
                      {classAttendanceError}
                    </Text>
                  </View>
                ) : classAttendanceData.length === 0 ? (
                  <View style={styles.emptyAttendance}>
                    <Ionicons name="people-outline" size={40} color={colors.line} />
                    <Text style={styles.emptyAttendanceText}>
                      {(selectedClassDetail.students?.length ||
                        selectedClassDetail.studentIds?.length ||
                        0) === 0
                        ? "Lớp chưa có học sinh"
                        : "Ngày này chưa có điểm danh (không có buổi học hoặc giáo viên chưa điểm danh)"}
                    </Text>
                  </View>
                ) : (
                  <>
                    <FlatList
                      data={classAttendanceData}
                      renderItem={renderAttendanceItem}
                      keyExtractor={(item) => item._id}
                      scrollEnabled={false}
                    />
                    {classUnrecorded > 0 && (
                      <Text style={styles.emptyAttendanceText}>
                        {classUnrecorded} học sinh chưa có điểm danh ngày này
                      </Text>
                    )}
                  </>
                )}
              </>
            )}

            {/* Session-based detail */}
            {selectedSession && !selectedClassDetail && (
              <>
                {/* Session Info */}
                <View style={[styles.detailInfoCard, { backgroundColor: colors.brand }]}>
                  <View style={styles.detailInfoIconBg}>
                    <Ionicons name="calendar" size={24} color={colors.brandDark} />
                  </View>
                  <Text style={styles.detailInfoClass}>
                    {getClassName(selectedSession)}
                  </Text>
                  <Text style={styles.detailInfoDate}>
                    {formatWeekdayDateVN(selectedSession.startTime)}
                  </Text>
                  <IconText icon="time" style={styles.detailInfoTime}>
                    {formatTimeRangeVN(selectedSession.startTime, selectedSession.endTime)}
                  </IconText>
                  {getTeacherName(selectedSession) && (
                    <IconText icon="person" style={styles.detailInfoTeacher}>
                      GV: {getTeacherName(selectedSession)}
                    </IconText>
                  )}
                </View>

                {/* Attendance Stats */}
                <View style={styles.attendanceStats}>
                  <View
                    style={[
                      styles.attendanceStatItem,
                      { backgroundColor: colors.greenSoft },
                    ]}
                  >
                    <Text
                      style={[styles.attendanceStatValue, { color: colors.green }]}
                    >
                      {
                        sessionAttendance.filter((a) => a.status === "present")
                          .length
                      }
                    </Text>
                    <Text style={styles.attendanceStatLabel}>Có mặt</Text>
                  </View>
                  <View
                    style={[
                      styles.attendanceStatItem,
                      { backgroundColor: colors.redSoft },
                    ]}
                  >
                    <Text
                      style={[styles.attendanceStatValue, { color: colors.red }]}
                    >
                      {
                        sessionAttendance.filter((a) => a.status === "absent")
                          .length
                      }
                    </Text>
                    <Text style={styles.attendanceStatLabel}>Vắng</Text>
                  </View>
                  <View
                    style={[
                      styles.attendanceStatItem,
                      { backgroundColor: colors.amberSoft },
                    ]}
                  >
                    <Text
                      style={[styles.attendanceStatValue, { color: colors.amber }]}
                    >
                      {
                        sessionAttendance.filter((a) => a.status === "late")
                          .length
                      }
                    </Text>
                    <Text style={styles.attendanceStatLabel}>Đi muộn</Text>
                  </View>
                  <View
                    style={[
                      styles.attendanceStatItem,
                      { backgroundColor: colors.brandSoft },
                    ]}
                  >
                    <Text
                      style={[styles.attendanceStatValue, { color: colors.brandDark }]}
                    >
                      {
                        sessionAttendance.filter((a) => a.status === "excused")
                          .length
                      }
                    </Text>
                    <Text style={styles.attendanceStatLabel}>Có phép</Text>
                  </View>
                </View>

                {/* Attendance List */}
                <Text style={styles.attendanceListTitle}>
                  Danh sách học sinh
                </Text>
                {isLoadingAttendance ? (
                  <View style={styles.loadingContainer}>
                    <ActivityIndicator size="small" color={colors.brandDark} />
                  </View>
                ) : sessionAttendance.length === 0 ? (
                  <View style={styles.emptyAttendance}>
                    <Ionicons name="people-outline" size={40} color={colors.line} />
                    <Text style={styles.emptyAttendanceText}>
                      Chưa có dữ liệu điểm danh
                    </Text>
                  </View>
                ) : (
                  <FlatList
                    data={sessionAttendance}
                    renderItem={renderAttendanceItem}
                    keyExtractor={(item) => item._id}
                    scrollEnabled={false}
                  />
                )}
              </>
            )}
          </ScrollView>
        </SafeAreaView>
      </Modal>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: colors.page,
  },
  // Header
  header: {
    // As wide as the screen: the list around it has its own side padding
    marginHorizontal: -16,
    paddingTop: 12,
    paddingBottom: 14,
    paddingHorizontal: 20,
    borderBottomLeftRadius: 20,
    borderBottomRightRadius: 20,
  },
  headerContent: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
  },
  headerInfo: {
    flex: 1,
  },
  headerValue: {
    fontSize: 24,
    fontWeight: "700",
    color: colors.white,
  },
  headerTitle: {
    fontSize: 22,
    fontWeight: "700",
    color: colors.white,
  },
  headerSubtitle: {
    fontSize: 14,
    color: colors.white,
    marginTop: 4,
  },
  // Stats
  statsContainer: {
    flexDirection: "row",
    paddingHorizontal: 16,
    marginTop: 12,
    gap: 8,
  },
  statCard: {
    flex: 1,
    backgroundColor: colors.white,
    borderRadius: 12,
    padding: 10,
    alignItems: "center",
    shadowColor: "#000",
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.05,
    shadowRadius: 8,
    elevation: 2,
  },
  statCardIcon: {
    width: 28,
    height: 28,
    borderRadius: 8,
    justifyContent: "center",
    alignItems: "center",
    marginBottom: 4,
  },
  statValue: {
    fontSize: 18,
    fontWeight: "700",
  },
  statLabel: {
    fontSize: 10,
    color: colors.muted,
    marginTop: 2,
    textAlign: "center",
  },
  // View Mode Toggle
  viewModeContainer: {
    flexDirection: "row",
    marginHorizontal: 16,
    marginTop: 16,
    backgroundColor: colors.graySoft,
    borderRadius: 12,
    padding: 4,
  },
  viewModeTab: {
    flex: 1,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    paddingVertical: 10,
    borderRadius: 10,
    gap: 6,
  },
  viewModeTabActive: {
    backgroundColor: colors.brand,
  },
  viewModeText: {
    fontSize: 13,
    fontWeight: "600",
    color: colors.muted,
  },
  viewModeTextActive: {
    color: colors.white,
  },
  // Search
  searchContainer: {
    paddingHorizontal: 16,
    marginTop: 16,
  },
  searchInputWrapper: {
    flexDirection: "row",
    alignItems: "center",
    backgroundColor: colors.white,
    borderRadius: 12,
    paddingHorizontal: 12,
    borderWidth: 1,
    borderColor: colors.line,
  },
  searchIcon: {
    marginRight: 8,
  },
  searchInput: {
    flex: 1,
    paddingVertical: 12,
    fontSize: 14,
    color: colors.ink,
  },
  // Date Picker
  datePickerRow: {
    paddingHorizontal: 16,
    marginTop: 12,
  },
  datePickerButton: {
    flexDirection: "row",
    alignItems: "center",
    backgroundColor: colors.white,
    borderRadius: 10,
    paddingHorizontal: 14,
    paddingVertical: 10,
    borderWidth: 1,
    borderColor: colors.line,
    gap: 8,
  },
  datePickerText: {
    flex: 1,
    fontSize: 14,
    fontWeight: "500",
    color: colors.ink,
  },
  // Week navigation (sessions view)
  weekNavRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    marginHorizontal: 16,
    marginTop: 12,
    backgroundColor: colors.greenSoft,
    borderRadius: 10,
    paddingHorizontal: 4,
  },
  weekNavButton: {
    width: 44,
    height: 44,
    alignItems: "center",
    justifyContent: "center",
  },
  weekNavText: {
    flex: 1,
    textAlign: "center",
    fontSize: 14,
    fontWeight: "600",
    color: colors.brandDark,
  },
  // Filter
  filterTitle: {
    fontSize: 14,
    fontWeight: "600",
    color: colors.ink,
    paddingHorizontal: 16,
    marginTop: 16,
    marginBottom: 8,
  },
  filterScrollView: {
    marginTop: 12,
  },
  filterContainer: {
    paddingHorizontal: 16,
    gap: 8,
  },
  filterChip: {
    minHeight: 44,
    justifyContent: "center",
    paddingHorizontal: 16,
    paddingVertical: 8,
    borderRadius: 20,
    backgroundColor: colors.white,
    borderWidth: 1,
    borderColor: colors.line,
  },
  filterChipActive: {
    backgroundColor: colors.brand,
    borderColor: colors.brand,
  },
  filterChipText: {
    fontSize: 13,
    fontWeight: "600",
    color: colors.muted,
  },
  filterChipTextActive: {
    color: colors.white,
  },
  // Section Header
  sectionHeader: {
    flexDirection: "row",
    alignItems: "center",
    paddingHorizontal: 16,
    marginTop: 20,
    marginBottom: 12,
    gap: 8,
  },
  sectionTitle: {
    fontSize: 15,
    fontWeight: "600",
    color: colors.ink,
  },
  // List
  listContent: {
    paddingHorizontal: 16,
    paddingBottom: 100,
  },
  // Class Card (New web-like view)
  classCard: {
    backgroundColor: colors.white,
    borderRadius: 16,
    marginBottom: 12,
    borderWidth: 2,
    borderColor: colors.line,
    overflow: "hidden",
  },
  classCardContent: {
    padding: 16,
  },
  classCardLeft: {
    flexDirection: "row",
    alignItems: "center",
    marginBottom: 16,
  },
  classCardIcon: {
    width: 44,
    height: 44,
    borderRadius: 12,
    justifyContent: "center",
    alignItems: "center",
    marginRight: 12,
  },
  classCardInfo: {
    flex: 1,
  },
  classCardHeader: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
  },
  classCardName: {
    fontSize: 16,
    fontWeight: "700",
    color: colors.ink,
  },
  classCardTeacher: {
    fontSize: 12,
    color: colors.muted,
    marginTop: 4,
  },
  classCardStats: {
    flexDirection: "row",
    justifyContent: "space-around",
    backgroundColor: colors.page,
    borderRadius: 12,
    padding: 12,
  },
  statItem: {
    alignItems: "center",
  },
  statItemLabel: {
    fontSize: 11,
    color: colors.muted,
    marginBottom: 4,
  },
  statItemValue: {
    fontSize: 16,
    fontWeight: "700",
    color: colors.ink,
  },
  classCardFooter: {
    flexDirection: "row",
    alignItems: "center",
    borderTopWidth: 1,
    borderTopColor: colors.line,
    paddingLeft: 12,
  },
  viewDetailButton: {
    flex: 1,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    paddingVertical: 12,
    gap: 6,
  },
  riskPill: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    backgroundColor: colors.amberSoft,
    borderRadius: 12,
    paddingHorizontal: 10,
    paddingVertical: 6,
  },
  riskPillText: {
    fontSize: 12,
    fontWeight: "700",
    color: colors.amber,
  },
  noRateText: {
    fontSize: 10,
    color: colors.muted,
    marginTop: 2,
  },
  rateTrack: {
    height: 6,
    borderRadius: 3,
    backgroundColor: colors.graySoft,
    marginTop: 10,
    overflow: "hidden",
  },
  rateFill: {
    height: 6,
    borderRadius: 3,
  },
  // "Cảnh báo vắng" card
  alertCard: {
    marginHorizontal: 16,
    marginTop: 12,
    borderRadius: 14,
    padding: 14,
    borderWidth: 1,
    gap: 6,
  },
  alertCardWarn: {
    backgroundColor: colors.amberSoft,
    borderColor: colors.amber,
  },
  alertCardGood: {
    backgroundColor: colors.greenSoft,
    borderColor: colors.green,
  },
  alertCardNeutral: {
    backgroundColor: colors.white,
    borderColor: colors.line,
  },
  alertCardRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
  },
  alertCardTitle: {
    flex: 1,
    fontSize: 15,
    fontWeight: "700",
    color: colors.amber,
  },
  alertCardCount: {
    fontSize: 16,
    fontWeight: "800",
    color: colors.amber,
  },
  alertCardSub: {
    fontSize: 12,
    color: colors.amber,
  },
  alertCardRetry: {
    fontSize: 13,
    fontWeight: "700",
    color: colors.brandDark,
  },
  skeletonLine: {
    height: 12,
    borderRadius: 6,
    backgroundColor: colors.graySoft,
  },
  viewDetailText: {
    fontSize: 14,
    fontWeight: "600",
    color: colors.brandDark,
  },
  // Session Card
  sessionCard: {
    backgroundColor: colors.white,
    borderRadius: 16,
    padding: 16,
    marginBottom: 12,
    shadowColor: "#000",
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.05,
    shadowRadius: 8,
    elevation: 2,
  },
  sessionHeader: {
    flexDirection: "row",
    alignItems: "center",
  },
  sessionIcon: {
    width: 44,
    height: 44,
    borderRadius: 12,
    justifyContent: "center",
    alignItems: "center",
    marginRight: 12,
  },
  sessionInfo: {
    flex: 1,
  },
  sessionClass: {
    fontSize: 15,
    fontWeight: "600",
    color: colors.ink,
  },
  sessionDate: {
    fontSize: 13,
    color: colors.muted,
    marginTop: 2,
  },
  sessionTime: {
    fontSize: 12,
    color: colors.muted,
    marginTop: 2,
  },
  sessionRight: {
    alignItems: "flex-end",
    gap: 8,
  },
  statusBadge: {
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 12,
  },
  statusText: {
    fontSize: 11,
    fontWeight: "600",
  },
  sessionFooter: {
    flexDirection: "row",
    alignItems: "center",
    marginTop: 12,
    paddingTop: 12,
    borderTopWidth: 1,
    borderTopColor: colors.line,
    gap: 4,
  },
  teacherText: {
    fontSize: 12,
    color: colors.muted,
  },
  // Loading & Empty
  loadingContainer: {
    flex: 1,
    justifyContent: "center",
    alignItems: "center",
    padding: 40,
  },
  loadingText: {
    marginTop: 12,
    fontSize: 14,
    color: colors.muted,
  },
  emptyContainer: {
    flex: 1,
    justifyContent: "center",
    alignItems: "center",
    paddingTop: 60,
  },
  emptyTitle: {
    fontSize: 16,
    fontWeight: "600",
    color: colors.ink,
    marginTop: 12,
  },
  emptyText: {
    fontSize: 13,
    color: colors.muted,
    marginTop: 4,
    textAlign: "center",
  },
  // Modal
  modalContainer: {
    flex: 1,
    backgroundColor: colors.white,
  },
  modalHeader: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: 16,
    paddingVertical: 12,
    borderBottomWidth: 1,
    borderBottomColor: colors.line,
  },
  modalBackButton: {
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: colors.page,
    justifyContent: "center",
    alignItems: "center",
  },
  modalTitle: {
    fontSize: 17,
    fontWeight: "600",
    color: colors.ink,
  },
  modalContent: {
    flex: 1,
    padding: 20,
  },
  detailInfoCard: {
    borderRadius: 20,
    padding: 20,
    marginBottom: 20,
    alignItems: "center",
  },
  detailInfoIconBg: {
    width: 56,
    height: 56,
    borderRadius: 16,
    backgroundColor: colors.white,
    justifyContent: "center",
    alignItems: "center",
    marginBottom: 12,
  },
  detailInfoClass: {
    fontSize: 20,
    fontWeight: "700",
    color: colors.white,
    marginBottom: 8,
    textAlign: "center",
  },
  detailInfoDate: {
    fontSize: 14,
    color: colors.white,
    marginBottom: 4,
  },
  detailInfoTime: {
    fontSize: 13,
    color: colors.white,
    marginBottom: 4,
  },
  detailInfoTeacher: {
    fontSize: 13,
    color: colors.white,
  },
  // Attendance Stats
  attendanceStats: {
    flexDirection: "row",
    borderRadius: 16,
    marginBottom: 24,
    gap: 8,
  },
  attendanceStatItem: {
    flex: 1,
    alignItems: "center",
    borderRadius: 12,
    padding: 12,
  },
  attendanceStatValue: {
    fontSize: 22,
    fontWeight: "700",
  },
  attendanceStatLabel: {
    fontSize: 11,
    color: colors.muted,
    marginTop: 4,
  },
  // Attendance List
  attendanceListTitle: {
    fontSize: 16,
    fontWeight: "600",
    color: colors.ink,
    marginBottom: 16,
  },
  attendanceItem: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingVertical: 14,
    paddingHorizontal: 16,
    marginBottom: 8,
    backgroundColor: colors.page,
    borderRadius: 12,
  },
  attendanceLeft: {
    flexDirection: "row",
    alignItems: "center",
    flex: 1,
  },
  attendanceAvatar: {
    width: 42,
    height: 42,
    borderRadius: 14,
    justifyContent: "center",
    alignItems: "center",
    marginRight: 12,
  },
  attendanceAvatarText: {
    fontSize: 16,
    fontWeight: "700",
  },
  attendanceName: {
    fontSize: 15,
    fontWeight: "600",
    color: colors.ink,
  },
  attendanceSubtext: {
    fontSize: 12,
    color: colors.muted,
    marginTop: 2,
  },
  attendanceBadge: {
    flexDirection: "row",
    alignItems: "center",
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 16,
    gap: 6,
  },
  attendanceBadgeText: {
    fontSize: 12,
    fontWeight: "600",
  },
  emptyAttendance: {
    alignItems: "center",
    paddingVertical: 40,
  },
  emptyAttendanceText: {
    fontSize: 14,
    color: colors.muted,
    marginTop: 12,
  },
});
