import { useState } from "react";
import { Check } from "lucide-react";
import { LoadFailed, OverviewCard, OverviewLoading } from "@/components/overview/overview-ui";
import { ProgressBar } from "@/components/overview/student/streak-card";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { IconTile } from "@/components/ui/icon";
import type { GradeSummary } from "@/lib/grades/grade-summary";
import { studentBadges, type AttendanceStreak, type Badge } from "@/lib/overview/badges";
import type { Loaded } from "@/lib/overview/use-load";
import { cn } from "@/lib/utils";

export default function BadgesCard({
  streak,
  grades,
}: {
  streak: Loaded<AttendanceStreak>;
  grades: GradeSummary | null;
}) {
  const [opened, setOpened] = useState<Badge | null>(null);
  const badges = streak.data ? studentBadges(streak.data, grades) : [];

  return (
    <OverviewCard
      title="Huy hiệu động viên"
      footer={
        badges.length > 0 && (
          <span>
            {badges.filter((badge) => badge.earned).length}/{badges.length} đã đạt
          </span>
        )
      }
    >
      {streak.failed ? (
        <LoadFailed onRetry={streak.retry}>Chưa tải được huy hiệu.</LoadFailed>
      ) : !streak.data ? (
        <OverviewLoading>Đang tải huy hiệu...</OverviewLoading>
      ) : (
        <ul className="grid gap-3 px-4 pb-4 pt-1.5 sm:grid-cols-2 lg:grid-cols-3">
          {badges.map((badge) => (
            <li key={badge.title}>
              <button
                type="button"
                onClick={() => setOpened(badge)}
                className="flex h-full w-full flex-wrap items-center gap-3 rounded-xl border border-gray-200 p-3 text-left hover:bg-gray-50 focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-500"
              >
                <IconTile icon={badge.icon} tone={badge.earned ? "green" : "gray"} />
                <span className="min-w-0 flex-1 basis-32">
                  <b className="block text-gray-900">{badge.title}</b>
                  <span className="block text-[13px] text-gray-600">{badge.desc}</span>
                </span>
                <BadgeState earned={badge.earned} />
              </button>
            </li>
          ))}
        </ul>
      )}
      <Dialog open={!!opened} onOpenChange={() => setOpened(null)}>
        {opened && (
          <DialogContent className="max-w-md">
            <DialogHeader className="pr-8 text-left">
              <div className="flex items-center gap-3">
                <IconTile icon={opened.icon} tone={opened.earned ? "green" : "gray"} />
                <div className="min-w-0">
                  <DialogTitle>{opened.title}</DialogTitle>
                  <DialogDescription>{opened.desc}</DialogDescription>
                </div>
              </div>
            </DialogHeader>
            <h3 className="mt-5 text-sm font-bold text-gray-900">Cách đạt huy hiệu</h3>
            <p className="mt-1 text-sm text-gray-700">{opened.howTo}</p>
            <div className="mt-4 flex items-center justify-between gap-3">
              <h3 className="text-sm font-bold text-gray-900">Tiến độ</h3>
              <BadgeState earned={opened.earned} />
            </div>
            <ProgressBar percent={opened.percent} />
            <p className="mt-1.5 text-[13px] text-gray-600">{opened.progress}</p>
            <DialogFooter>
              <Button variant="outline" onClick={() => setOpened(null)}>
                Đóng
              </Button>
            </DialogFooter>
          </DialogContent>
        )}
      </Dialog>
    </OverviewCard>
  );
}

const BadgeState = ({ earned }: { earned: boolean }) => (
  <span
    className={cn(
      "inline-flex shrink-0 items-center gap-1 rounded-md px-2 py-0.5 text-xs font-bold",
      earned ? "bg-green-100 text-green-600" : "bg-gray-100 text-gray-700",
    )}
  >
    {earned && <Check aria-hidden className="h-3 w-3" strokeWidth={3} />}
    {earned ? "Đã đạt" : "Chưa đạt"}
  </span>
);
