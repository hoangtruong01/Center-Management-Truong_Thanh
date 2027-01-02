import { useCallback, useEffect, useMemo } from "react";
import { router } from "expo-router";
import PushPromptCard from "@/components/push/PushPromptCard";
import { IconTile, SubjectTile } from "@/components/ui/icons";
import api from "@/lib/api";
import { alertsFailure, fetchAlerts, SUMMARY_LIMIT } from "@/lib/attendance/alerts";
import { clockText, lessonMarking, nextWindow, stateOf } from "@/lib/attendance/marking-time";
import { attendanceRules } from "@/lib/attendance/use-rules";
import { TEACHER_PAYROLL_ENABLED } from "@/lib/finance/flags";
import { gradingRows, gradingText, planDays } from "@/lib/home/cards";
import { onVnClock, refId, type DayLesson } from "@/lib/home/day-lessons";
import { openSchedule } from "@/lib/home/open-schedule";
import { fetchPendingLeaves } from "@/lib/leave/api";
import { countDistinctStudents, formatRating } from "@/lib/home/overview";
import { markedLessons, taughtThisMonth } from "@/lib/home/teacher-lessons";
import { hhmm, lessonGreeting, minutesOf, nearestLesson, nextLine, phaseOf, roomText, stripItem } from "@/lib/home/today";
import { useLoad } from "@/lib/home/use-load";
import { useNow, useOnReturn } from "@/lib/home/use-now";
import { addDays, fromVnClock, vnWeekRange } from "@/lib/home/vn-clock";
import { localDateKey } from "@/lib/schedule/cancelled-slots";
import { getUserDisplayName, useAuthStore, useClassesStore, useFeedbackStore, useFinanceStore, useNotificationsStore } from "@/lib/stores";
import { Bar, Chip, HomeCard, HomeRow, RowButton } from "./HomeCard";
import { HomePage } from "./HomePage";
import { Figures, MyClasses } from "./Kept";
import { Shortcuts, StatBoxes, type Shortcut, type Stat } from "./Tiles";
import { TodayStrip } from "./TodayStrip";

const upper = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);

export function TeacherHome() {
  const user = useAuthStore((s) => s.user);
  const id = user?._id;
  const fetchUnreadCount = useNotificationsStore((s) => s.fetchUnreadCount);
  const { myRatings, fetchMyRatings } = useFeedbackStore();
  const { myPayouts, fetchMyPayouts } = useFinanceStore();
  const now = useNow();
  const minute = minutesOf(now);

  // One question for this month, this week and the coming days
  const schedule = useLoad(id && `${id}|${localDateKey(now)}`, async () => {
    const month = fromVnClock(new Date(now.getFullYear(), now.getMonth(), 1)).toISOString();
    const week = vnWeekRange(now).startDate;
    const [, { data }] = await Promise.all([
      useClassesStore.getState().fetchClasses(),
      api.get("/sessions/schedule", {
        params: { startDate: month < week ? month : week, endDate: vnWeekRange(addDays(now, 7)).endDate, teacherId: id },
      }),
    ]);
    const { classes, error } = useClassesStore.getState();
    if (error) throw new Error(error);
    return { classes, sessions: onVnClock(Array.isArray(data) ? data : []) };
  });
  const homework = useLoad(id, async () => gradingRows((await api.get("/assignments")).data));
  // Teacher tile "Cảnh báo vắng": hidden when the server does not have it
  const alerts = useLoad(id, async () => {
    try {
      return { available: true, count: (await fetchAlerts({ limit: SUMMARY_LIMIT })).total as number };
    } catch (e) {
      return { available: alertsFailure(e, false, "").kind !== "unavailable", count: 0 };
    }
  });
  // Hidden when the server does not have it
  const leaves = useLoad(id, fetchPendingLeaves);

  const days = useMemo(() => schedule.data && planDays(now, { ...schedule.data, teacherId: id }), [schedule.data, now, id]);
  const today = days?.today ?? [];
  const canMark = (l: DayLesson) => !l.off && l.sessionStatus !== "pending" && phaseOf(l, minute) !== "next";
  const started = today.filter(canMark);
  const marked = useLoad(started.length ? `${localDateKey(now)}|${started.map((l) => l.key).join()}` : undefined, () =>
    markedLessons(now, started, today),
  );

  const loadRest = useCallback(
    () => Promise.all([fetchUnreadCount(), fetchMyRatings(), TEACHER_PAYROLL_ENABLED ? fetchMyPayouts() : undefined]),
    [fetchUnreadCount, fetchMyRatings, fetchMyPayouts],
  );
  useEffect(() => {
    void loadRest();
  }, [loadRest]);
  // Back from marking attendance or from grading
  useOnReturn(() => {
    void marked.reload();
    void homework.reload();
    void leaves.reload();
  });
  const refresh = () => Promise.all([schedule.reload(), homework.reload(), alerts.reload(), leaves.reload(), marked.reload(), loadRest()]);

  const nearest = days && nearestLesson(days.ahead);
  const classes = schedule.data?.classes ?? [];
  const own = classes.filter((c) => refId(c.teacherId) === id);
  const waiting = homework.data?.reduce((sum, r) => sum + r.ungraded, 0);
  const rating = myRatings?.stats?.averageRating;
  const openDay = () => openSchedule(now);
  const numberOf = (n: number | undefined) => (n === undefined ? "—" : String(n));

  const stats: Stat[] = [
    { icon: "book", tone: "brand", value: schedule.data ? String(own.length) : "—", label: "Lớp đang dạy", onPress: () => router.push("/(tabs)/classes") },
    { icon: "calendar", tone: "green", value: numberOf(days?.weekLeft), label: "Buổi còn lại tuần này", onPress: openDay },
    { icon: "create", tone: "amber", value: numberOf(waiting), label: "Bài chờ chấm", onPress: () => router.push("/assignments") },
  ];
  // Hidden until enough people have rated: no number that is not one
  if (rating) stats.push({ icon: "star", tone: "violet", value: formatRating(rating), label: "Điểm đánh giá", onPress: () => router.push("/(tabs)/evaluations") });

  const payslips = myPayouts.filter((p) => p.status === "notified").length;
  const others: Shortcut[] = [
    { icon: "refresh-circle", tone: "amber", label: "Buổi bù", onPress: () => router.push("/makeup") },
    { icon: "school", tone: "brand", label: "Lớp học", onPress: () => router.push("/(tabs)/classes") },
    { icon: "star", tone: "violet", label: "Đánh giá của tôi", onPress: () => router.push("/(tabs)/evaluations") },
    { icon: "warning", tone: "red", label: "Sự cố", onPress: () => router.push("/incidents-report") },
  ];
  if (TEACHER_PAYROLL_ENABLED) others.push({ icon: "cash", tone: "green", label: "Tiền lương", badge: payslips, onPress: () => router.push("/payroll") });
  if (alerts.data?.available)
    others.push({ icon: "alert-circle", tone: "red", label: "Cảnh báo vắng", badge: alerts.data.count, onPress: () => router.push("/attendance/alerts") });

  const openLeaves = () => router.push("/leave");
  if (leaves.data !== null) others.unshift({ icon: "document-text", tone: "brand", label: "Đơn xin nghỉ", badge: leaves.data, onPress: openLeaves });

  const studentsOf = (l: DayLesson) => classes.find((c) => c._id === l.classId)?.studentIds?.length;
  const endOf = (l: DayLesson) => {
    if (l.off || l.sessionStatus === "pending") return <Chip text={l.tag ?? "Nghỉ"} />;
    if (!canMark(l)) return <Chip text="Sắp tới" />;
    if (marked.data?.[l.key]) return <Chip text="Đã điểm danh" tone="green" />;
    if (!marked.data && !marked.failed) return undefined;
    // `now` is the Vietnam clock for the calendar; the windows need the real time
    const real = new Date();
    const marking = lessonMarking(now, { startTime: hhmm(l.from), endTime: hhmm(l.to) }, attendanceRules());
    const state = stateOf(marking, real);
    if (state === "locked") return <Chip text="Đã khoá" />;
    const next = nextWindow(marking, real);
    if (state === "paused" && next) return <Chip text={`Mở lại ${clockText(next.opensAt, real)}`} tone="amber" />;
    return <RowButton text="Điểm danh" label={`Điểm danh ${l.name}, ${hhmm(l.from)}`} onPress={openDay} />;
  };

  return (
    <HomePage
      greeting={lessonGreeting("teacher", user ? getUserDisplayName(user) : undefined, days?.today ?? null, minute)}
      onRefresh={refresh}
      strip={
        <TodayStrip
          title="Hôm nay"
          groups={days && [{ items: today.map((l) => stripItem(l, minute)) }]}
          line={nextLine(today, minute, "dạy")}
          empty={`Hôm nay không có buổi dạy. ${nearest ? nearest.text : "7 ngày tới chưa có buổi dạy."}`}
          now={minute}
          failed={schedule.failed}
          onRetry={schedule.reload}
          onOpen={() => openSchedule(today.length ? now : (nearest?.day ?? now))}
        />
      }
    >
      {!!leaves.data && (
        <HomeCard title="Đơn xin nghỉ">
          <HomeRow
            lead={<IconTile name="document-text" tone="brand" />}
            title={`${leaves.data} đơn chờ duyệt`}
            detail="Phụ huynh xin nghỉ cho con"
            end={<RowButton text="Xem" label={`Xem ${leaves.data} đơn xin nghỉ chờ duyệt`} onPress={openLeaves} />}
            onPress={openLeaves}
          />
        </HomeCard>
      )}
      <Shortcuts
        items={[
          { icon: "checkbox", tone: "green", label: "Điểm danh", onPress: openDay },
          { icon: "create", tone: "amber", label: "Chấm bài", onPress: () => router.push("/assignments") },
          { icon: "calendar", tone: "brand", label: "Lịch dạy", onPress: openDay },
          { icon: "folder-open", tone: "violet", label: "Tài liệu", onPress: () => router.push("/(tabs)/materials") },
        ]}
      />
      <StatBoxes items={stats} />
      <HomeCard
        title="Buổi dạy hôm nay"
        loading={!schedule.data && schedule.loading}
        failed={!schedule.data && schedule.failed}
        onRetry={schedule.reload}
        empty={!today.length && "Hôm nay bạn không có buổi dạy."}
      >
        {today.map((l) => {
          const students = studentsOf(l);
          return (
            <HomeRow
              key={l.key}
              lead={<SubjectTile subject={l.subject} off={l.off} />}
              title={`${hhmm(l.from)}, ${l.name}`}
              detail={upper([roomText(l.room), students ? `${students} học sinh` : "", l.off || l.unsure ? "" : l.tag].filter(Boolean).join(", "))}
              end={endOf(l)}
              onPress={openDay}
            />
          );
        })}
      </HomeCard>
      <HomeCard
        title="Bài chờ chấm"
        action={{ label: "Xem tất cả", onPress: () => router.push("/assignments") }}
        loading={!homework.data && homework.loading}
        failed={!homework.data && homework.failed}
        onRetry={homework.reload}
        empty={homework.data?.length === 0 && "Không còn bài nào chờ chấm."}
      >
        {homework.data?.slice(0, 3).map((r) => {
          const subject = classes.find((c) => c._id === r.classId)?.subject;
          return (
            <HomeRow
              key={r.id}
              lead={subject ? <SubjectTile subject={subject} /> : <IconTile name="create" tone="amber" />}
              title={r.title}
              detail={`${r.className}. ${gradingText(r)}`}
              below={r.total ? <Bar part={(r.graded ?? 0) / r.total} /> : undefined}
              onPress={() => router.push({ pathname: "/assignments/submissions/[id]", params: { id: r.id } })}
            />
          );
        })}
      </HomeCard>

      <HomeCard title="Mục khác">
        <Shortcuts items={others} />
      </HomeCard>
      <PushPromptCard />
      <HomeCard title="Thống kê">
        <Figures
          items={[
            { value: schedule.data && id ? String(taughtThisMonth(schedule.data.sessions, id, now)) : "—", label: "Đã dạy tháng này" },
            { value: schedule.data ? String(countDistinctStudents(own)) : "—", label: "Học sinh trong các lớp" },
            { value: formatRating(rating), label: "Đánh giá" },
          ]}
        />
      </HomeCard>
      <MyClasses classes={classes} loading={schedule.loading} failed={schedule.failed} onRetry={schedule.reload} />
    </HomePage>
  );
}
