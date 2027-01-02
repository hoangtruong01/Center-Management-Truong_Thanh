import { useEffect, useMemo, useRef, useState } from "react";
import { router } from "expo-router";
import PushPromptCard from "@/components/push/PushPromptCard";
import SavedCopyNote from "@/components/SavedCopyNote";
import { IconTile, SubjectTile } from "@/components/ui/icons";
import { fetchStudentAssignments, formatDue } from "@/lib/assignments/api";
import { averageText } from "@/lib/grades/summary";
import { useStudentGrades } from "@/lib/grades/use-student-grades";
import { openHomework, planDays } from "@/lib/home/cards";
import { useOwnLearning } from "@/lib/learning/use-own-learning";
import { onVnClock } from "@/lib/home/day-lessons";
import { openSchedule } from "@/lib/home/open-schedule";
import {
  dueLabel,
  lessonGreeting,
  minutesOf,
  nearestLesson,
  nextLine,
  remaining,
  stripItem,
  weekMarks,
} from "@/lib/home/today";
import { rateText, useAttendanceRate, useWeekRecords } from "@/lib/home/use-attendance";
import { useLoad } from "@/lib/home/use-load";
import { useNow, useOnReturn } from "@/lib/home/use-now";
import { addDays, vnClock, vnWeekRange } from "@/lib/home/vn-clock";
import { pendingSummary } from "@/lib/payments/children-summary";
import { localDateKey } from "@/lib/schedule/cancelled-slots";
import { loadStudentWeek } from "@/lib/schedule/student-weeks";
import { getUserDisplayName, useAuthStore, useClassesStore, useNotificationsStore, usePaymentRequestsStore } from "@/lib/stores";
import { LearningCard } from "@/components/learning/LearningCard";
import { Chip, HomeCard, HomeRow } from "./HomeCard";
import { HomePage } from "./HomePage";
import { FeeBanner, MyClasses, StreakCard } from "./Kept";
import LearningProgress from "./LearningProgress";
import { Shortcuts, StatBoxes } from "./Tiles";
import { TodayStrip } from "./TodayStrip";
import { WeekDays } from "./WeekCard";

export function StudentHome() {
  const user = useAuthStore((s) => s.user);
  const id = user?._id;
  const fetchUnreadCount = useNotificationsStore((s) => s.fetchUnreadCount);
  const { myRequests, fetchMyRequests } = usePaymentRequestsStore();
  const now = useNow();
  const minute = minutesOf(now);
  const [version, setVersion] = useState(0);

  const force = useRef(false);
  const schedule = useLoad(id && `${id}|${localDateKey(now)}`, async () => {
    const store = useClassesStore.getState();
    const [, ...weeks] = await Promise.all([
      store.fetchClasses(),
      ...[0, 7].map((n) => loadStudentWeek(id as string, vnWeekRange(addDays(now, n)), force.current)),
    ]);
    const { classes, error } = useClassesStore.getState();
    if (error) throw new Error(error);
    return { classes: classes.filter((c) => c.studentIds?.includes(id as string)), sessions: onVnClock(weeks.flat()) };
  });
  const homework = useLoad(id, () => fetchStudentAssignments(id as string));
  const rate = useAttendanceRate(id);
  const week = useWeekRecords(id, now);
  const grades = useStudentGrades();
  const learning = useOwnLearning(id, schedule.data?.classes.length === 0, version);
  const loadGrades = grades.load;

  useEffect(() => {
    void fetchUnreadCount();
    void fetchMyRequests();
    if (id) void loadGrades(id);
  }, [id, fetchUnreadCount, fetchMyRequests, loadGrades]);
  // Back from handing something in
  useOnReturn(() => void homework.reload());

  const refresh = async () => {
    force.current = true;
    setVersion((v) => v + 1);
    await Promise.all([
      schedule.reload(),
      homework.reload(),
      rate.reload(),
      week.reload(),
      fetchUnreadCount(),
      fetchMyRequests(),
      id ? loadGrades(id) : undefined,
    ]);
    force.current = false;
  };

  const days = useMemo(() => schedule.data && planDays(now, { ...schedule.data, learner: true }), [schedule.data, now]);
  const nearest = days && nearestLesson(days.ahead);
  const open = homework.data && openHomework(homework.data.items);
  const fees = pendingSummary(myRequests);
  const numberOf = (n: number | undefined) => (n === undefined ? "—" : String(n));

  return (
    <HomePage
      greeting={lessonGreeting("student", user ? getUserDisplayName(user) : undefined, days?.today ?? null, minute)}
      onRefresh={refresh}
      strip={
        <TodayStrip
          title="Hôm nay"
          groups={days && [{ items: days.today.map((l) => stripItem(l, minute)) }]}
          line={nextLine(days?.today ?? [], minute)}
          empty={`Hôm nay không có buổi học. ${nearest ? nearest.text : "7 ngày tới chưa có buổi học."}`}
          now={minute}
          failed={schedule.failed}
          onRetry={schedule.reload}
          onOpen={() => openSchedule(days?.today.length ? now : (nearest?.day ?? now))}
        />
      }
    >
      <SavedCopyNote kind="schedule" />
      <LearningCard now={learning} name={user ? getUserDisplayName(user) : ""} parent={false} />
      <Shortcuts
        items={[
          { icon: "calendar", tone: "brand", label: "Lịch học", onPress: () => openSchedule(now) },
          { icon: "create", tone: "amber", label: "Bài tập", onPress: () => router.push("/assignments") },
          { icon: "ribbon", tone: "violet", label: "Điểm số", onPress: () => router.push("/grades") },
          { icon: "folder-open", tone: "green", label: "Tài liệu", onPress: () => router.push("/(tabs)/materials") },
        ]}
      />
      <StatBoxes
        items={[
          { icon: "calendar", tone: "brand", value: numberOf(days?.weekLeft), label: "Buổi còn lại tuần này", onPress: () => openSchedule(now) },
          { icon: "create", tone: "amber", value: numberOf(open?.length), label: "Bài chưa nộp", onPress: () => router.push("/assignments") },
          { icon: "star", tone: "violet", value: grades.average == null ? "—" : averageText(grades.average), label: "Điểm trung bình", onPress: () => router.push("/grades") },
          { icon: "checkmark-circle", tone: "green", value: rateText(rate.data), label: "Chuyên cần", onPress: () => router.push("/attendance") },
        ]}
      />
      <HomeCard
        title="Bài cần nộp"
        action={{ label: "Xem tất cả", onPress: () => router.push("/assignments") }}
        loading={!homework.data && homework.loading}
        failed={!homework.data && homework.failed}
        onRetry={homework.reload}
        empty={open?.length === 0 && "Bạn đã nộp hết bài."}
      >
        {open?.slice(0, 3).map(({ assignment: a }) => {
          const due = vnClock(a.dueDate);
          const { text, tone } = dueLabel(due, now);
          // The list of homework says which class, not which subject
          const subject = a.subjectName || schedule.data?.classes.find((c) => c._id === a.classId)?.subject;
          return (
            <HomeRow
              key={a._id}
              lead={subject ? <SubjectTile subject={subject} /> : <IconTile name="create" tone="amber" />}
              title={a.title}
              detail={`${a.className}, hạn ${formatDue(due)}`}
              end={<Chip text={text} tone={tone} />}
              onPress={() => router.push({ pathname: "/assignments/[id]", params: { id: a._id } })}
            />
          );
        })}
      </HomeCard>
      <HomeCard
        title="Chuyên cần tuần này"
        loading={!week.data && week.loading}
        rows={1}
        failed={!week.data && week.failed}
        onRetry={week.reload}
      >
        <WeekDays {...weekMarks(week.data ?? [], now, remaining(days?.today ?? [], minute).length)} />
      </HomeCard>

      <FeeBanner {...fees} />
      <HomeCard title="Mục khác">
        <Shortcuts
          items={[
            { icon: "school", tone: "brand", label: "Lớp học", onPress: () => router.push("/(tabs)/classes") },
            { icon: "wallet", tone: "green", label: "Thanh toán", badge: fees.count, onPress: () => router.push("/(tabs)/payments") },
            { icon: "trophy", tone: "amber", label: "Xếp hạng", onPress: () => router.push("/leaderboard") },
            { icon: "star", tone: "violet", label: "Đánh giá GV", onPress: () => router.push("/(tabs)/evaluations") },
            { icon: "warning", tone: "red", label: "Sự cố", onPress: () => router.push("/incidents-report") },
          ]}
        />
      </HomeCard>
      <StreakCard ownerId={id} version={version} />
      <PushPromptCard />
      <MyClasses classes={schedule.data?.classes ?? []} loading={schedule.loading} failed={schedule.failed} onRetry={schedule.reload} />
      <LearningProgress grades={grades} />
    </HomePage>
  );
}
