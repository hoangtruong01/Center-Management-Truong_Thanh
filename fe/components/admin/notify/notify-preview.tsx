import { BellRing } from "lucide-react";
import Callout from "@/components/admin/notify/callout";
import { useOptionalGet } from "@/lib/paging/use-optional-get";

/** Số người sẽ nhận báo đổi lịch (NTF-21). */
export interface NotifyCount {
  total: number;
  students: number;
  parents: number;
  teachers: number;
}

/** `path` null thì chưa hỏi, vd. lịch chưa đổi. */
export const useNotifyPreview = (path: string | null) => useOptionalGet<NotifyCount>(path).data;

function peopleOf({ students, parents, teachers }: NotifyCount): string {
  const parts = [
    students > 0 && `${students} học sinh`,
    parents > 0 && `${parents} phụ huynh`,
    teachers === 1 && "giáo viên của lớp",
    teachers > 1 && `${teachers} giáo viên`,
  ].filter((part) => part !== false);
  const last = parts.pop() ?? "";
  return parts.length > 0 ? `${parts.join(", ")} và ${last}` : last;
}

/**
 * "Duyệt xong sẽ tự báo cho 35 người". Chưa có con số (đang tải hoặc lỗi) thì chỉ ẩn con số.
 * `after`: việc vừa làm, vd. "Duyệt xong".
 */
export function NotifyCallout({
  after,
  count,
  detail,
}: {
  after: string;
  count: NotifyCount | null;
  detail?: string;
}) {
  if (count?.total === 0) return null;
  const people = count && [peopleOf(count), detail].filter(Boolean).join(" ");
  return (
    <Callout
      tone="blue"
      icon={BellRing}
      title={`${after} sẽ tự báo cho ${count ? `${count.total} người` : "học sinh, phụ huynh và giáo viên"}`}
    >
      {people && `${people[0].toUpperCase()}${people.slice(1)}.`}
    </Callout>
  );
}
