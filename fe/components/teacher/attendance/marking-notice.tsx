import { Clock, Lock, LockOpen } from "lucide-react";
import { Notice } from "@/components/attendance/notice";
import { clockText } from "@/lib/attendance/marking";
import type { MarkingTime } from "@/lib/schedule/class-time";

interface MarkingNoticeProps {
  marking: MarkingTime;
  /** Lúc mở lượt sau, khi lượt này chưa phải lượt cuối. */
  reopensAt: Date | null;
  /** Đang có lựa chọn chưa lưu. */
  unsaved: boolean;
  /** Số em sẽ bị ghi vắng khi lượt này đóng. */
  unmarked: number;
}

/** Câu báo ở đầu hộp điểm danh: đang mở tới mấy giờ, mở lại lúc nào, hay đã khóa (ATT-06). */
export default function MarkingNotice({ marking, reopensAt, unsaved, unmarked }: MarkingNoticeProps) {
  const time = clockText(marking.until);

  if (marking.state === "not_open") {
    return (
      <Notice icon={Clock} title="Chưa đến giờ điểm danh" tone="gray">
        {time && `Điểm danh mở lúc ${time}.`}
      </Notice>
    );
  }
  if (marking.state === "paused") {
    return unsaved ? (
      <Notice icon={Clock} title="Hết giờ, các lựa chọn vừa bấm chưa lưu" tone="amber">
        Mở lại lúc {time} để sửa. Giữ nguyên hộp này, tới giờ bấm Lưu điểm danh.
      </Notice>
    ) : (
      <Notice icon={Clock} title={`Mở lại lúc ${time} để sửa`} tone="gray">
        Lúc này chỉ xem được.
      </Notice>
    );
  }
  if (marking.state === "locked") {
    return (
      <Notice
        icon={Lock}
        title={unsaved ? "Các lựa chọn vừa bấm chưa lưu" : undefined}
        tone={unsaved ? "amber" : "gray"}
      >
        {time ? `Đã khóa lúc ${time}.` : "Đã khóa."} Cần sửa thì báo admin.
      </Notice>
    );
  }
  return unmarked > 0 ? (
    <Notice icon={Clock} title={`Còn ${unmarked} em chưa điểm danh.`} tone="amber">
      Đóng lúc {time}. Sau giờ đó hệ thống tự ghi vắng các em này.
    </Notice>
  ) : (
    <Notice icon={LockOpen} tone="blue">
      Đóng lúc {time}.{reopensAt && ` Mở lại lúc ${clockText(reopensAt)} để sửa.`}
    </Notice>
  );
}
