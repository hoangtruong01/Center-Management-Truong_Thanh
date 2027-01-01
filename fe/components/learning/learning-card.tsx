import { Phone, UserRound } from "lucide-react";
import LearningTag from "@/components/learning/learning-tag";
import { Icon, IconTile } from "@/components/ui/icon";
import { HOTLINES, telHref } from "@/lib/guide/hotlines";
import type { LearningState } from "@/lib/learning/api";
import { learningText } from "@/lib/learning/family";

interface LearningCardProps {
  name: string;
  state: LearningState;
  /** "Muốn cho con học lại?" với phụ huynh, "Muốn học lại?" với học sinh. */
  question: string;
}

/** Em đang bảo lưu, đã nghỉ hoặc đã hoàn thành: từ ngày nào, hẹn quay lại khi nào, gọi số nào để học lại. */
export default function LearningCard({ name, state, question }: LearningCardProps) {
  return (
    <section aria-label="Trạng thái học" className="overflow-hidden rounded-[20px] bg-white">
      <div className="flex items-center gap-3 px-4 py-3.5">
        <IconTile icon={UserRound} />
        <div className="min-w-0 flex-1">
          <p className="flex flex-wrap items-center gap-x-2 gap-y-1 font-bold text-gray-900">
            <span className="wrap-break-word">{name}</span>
            <LearningTag learningStatus={state.learningStatus} />
          </p>
          <p className="text-sm text-gray-600">{learningText(state)}</p>
        </div>
      </div>
      <div className="flex flex-wrap items-center justify-between gap-3 border-t border-blue-100 bg-blue-50 px-4 py-3">
        <p className="text-sm text-gray-700">
          <b className="block text-gray-900">{question}</b>
          Gọi trung tâm để được xếp lớp.
        </p>
        <div className="flex flex-wrap gap-2">
          {HOTLINES.map((phone) => (
            <a
              key={phone}
              href={telHref(phone)}
              aria-label={`Gọi trung tâm ${phone}`}
              className="inline-flex min-h-11 items-center gap-2 rounded-lg border border-gray-300 bg-white px-3.5 text-sm font-semibold text-gray-900 hover:bg-gray-50 focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-500"
            >
              <Icon icon={Phone} className="h-4 w-4 text-blue-700" />
              {phone}
            </a>
          ))}
        </div>
      </div>
    </section>
  );
}
