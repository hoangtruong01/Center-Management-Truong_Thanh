"use client";

import {
  useEffect,
  useEffectEvent,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type CSSProperties,
} from "react";
import Link from "next/link";
import { Check, CircleCheck } from "lucide-react";
import { LoadFailed } from "@/components/overview/overview-ui";
import styles from "@/components/overview/today-strip.module.css";
import { Icon } from "@/components/ui/icon";
import { Skeleton, SkeletonRegion } from "@/components/ui/skeleton";
import { subjectLook } from "@/lib/constants/subjects";
import {
  blockIn,
  frameOf,
  hhmm,
  lessonLabel,
  phaseOf,
  placeIn,
  roomName,
  stripRows,
  sunIn,
  type DayLesson,
  type Phase,
  type StripGroup,
} from "@/lib/overview/today";
import { cn } from "@/lib/utils";

/** Hiệu ứng mở đầu chỉ chạy một lần mỗi lần mở web. */
let hasOpened = false;

type Vars = CSSProperties & Record<`--${string}`, string | number>;

const LINK =
  "font-semibold text-blue-700 hover:underline focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-500";

interface TodayStripProps {
  title: string;
  /** null khi đang tải hoặc tải lỗi. */
  groups: StripGroup[] | null;
  failed: boolean;
  onRetry: () => void;
  /** Dòng dưới tiêu đề: buổi kế tiếp. */
  line: string;
  /** Câu thay cho dải khi hôm nay không có buổi, và ngày để mở ở màn Lịch. */
  empty: { text: string; href: string };
  /** Màn Lịch của hôm nay. */
  href: string;
  /** Số phút từ 0 giờ, giờ Việt Nam. */
  now: number;
}

/** Dải "Hôm nay" ở đầu Tổng quan (UXW-10). */
export default function TodayStrip({
  title,
  groups,
  failed,
  onRetry,
  line,
  empty,
  href,
  now,
}: TodayStripProps) {
  const id = useId();
  const isEmpty = groups?.every(({ lessons }) => lessons.length === 0);

  return (
    <section aria-labelledby={id} className="overflow-hidden rounded-[20px] bg-white">
      <div className="flex flex-wrap items-baseline gap-x-3.5 gap-y-0.5 px-4 pb-1 pt-4 sm:px-5">
        <h2 id={id} className="text-[17px] font-extrabold text-gray-900">
          {title}
        </h2>
        {groups && !isEmpty && (
          <p className="order-last basis-full text-sm text-gray-600 sm:order-0 sm:basis-auto">{line}</p>
        )}
        <Link
          href={isEmpty ? empty.href : href}
          className={cn(LINK, "ml-auto rounded py-1 text-sm")}
        >
          Xem lịch
        </Link>
      </div>
      {!groups ? (
        failed ? (
          <LoadFailed onRetry={onRetry}>Chưa tải được lịch hôm nay.</LoadFailed>
        ) : (
          <SkeletonRegion label="Đang tải lịch hôm nay..." className="px-4 pb-3.5 pt-12 sm:px-5">
            <Skeleton className="h-15 rounded-xl" />
            <Skeleton className="mt-2 h-5 w-full" />
          </SkeletonRegion>
        )
      ) : isEmpty ? (
        <p className="px-4 pb-4 text-sm text-gray-600 sm:px-5">
          Hôm nay không có buổi học. {empty.text}
        </p>
      ) : (
        <Lanes title={title} groups={groups} href={href} now={now} />
      )}
    </section>
  );
}

function Lanes({ title, groups, href, now }: Pick<TodayStripProps, "title" | "href" | "now"> & { groups: StripGroup[] }) {
  const scroller = useRef<HTMLDivElement>(null);
  const [isOpening] = useState(() => !hasOpened);
  useEffect(() => {
    hasOpened = true;
  }, []);

  const lessons = groups.flatMap((group) => group.lessons);
  const frame = frameOf(lessons);
  const hours = frame.to - frame.from;
  const sun = sunIn(frame, now);
  const { rows, more } = stripRows(groups);
  const isRunning = lessons.some((lesson) => phaseOf(lesson, now) === "now");
  const hasNames = groups.some((group) => group.name);

  // Ngày dài hơn bề ngang điện thoại: mở ở quãng giờ hiện tại. Không đo mặt trời vì nó đang chạy.
  const showNow = useEffectEvent(() => {
    const box = scroller.current;
    if (box) box.scrollLeft = sun.at * box.scrollWidth - box.clientWidth / 2;
  });
  useLayoutEffect(() => showNow(), [frame.from, frame.to]);

  return (
    <div className="px-4 pb-3.5 sm:px-5">
      <div ref={scroller} className={cn("-mx-4 overflow-x-auto px-4 pt-2.5 sm:-mx-5 sm:px-5", isOpening && styles.opening)}>
        <div
          className={cn("relative", hasNames && "sm:pl-20")}
          style={{ minWidth: `${hours * 2.75}rem`, "--at": sun.at } as Vars}
        >
          <div aria-hidden className={styles.arc}>
            <Arc />
            <Arc />
            <span className={styles.sun} />
            {sun.text && (
              <b
                className={cn(
                  styles.hour,
                  sun.at > 0.8 && styles.hourLeft,
                  "rounded-md bg-white px-1.5 py-0.5 text-[13px] leading-none text-gray-900",
                )}
              >
                {sun.text}
              </b>
            )}
          </div>
          <div className="relative space-y-2">
            {rows.map(({ name, isFirst, onOpen, lessons: row }, index) => (
              <div key={`${name ?? ""}-${index}`} className="relative">
                {name && isFirst && (
                  <p className="mb-1 text-[13px] font-bold text-gray-900 sm:absolute sm:inset-y-0 sm:-left-20 sm:mb-0 sm:flex sm:w-18 sm:items-center">
                    <span className="line-clamp-2 wrap-break-word">{name}</span>
                  </p>
                )}
                {row.length === 0 ? (
                  <p className="flex h-15 items-center rounded-xl bg-gray-50 px-3.5 text-[13px] text-gray-600">
                    Không có buổi học
                  </p>
                ) : (
                  <ul aria-label={name ?? title} className="relative h-15 rounded-xl bg-gray-50">
                    {row.map((lesson, i) => {
                      const { left, width } = blockIn(frame, lesson);
                      return (
                        <li
                          key={lesson.key}
                          className={cn(styles.lesson, "@container absolute inset-y-0 pr-0.5")}
                          style={{ left: `${left * 100}%`, width: `${width * 100}%`, "--i": index + i } as Vars}
                        >
                          <LessonBlock lesson={lesson} now={now} href={href} onOpen={onOpen} />
                        </li>
                      );
                    })}
                  </ul>
                )}
              </div>
            ))}
            {!isRunning && sun.text && (
              <span
                aria-hidden
                className="absolute inset-y-0 -ml-px w-0.5 bg-amber-500"
                style={{ left: `${sun.at * 100}%` }}
              />
            )}
          </div>
          <div aria-hidden className="relative mt-2 h-5 text-xs font-semibold text-gray-600">
            {Array.from({ length: hours + 1 }, (_, i) => i)
              .filter((i) => i % 2 === 0 || hours <= 8)
              .map((i) => (
                <span
                  key={i}
                  className={cn(
                    "absolute",
                    i % 2 === 1 && "hidden sm:block",
                    i === hours ? "-translate-x-full" : i > 0 && "-translate-x-1/2",
                  )}
                  style={{ left: `${placeIn(frame, (frame.from + i) * 60) * 100}%` }}
                >
                  {frame.from + i}:00
                </span>
              ))}
          </div>
        </div>
      </div>
      {more && (
        <Link href={href} className={cn(LINK, "inline-flex min-h-10 items-center rounded text-[13px]")}>
          Xem đủ ở Lịch học
        </Link>
      )}
    </div>
  );
}

const Arc = () => (
  <svg viewBox="0 0 100 36" preserveAspectRatio="none">
    <path vectorEffect="non-scaling-stroke" d="M0 32Q50-24 100 32" />
  </svg>
);

const BLOCK: Record<Phase, string> = {
  off: "border border-dashed border-gray-400 bg-white text-gray-700",
  past: "bg-gray-300 text-gray-800",
  now: "text-white ring-2 ring-inset ring-amber-500",
  next: "text-white",
};

function LessonBlock({
  lesson,
  now,
  href,
  onOpen,
}: {
  lesson: DayLesson;
  now: number;
  href: string;
  onOpen?: () => void;
}) {
  const phase = phaseOf(lesson, now);
  const { icon, flat, color } = subjectLook(lesson.subject);
  const isPast = phase === "past";

  return (
    <Link
      href={href}
      onClick={onOpen}
      title={`${lesson.name}, ${hhmm(lesson.from)} đến ${hhmm(lesson.to)}`}
      aria-label={lessonLabel(lesson, now)}
      className={cn(
        "relative flex h-full items-center gap-2.5 overflow-hidden rounded-xl px-1.5 transition-[filter] hover:brightness-95 focus-visible:outline-2 focus-visible:-outline-offset-4 focus-visible:outline-current @min-[9rem]:px-3.5",
        BLOCK[phase],
      )}
      style={phase === "now" || phase === "next" ? { backgroundColor: color } : undefined}
    >
      <Icon
        icon={isPast ? CircleCheck : icon}
        flat={!isPast && flat}
        className="hidden @min-[9rem]:block"
      />
      <span className="min-w-0 text-xs font-semibold leading-4">
        <b className="block truncate text-sm leading-tight">{lesson.name}</b>
        <span className="flex items-center">
          {hhmm(lesson.from)}
          {lesson.room && (
            <span className="hidden truncate @min-[9rem]:inline">, {roomName(lesson.room)}</span>
          )}
          {isPast && <Check aria-hidden className="ml-0.5 h-3 w-3 shrink-0 @min-[9rem]:hidden" strokeWidth={3} />}
        </span>
        {lesson.tag && <span className="block truncate">{lesson.tag}</span>}
      </span>
      {phase === "now" && (
        <span
          aria-hidden
          className="absolute bottom-0 left-0 h-[5px] bg-amber-500"
          style={{ width: `${((now - lesson.from) / (lesson.to - lesson.from)) * 100}%` }}
        />
      )}
    </Link>
  );
}
