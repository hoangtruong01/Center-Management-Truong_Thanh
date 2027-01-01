"use client";

import { useEffect, useRef, type ReactNode } from "react";
import { useSearchParams } from "next/navigation";
import { ChevronRight } from "lucide-react";
import LearningCard from "@/components/learning/learning-card";
import PastClassView from "@/components/learning/past-class-view";
import { LoadFailed, OverviewCard, OverviewNote, OverviewRow } from "@/components/overview/overview-ui";
import { SubjectTile } from "@/components/ui/icon";
import type { LearningState, PastClass } from "@/lib/learning/api";
import { isLearning, studiedText } from "@/lib/learning/family";
import type { PastClasses } from "@/lib/learning/use-past-classes";

const PARAM = "lop";

interface LearningProgressProps {
  studentId: string;
  name: string;
  question: string;
  state: LearningState;
  pastClasses: PastClasses;
  /** Phần tiến độ vốn có. */
  children: ReactNode;
}

/**
 * Bọc màn Tiến độ: thêm trạng thái học và "Lớp đã học". Lớp đang xem nằm trên địa chỉ (`?lop=<mã>`).
 * Em không còn đi học thì lớp đã học đứng trên, vì đó là phần cần xem.
 */
export default function LearningProgress({
  studentId,
  name,
  question,
  state,
  pastClasses,
  children,
}: LearningProgressProps) {
  const opened = useSearchParams().get(PARAM);
  const { items, failed, retry } = pastClasses;
  const shown = items?.find((item) => item.enrollmentId === opened);
  const list = useRef<HTMLDivElement>(null);
  const lastShown = useRef(shown?.enrollmentId);

  // Quay lại danh sách thì tiêu điểm về đúng lớp vừa xem.
  useEffect(() => {
    const before = lastShown.current;
    lastShown.current = shown?.enrollmentId;
    if (before && !shown) list.current?.querySelector<HTMLElement>(`a[href$="=${before}"]`)?.focus();
  }, [shown]);

  if (shown) return <PastClassView key={shown.enrollmentId} studentId={studentId} item={shown} />;

  const isActive = isLearning(state);
  const past = failed ? (
    <OverviewCard title="Lớp đã học">
      <LoadFailed onRetry={retry}>Chưa tải được lớp đã học.</LoadFailed>
    </OverviewCard>
  ) : (
    items && (!isActive || items.length > 0) && <PastClassList items={items} />
  );

  return (
    <div ref={list} className="space-y-4">
      {!isActive && <LearningCard name={name} state={state} question={question} />}
      {!isActive && past}
      {children}
      {isActive && past}
    </div>
  );
}

function PastClassList({ items }: { items: PastClass[] }) {
  return (
    <OverviewCard title="Lớp đã học">
      {items.length === 0 ? (
        <OverviewNote>Chưa có dữ liệu lớp đã học để xem lại.</OverviewNote>
      ) : (
        <ul>
          {items.map((item) => (
            <OverviewRow
              key={item.enrollmentId}
              href={`?${PARAM}=${encodeURIComponent(item.enrollmentId)}`}
              lead={<SubjectTile subject={item.subject || item.className} />}
              title={item.className}
              detail={studiedText(item)}
            >
              <ChevronRight aria-hidden className="h-5 w-5 shrink-0 text-gray-500" />
            </OverviewRow>
          ))}
        </ul>
      )}
    </OverviewCard>
  );
}
