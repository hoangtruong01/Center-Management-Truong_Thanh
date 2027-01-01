import Link from "next/link";
import { CalendarDays } from "lucide-react";
import { IconTile } from "@/components/ui/icon";

import type { LearningState } from "@/lib/learning/api";
import { learningText } from "@/lib/learning/family";

interface NoClassNoteProps {
  /** Câu khi em vẫn là học sinh đang học. */
  text: string;
  state: LearningState;
  /** Có lớp đã học thì dẫn sang màn Tiến độ để xem lại. */
  progressHref: string | null;
}

/** Thay cho lịch tuần khi em không còn lớp nào. */
export default function NoClassNote({ text, state, progressHref }: NoClassNoteProps) {
  const status = learningText(state);
  return (
    <div className="py-12 text-center text-gray-600">
      <IconTile icon={CalendarDays} className="mx-auto mb-3" />
      <p className="font-bold text-gray-900">Không có lịch học</p>
      <p className="mt-1 text-sm">{status ? `${status}.` : text}</p>
      {progressHref && (
        <Link
          href={progressHref}
          className="mt-3 inline-flex min-h-11 items-center rounded-lg px-3 text-sm font-semibold text-blue-700 hover:underline focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-500"
        >
          Xem lớp đã học
        </Link>
      )}
    </div>
  );
}
