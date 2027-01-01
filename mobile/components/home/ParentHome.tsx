import { useEffect, useMemo, useState } from "react";
import { StyleSheet, View } from "react-native";
import { router } from "expo-router";
import ChildSelector from "@/components/ChildSelector";
import PushPromptCard from "@/components/push/PushPromptCard";
import { LearningCard } from "@/components/learning/LearningCard";
import SavedCopyNote from "@/components/SavedCopyNote";
import { IconTile, SubjectTile } from "@/components/ui/icons";
import api from "@/lib/api";
import { childLinkText } from "@/lib/children/link-status";
import { compactMoney, moneyText } from "@/lib/format/numbers";
import { formatDateVN, toDate } from "@/lib/format/date";
import { averageText, scoreText } from "@/lib/grades/summary";
import { useStudentGrades } from "@/lib/grades/use-student-grades";
import { familyDays, feeRows, gradeTitle, gradeTone, latestGrades } from "@/lib/home/cards";
import { learningNow } from "@/lib/learning/status";
import { onVnClock } from "@/lib/home/day-lessons";
import { openSchedule } from "@/lib/home/open-schedule";
import { feeDueLabel, givenName, minutesOf, nearestLesson, nextLine, parentGreeting, stripItem } from "@/lib/home/today";
import { rateText, useAttendanceRate } from "@/lib/home/use-attendance";
import { useLoad } from "@/lib/home/use-load";
import { useNow } from "@/lib/home/use-now";
import { addDays, vnClock, vnWeekRange } from "@/lib/home/vn-clock";
import { familySummary, pendingSummary } from "@/lib/payments/children-summary";
import { localDateKey } from "@/lib/schedule/cancelled-slots";
import { getUserDisplayName, useAuthStore, useChildrenStore, useNotificationsStore, usePaymentRequestsStore } from "@/lib/stores";
import { normalizeClass } from "@/lib/stores/classes-store";
import { Chip, HomeCard, HomeRow, RowButton } from "./HomeCard";
import { HomePage } from "./HomePage";
import { StreakCard } from "./Kept";
import LearningProgress from "./LearningProgress";
import { Shortcuts, StatBoxes } from "./Tiles";
import { TodayStrip } from "./TodayStrip";

const listOf = (data: unknown) => (Array.isArray(data) ? data : []);
const openFees = () => router.push("/(tabs)/payments");

export function ParentHome() {
  const user = useAuthStore((s) => s.user);
  const id = user?._id;
  const fetchUnreadCount = useNotificationsStore((s) => s.fetchUnreadCount);
  const { childrenRequests, fetchChildrenRequests, error: feesError, isLoading: feesLoading } = usePaymentRequestsStore();
  const { children, selectedChild, fetchChildren, isLoading, loadFailed, parentId } = useChildrenStore();
  const childId = selectedChild?._id;
  const childrenKnown = !!id && parentId === id;
  const now = useNow();
  const minute = minutesOf(now);
  const [version, setVersion] = useState(0);

  const learners = childrenKnown ? children.filter((c) => !c.archivedAt).map((c) => c._id) : null;
  // Sessions come for all children at once; classes only for the child asked for
  const schedule = useLoad(learners ? `${id}|${learners.join()}|${localDateKey(now)}` : undefined, async () => {
    const ids = learners ?? [];
    const [sessions, ...lists] = await Promise.all([
      api.get("/sessions/schedule", {
        params: { startDate: vnWeekRange(now).startDate, endDate: vnWeekRange(addDays(now, 7)).endDate },
      }),
      ...ids.map((studentId) => api.get("/classes", { params: { studentId } })),
    ]);
    const classesOf = new Map(ids.map((child, i) => [child, listOf(lists[i].data).map(normalizeClass)]));
    return { classesOf, sessions: onVnClock(listOf(sessions.data)) };
  });
  const rate = useAttendanceRate(childId, childId);
  const grades = useStudentGrades();
  const loadGrades = grades.load;

  useEffect(() => {
    void fetchUnreadCount();
    if (id) void fetchChildren(id);
    void fetchChildrenRequests();
  }, [id, fetchUnreadCount, fetchChildren, fetchChildrenRequests]);
  useEffect(() => {
    if (childId) void loadGrades(childId);
  }, [childId, loadGrades]);

  const refresh = async () => {
    setVersion((v) => v + 1);
    await Promise.all([
      schedule.reload(),
      rate.reload(),
      fetchUnreadCount(),
      id ? fetchChildren(id) : undefined,
      fetchChildrenRequests(),
      childId ? loadGrades(childId) : undefined,
    ]);
  };

  const family = useMemo(() => {
    if (!schedule.data || !childrenKnown) return null;
    return familyDays(now, children.filter((c) => !c.archivedAt), schedule.data.classesOf, schedule.data.sessions);
  }, [schedule.data, childrenKnown, children, now]);

  const many = (family?.length ?? 0) > 1;
  const today = family?.flatMap((c) => c.today.map((l) => ({ ...l, ...(many ? { who: c.short } : {}) }))) ?? [];
  // The day before the name of a child: everyone's lessons of one day are looked at together
  const nearest = nearestLesson(
    [0, 1, 2, 3, 4, 5].map((i) => ({
      day: addDays(now, i + 1),
      lessons: (family ?? [])
        .flatMap((c) => c.ahead[i].lessons.map((l) => (many ? { ...l, name: `${c.short} học ${l.name}` } : l)))
        .sort((a, b) => a.from - b.from),
    })),
  );
  const childClasses = childId ? schedule.data?.classesOf.get(childId) : undefined;
  const familyFees = familySummary(childrenRequests);
  const ownFees = childrenRequests.find((c) => c.studentId === childId);
  const { rows: fees, hidden } = feeRows(childrenRequests);
  const childName = givenName(selectedChild?.name) || "con";
  const noChild = childrenKnown && children.length === 0;
  const latest = latestGrades(grades.records);

  return (
    <HomePage
      greeting={parentGreeting(user ? getUserDisplayName(user) : undefined, family?.map((c) => ({ name: c.name, lessons: c.today })) ?? null)}
      onRefresh={refresh}
      strip={
        <TodayStrip
          title={many ? "Lịch các con hôm nay" : "Hôm nay"}
          groups={family && (family.length ? family.map((c) => ({ name: many ? c.short : undefined, items: c.today.map((l) => stripItem(l, minute)) })) : [{ items: [] }])}
          line={nextLine(today, minute)}
          empty={
            noChild
              ? childLinkText({ isLoading, loadFailed, loadedParentId: parentId, userId: id })
              : `Hôm nay không có buổi học. ${nearest ? nearest.text : "7 ngày tới chưa có buổi học."}`
          }
          now={minute}
          failed={schedule.failed || loadFailed}
          onRetry={refresh}
          onOpen={() => openSchedule(today.length ? now : (nearest?.day ?? now))}
        />
      }
    >
      <SavedCopyNote kind="fees" />
      <Shortcuts
        items={[
          { icon: "calendar", tone: "brand", label: "Lịch học", onPress: () => openSchedule(now) },
          { icon: "wallet", tone: "amber", label: "Học phí", badge: familyFees.count, onPress: openFees },
          { icon: "trending-up", tone: "violet", label: "Tiến độ", onPress: () => router.push("/grades") },
          { icon: "chatbubbles", tone: "green", label: "Giáo viên", onPress: () => router.push("/(tabs)/incidents") },
        ]}
      />
      <View style={styles.wide}>
        <ChildSelector />
      </View>
      <LearningCard now={learningNow(selectedChild)} name={selectedChild?.name ?? ""} parent />
      <StatBoxes
        items={[
          { icon: "book", tone: "brand", value: childClasses ? `${childClasses.length} lớp` : "—", label: `${childName} đang học`, onPress: () => router.push("/(tabs)/classes") },
          { icon: "checkmark-circle", tone: "green", value: rateText(rate.data), label: "Chuyên cần", onPress: () => router.push("/attendance") },
          { icon: "star", tone: "violet", value: grades.average == null ? "—" : averageText(grades.average), label: "Điểm trung bình", onPress: () => router.push("/grades") },
          { icon: "wallet", tone: "amber", value: ownFees ? compactMoney(pendingSummary(ownFees.requests).amount) : "—", label: `${childName} cần đóng`, onPress: openFees },
        ]}
      />
      <HomeCard
        title="Học phí"
        action={{ label: "Xem tất cả", onPress: openFees }}
        loading={feesLoading && childrenRequests.length === 0}
        failed={!!feesError && childrenRequests.length === 0}
        onRetry={fetchChildrenRequests}
        empty={fees.length === 0 && "Chưa có khoản học phí nào."}
      >
        {fees.map(({ fee, child, open }, i) => {
          const due = toDate(fee.dueDate);
          const label = open && due ? feeDueLabel(vnClock(due), now) : null;
          const when = open ? (due ? `hạn ${formatDateVN(due)}` : "chưa có hạn") : `đóng ngày ${formatDateVN(fee.paidAt)}`;
          return (
            <HomeRow
              key={fee._id}
              lead={<SubjectTile subject={fee.classSubject ?? ""} />}
              title={fee.title || fee.className}
              detail={[[child, fee.title && fee.className].filter(Boolean).join(", "), `${moneyText(fee.finalAmount)}, ${when}`].filter(Boolean).join(". ")}
              below={label && label.tone !== "gray" ? <View style={styles.due}><Chip {...label} /></View> : undefined}
              end={
                open ? (
                  <RowButton text="Thanh toán" label={`Thanh toán ${fee.title || fee.className}`} main={i === 0} onPress={openFees} />
                ) : (
                  <Chip text="Đã thanh toán" tone="green" />
                )
              }
              onPress={openFees}
            />
          );
        })}
        {hidden > 0 && <HomeRow title={`Xem thêm ${hidden} khoản chưa đóng`} onPress={openFees} />}
      </HomeCard>
      <HomeCard
        title={`Điểm mới của ${childName}`}
        action={{ label: "Xem tất cả", onPress: () => router.push("/grades") }}
        loading={grades.loading && latest.length === 0}
        failed={grades.failed && latest.length === 0}
        onRetry={() => childId && loadGrades(childId)}
        empty={latest.length === 0 && "Chưa có điểm nào."}
      >
        {latest.map((g) => (
          <HomeRow
            key={g._id}
            lead={<IconTile name="ribbon" tone="violet" />}
            title={gradeTitle(g)}
            detail={`${g.classId?.name ?? "Lớp học"}, ${formatDateVN(g.gradedAt)}`}
            end={<Chip text={scoreText(g)} tone={gradeTone(g)} />}
          />
        ))}
      </HomeCard>

      <HomeCard title="Mục khác">
        <Shortcuts
          items={[
            { icon: "document-text", tone: "violet", label: "Xin nghỉ", onPress: () => router.push("/leave") },
            { icon: "school", tone: "brand", label: "Lớp học", onPress: () => router.push("/(tabs)/classes") },
            { icon: "create", tone: "amber", label: "Bài tập của con", onPress: () => router.push("/assignments") },
            { icon: "checkmark-circle", tone: "green", label: "Chuyên cần", onPress: () => router.push("/attendance") },
            { icon: "trophy", tone: "amber", label: "Xếp hạng", onPress: () => router.push("/leaderboard") },
            { icon: "warning", tone: "red", label: "Sự cố", onPress: () => router.push("/incidents-report") },
          ]}
        />
      </HomeCard>
      {childId && <StreakCard ownerId={childId} studentId={childId} version={version} />}
      <PushPromptCard />
      <HomeCard
        title="Thông tin con"
        action={{ label: "Xem chi tiết", onPress: () => router.push("/(tabs)/classes") }}
        empty={noChild && childLinkText({ isLoading, loadFailed, loadedParentId: parentId, userId: id })}
      >
        <HomeRow
          lead={<IconTile name="person" tone="brand" />}
          title={selectedChild?.name || "Con của bạn"}
          detail={childClasses && (childClasses.length ? `Đang theo học ${childClasses.length} lớp` : "Hiện không học lớp nào")}
        />
      </HomeCard>
      <LearningProgress grades={grades} />
    </HomePage>
  );
}

const styles = StyleSheet.create({
  /** The picker keeps its own 16 points on each side. */
  wide: { marginHorizontal: -16, marginBottom: -8 },
  due: { flexDirection: "row", marginTop: 4 },
});
