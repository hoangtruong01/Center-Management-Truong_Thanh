import Link from "next/link";
import { Note } from "@/components/admin/scholarships/parts";
import { pathOf } from "@/lib/navigation";

/** Khoản thu vừa tạo mà học bổng của lớp vượt trần: chưa gửi phụ huynh, phải duyệt trước. */
export default function OverCapNotice({ classNames }: { classNames: string[] }) {
  if (classNames.length === 0) return null;
  return (
    <Note tone="warn">
      Khoản thu của lớp {classNames.join(", ")} đang chờ duyệt vì học bổng vượt trần. Phụ huynh chưa nhận
      được.{" "}
      <Link href={`${pathOf("admin", "scholarships")}?tab=cap`} className="font-semibold underline underline-offset-2">
        Xem và duyệt
      </Link>
    </Note>
  );
}
