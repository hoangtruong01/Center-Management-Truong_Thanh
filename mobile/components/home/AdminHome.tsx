import { useEffect, useMemo, useState } from "react";
import { StyleSheet, Text } from "react-native";
import { router } from "expo-router";
import { IconTile, SubjectTile } from "@/components/ui/icons";
import { fetchAdminOverview, countText } from "@/lib/admin/overview";
import api from "@/lib/api";
import { getSubjectStyle, studentsBySubject } from "@/lib/constants/subjects";
import { ADMIN_PAYROLL_ENABLED } from "@/lib/finance/flags";
import { compactMoney } from "@/lib/format/numbers";
import { branchDays, nearlyFull } from "@/lib/home/admin";
import { lessonsOn, onVnClock } from "@/lib/home/day-lessons";
import { openSchedule } from "@/lib/home/open-schedule";
import { adminGreeting, minutesOf, nearestLesson, nextShiftLine, shifts } from "@/lib/home/today";
import { useLoad } from "@/lib/home/use-load";
import { useNow, useOnReturn } from "@/lib/home/use-now";
import { addDays, vnWeekRange } from "@/lib/home/vn-clock";
import { localDateKey } from "@/lib/schedule/cancelled-slots";
import {
  getUserDisplayName,
  useAuthStore,
  useBranchesStore,
  useClassesStore,
  useIncidentsStore,
  useNotificationsStore,
} from "@/lib/stores";
import { colors } from "@/lib/theme/colors";
import { AdminMoney } from "./AdminMoney";
import { AdminTodos, useAdminTodos } from "./AdminTodos";
import { Bar, Chip, HomeCard, HomeRow, RowButton } from "./HomeCard";
import { HomePage } from "./HomePage";
import { Figures } from "./Kept";
import { Shortcuts, StatBoxes, type Shortcut } from "./Tiles";
import { TodayStrip } from "./TodayStrip";

const openClasses = () => router.push("/(tabs)/classes");
const openAccounts = () => router.push("/(tabs)/admin/accounts");
const openFinance = () => router.push("/(tabs)/admin/finance");
const openRequests = () => router.push("/(tabs)/admin/requests");
const openPayments = () => router.push("/(tabs)/admin/payments");
const openIncidents = () => router.push("/(tabs)/admin/incidents");
const openBranches = () => router.push("/(tabs)/admin/branches");

export function AdminHome() {
  const user = useAuthStore((s) => s.user);
  const fetchUnreadCount = useNotificationsStore((s) => s.fetchUnreadCount);
  const { incidents, fetchIncidents } = useIncidentsStore();
  const { branches, fetchBranches } = useBranchesStore();
  const { classes, isLoading: classesLoading, error: classesError } = useClassesStore();
  const now = useNow();
  const minute = minutesOf(now);
  const [version, setVersion] = useState(0);

  const schedule = useLoad(localDateKey(now), async () => {
    const [, , { data }] = await Promise.all([
      useClassesStore.getState().fetchClasses(),
      fetchBranches(),
      api.get("/sessions/schedule", { params: { startDate: vnWeekRange(now).startDate, endDate: vnWeekRange(addDays(now, 7)).endDate } }),
    ]);
    const { classes: list, error } = useClassesStore.getState();
    if (error) throw new Error(error);
    return { classes: list, sessions: onVnClock(Array.isArray(data) ? data : []) };
  });
  const overview = useLoad("overview", () => fetchAdminOverview());
  const todos = useAdminTodos(now);

  useEffect(() => {
    void fetchUnreadCount();
    void fetchIncidents();
  }, [fetchUnreadCount, fetchIncidents]);
  useOnReturn(() => void fetchIncidents());

  const refresh = async () => {
    setVersion((v) => v + 1);
    await Promise.all([schedule.reload(), overview.reload(), todos.reload(), fetchIncidents(), fetchUnreadCount()]);
  };

  const today = useMemo(
    () => schedule.data && branchDays(now, schedule.data.classes, schedule.data.sessions, branches),
    [schedule.data, branches, now],
  );
  const lessons = today?.flatMap((g) => g.lessons) ?? [];
  const nearest = useMemo(
    () =>
      schedule.data &&
      nearestLesson(
        [1, 2, 3, 4, 5, 6].map((n) => {
          const day = addDays(now, n);
          return { day, lessons: lessonsOn(day, schedule.data as NonNullable<typeof schedule.data>) };
        }),
      ),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [schedule.data, localDateKey(now)],
  );
  // From the store: these cards still work when only the lessons could not be loaded
  const waitForClasses = {
    loading: !classes.length && (classesLoading || schedule.loading),
    failed: !classes.length && !!classesError,
    onRetry: schedule.reload,
  };
  const full = nearlyFull(classes);
  const subjects = studentsBySubject(classes);
  const enrolments = subjects.reduce((sum, s) => sum + s.count, 0);
  const openCount = incidents.filter((i) => i.status === "pending" || i.status === "in_progress").length;
  const o = overview.data;

  const manage: Shortcut[] = [
    { icon: "book", tone: "brand", label: "Khóa học", onPress: openClasses },
    { icon: "file-tray-full", tone: "amber", label: "Yêu cầu", badge: todos.requests, onPress: openRequests },
    { icon: "people", tone: "violet", label: "Tài khoản", onPress: openAccounts },
    { icon: "calendar", tone: "brand", label: "Lịch dạy học", onPress: () => openSchedule(now) },
    { icon: "checkbox", tone: "green", label: "Điểm danh", onPress: () => router.push("/(tabs)/admin/attendance") },
    { icon: "swap-horizontal", tone: "violet", label: "Chuyển lớp", onPress: () => router.push("/(tabs)/admin/class-transfer") },
    { icon: "card", tone: "green", label: "Thanh toán", onPress: openPayments },
    { icon: "warning", tone: "red", label: "Sự cố", badge: openCount, onPress: openIncidents },
    { icon: "business", tone: "amber", label: "Cơ sở", onPress: openBranches },
    { icon: "wallet", tone: "green", label: "Tài chính", onPress: openFinance },
    { icon: "trophy", tone: "amber", label: "Bảng xếp hạng", onPress: () => router.push("/(tabs)/admin/leaderboard") },
    { icon: "star", tone: "violet", label: "Đánh giá GV", onPress: () => router.push("/(tabs)/admin/evaluations") },
    { icon: "megaphone", tone: "brand", label: "Thông báo", onPress: () => router.push("/(tabs)/admin/announcements") },
    { icon: "construct", tone: "amber", label: "Bảo trì", onPress: () => router.push("/(tabs)/admin/maintenance") },
  ];
  // Hidden while there is no server route for it
  if (ADMIN_PAYROLL_ENABLED) manage.push({ icon: "cash", tone: "green", label: "Tính lương", onPress: () => router.push("/(tabs)/admin/payroll") });

  return (
    <HomePage
      greeting={adminGreeting(user ? getUserDisplayName(user) : undefined, todos.waiting)}
      onRefresh={refresh}
      strip={
        <TodayStrip
          title="Số lớp học theo ca"
          groups={today && (today.length ? today.map((g) => ({ name: g.name, items: shifts(g.lessons, minute) })) : [{ items: [] }])}
          line={nextShiftLine(lessons, minute)}
          empty={`Hôm nay không có buổi học. ${nearest ? nearest.text : "7 ngày tới chưa có buổi học."}`}
          now={minute}
          failed={schedule.failed}
          onRetry={schedule.reload}
          onOpen={() => openSchedule(lessons.length ? now : (nearest?.day ?? now))}
        />
      }
    >
      <Shortcuts
        items={[
          { icon: "file-tray-full", tone: "brand", label: "Yêu cầu", badge: todos.requests, onPress: openRequests },
          { icon: "card", tone: "green", label: "Học phí", onPress: openPayments },
          { icon: "people", tone: "violet", label: "Học sinh", onPress: openAccounts },
          { icon: "bar-chart", tone: "amber", label: "Báo cáo", onPress: openFinance },
        ]}
      />
      <StatBoxes
        items={[
          { icon: "people", tone: "brand", value: countText(o?.studentsTotal), label: "Học sinh", onPress: openAccounts },
          { icon: "person", tone: "green", value: countText(o?.teachersTotal), label: "Giáo viên", onPress: openAccounts },
          { icon: "book", tone: "violet", value: countText(o?.classesActive), label: "Lớp đang mở", onPress: openClasses },
          { icon: "cash", tone: "amber", value: compactMoney(o?.revenueThisMonth), label: "Đã thu tháng này", onPress: openFinance },
        ]}
      />
      <AdminTodos {...todos} />
      <HomeCard
        title="Lớp gần đầy"
        action={{ label: "Xem tất cả", onPress: openClasses }}
        {...waitForClasses}
        empty={!full.length && "Chưa có lớp nào gần đầy."}
      >
        {full.map(({ cls, count, max, percent }) => (
          <HomeRow
            key={cls._id}
            lead={<SubjectTile subject={cls.subject} />}
            title={cls.name}
            detail={`${count} trên ${max} chỗ`}
            below={<Bar part={percent / 100} color={getSubjectStyle(cls.subject).color} />}
            onPress={openClasses}
          />
        ))}
      </HomeCard>

      <HomeCard title="Quản lý hệ thống">
        <Shortcuts items={manage} />
      </HomeCard>
      {openCount > 0 && (
        <HomeCard title="Sự cố chờ xử lý">
          <HomeRow
            lead={<IconTile name="warning" tone="red" />}
            title={`${openCount} sự cố cần xử lý`}
            detail="Báo cáo từ người dùng"
            end={<RowButton main={false} text="Xem" label={`Xem ${openCount} sự cố`} onPress={openIncidents} />}
            onPress={openIncidents}
          />
        </HomeCard>
      )}
      <AdminMoney year={now.getFullYear()} version={version} />
      <HomeCard title="Phân bổ học sinh theo môn" {...waitForClasses} empty={!enrolments && "Chưa có học sinh trong lớp nào."}>
        {subjects.map((s) => (
          <HomeRow
            key={s.subject}
            lead={<SubjectTile subject={s.subject} />}
            title={s.subject}
            below={<Bar part={s.count / (enrolments || 1)} color={getSubjectStyle(s.subject).color} />}
            end={<Text style={styles.count}>{s.count}</Text>}
          />
        ))}
        <Text style={styles.note}>
          {enrolments} lượt học trong {classes.length} lớp
        </Text>
      </HomeCard>
      <HomeCard
        title="Lớp học gần đây"
        action={{ label: "Xem tất cả", onPress: openClasses }}
        {...waitForClasses}
        empty={!classes.length && "Chưa có lớp học nào."}
      >
        {classes.slice(0, 3).map((c) => (
          <HomeRow
            key={c._id}
            lead={<SubjectTile subject={c.subject} off={!c.isActive} />}
            title={c.name}
            detail={`${c.subject}, ${c.studentIds?.length ?? 0} học sinh`}
            end={<Chip text={c.isActive ? "Hoạt động" : "Đã kết thúc"} tone={c.isActive ? "green" : "gray"} />}
            onPress={openClasses}
          />
        ))}
      </HomeCard>
      <HomeCard title="Trung tâm" action={{ label: "Quản lý cơ sở", onPress: openBranches }}>
        <Figures
          items={[
            { value: branches.length ? String(branches.filter((b) => b.isActive).length) : "—", label: "Cơ sở đang hoạt động" },
            { value: countText(o?.teachersActive), label: "Giáo viên đang hoạt động" },
            { value: countText(o?.classesTotal), label: "Tổng số lớp" },
          ]}
        />
        {!!o?.studentsTrend && <Text style={styles.note}>Học sinh mới: {o.studentsTrend}</Text>}
      </HomeCard>
    </HomePage>
  );
}

const styles = StyleSheet.create({
  count: { minWidth: 32, fontSize: 15, fontWeight: "700", color: colors.ink, textAlign: "right" },
  note: { fontSize: 13, lineHeight: 18, color: colors.muted },
});
