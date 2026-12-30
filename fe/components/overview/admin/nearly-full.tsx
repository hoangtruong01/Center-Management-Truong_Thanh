import {
  FooterLink,
  LoadFailed,
  OverviewCard,
  OverviewLoading,
  OverviewNote,
  OverviewRow,
  ProgressBar,
} from "@/components/overview/overview-ui";
import { SubjectTile } from "@/components/ui/icon";
import { subjectLook } from "@/lib/constants/subjects";
import { pathOf } from "@/lib/navigation";
import { nearlyFull } from "@/lib/overview/admin-day";
import type { Class } from "@/lib/stores/classes-store";

export default function NearlyFullCard({
  classes,
  failed,
  onRetry,
}: {
  /** null khi chưa tải xong. */
  classes: Class[] | null;
  failed: boolean;
  onRetry: () => void;
}) {
  const full = nearlyFull(classes ?? []);
  return (
    <OverviewCard
      title="Lớp gần đầy"
      footer={<FooterLink href={pathOf("admin", "classes")}>Xem mọi lớp học</FooterLink>}
    >
      {failed ? (
        <LoadFailed onRetry={onRetry}>Chưa tải được danh sách lớp.</LoadFailed>
      ) : !classes ? (
        <OverviewLoading>Đang tải lớp học...</OverviewLoading>
      ) : full.length === 0 ? (
        <OverviewNote>Chưa có lớp nào gần đầy.</OverviewNote>
      ) : (
        <ul>
          {full.map(({ cls, count }) => {
            const subject = cls.subject || cls.name;
            return (
              <OverviewRow
                key={cls._id}
                lead={<SubjectTile subject={subject} />}
                title={cls.name}
                detail={`${count} trên ${cls.maxStudents} chỗ`}
                below={
                  <ProgressBar
                    percent={Math.min(100, (count / cls.maxStudents) * 100)}
                    color={subjectLook(subject).color}
                  />
                }
              />
            );
          })}
        </ul>
      )}
    </OverviewCard>
  );
}
