"use client";

import { useCallback, useMemo } from "react";
import TodayStrip from "@/components/overview/today-strip";
import PageHeading from "@/components/shell/page-heading";
import { pathOf } from "@/lib/navigation";
import { familyDays, familyUpcoming, fetchFamilySchedule } from "@/lib/overview/family";
import { minutesOf, nearestLesson, nextLine, parentGreeting } from "@/lib/overview/today";
import { useLoad } from "@/lib/overview/use-load";
import { useNow, useOnNewDay } from "@/lib/overview/use-now";
import { scheduleDayHref } from "@/lib/schedule/day-link";
import { useParentDashboardStore } from "@/lib/stores/parent-dashboard-store";

const SCHEDULE = pathOf("parent", "schedule");

/** Câu chào và dải "Hôm nay" của mọi con, không đổi khi phụ huynh chọn con khác (UXW-10). */
export default function FamilyToday({ parentName }: { parentName: string }) {
  const now = useNow();
  const minute = minutesOf(now);
  const { data, error, parentId, classesByChild, fetchDashboardData, selectChild } =
    useParentDashboardStore();
  const children = data?.children;
  const learners = useMemo(() => children?.filter((child) => !child.archivedAt), [children]);
  const learnerIds = learners?.map(({ _id }) => _id).join();
  const load = useCallback(() => {
    // Lớp của con đang chọn đã có trong store
    const current = useParentDashboardStore.getState().data?.child?._id;
    return fetchFamilySchedule((learnerIds ?? "").split(",").filter((id) => id !== current));
  }, [learnerIds]);
  const schedule = useLoad(learnerIds ? load : null);
  useOnNewDay(now, schedule.retry);

  const family = useMemo(() => {
    if (!learners || !schedule.data || schedule.failed) return null;
    const classes = { ...schedule.data.classes, ...classesByChild };
    if (learners.some(({ _id }) => !classes[_id])) return null;
    return familyDays(learners, { ...schedule.data, classes }, now);
  }, [learners, schedule.data, schedule.failed, classesByChild, now]);
  const greeting = <PageHeading text={parentGreeting(parentName, family)} />;

  // Chưa có con đang học: thẻ bên dưới đã nói rõ
  if (learners?.length === 0) return greeting;

  const isMany = (learners?.length ?? 0) > 1;
  const today =
    family?.flatMap(({ short, today }) =>
      today.map((lesson) => (isMany ? { ...lesson, name: `${short}: ${lesson.name}` } : lesson)),
    ) ?? [];
  const nearest = nearestLesson(family ? familyUpcoming(family) : [], now);
  const openChild = (id: string) => {
    const child = children?.find(({ _id }) => _id === id);
    if (child && child._id !== data?.child?._id) void selectChild(child);
  };

  return (
    <>
      {greeting}
      <TodayStrip
        title={isMany ? "Lịch các con hôm nay" : "Hôm nay"}
        groups={
          family &&
          family.map((child) => ({
            name: isMany ? child.short : undefined,
            lessons: child.today,
            onOpen: () => openChild(child.id),
          }))
        }
        failed={schedule.failed || (!family && !!error)}
        onRetry={() => {
          schedule.retry();
          if (error && parentId) void fetchDashboardData(parentId);
        }}
        line={nextLine(today, minute)}
        empty={{ text: nearest.text, href: scheduleDayHref(SCHEDULE, nearest.day) }}
        href={scheduleDayHref(SCHEDULE, now)}
        now={minute}
      />
    </>
  );
}
