import { Lightbulb } from "lucide-react";
import { Icon } from "@/components/ui/icon";
import type { Guide } from "@/lib/guide/types";

/** Tên nút nằm giữa `**` thì in đậm. */
function RichText({ text }: { text: string }) {
  return text.split("**").map((part, i) =>
    i % 2 === 1 ? (
      <b key={i} className="font-bold">
        {part}
      </b>
    ) : (
      part
    ),
  );
}

/** Nội dung một bài, không kèm tên bài: trang và bảng bên đặt tên bài ở chỗ khác nhau. */
export default function GuideArticle({ guide }: { guide: Guide }) {
  return (
    <div className="grid max-w-[64ch] gap-4 text-[15px] text-gray-900">
      <p className="text-[13px] text-gray-600">{guide.when}</p>
      <ol className="grid gap-3.5">
        {guide.steps.map((step, i) => (
          <li key={i} className="grid grid-cols-[30px_1fr] gap-3">
            <span
              aria-hidden
              className="grid h-[30px] w-[30px] place-items-center rounded-full bg-blue-50 text-sm font-extrabold text-blue-700"
            >
              {i + 1}
            </span>
            <span className="min-w-0 wrap-break-word pt-[3px]">
              <RichText text={step} />
            </span>
          </li>
        ))}
      </ol>
      {!!guide.notes?.length && (
        <div className="flex items-start gap-2.5 rounded-[14px] bg-amber-100 px-3.5 py-3 text-sm text-amber-700">
          <Icon icon={Lightbulb} className="mt-0.5" />
          <div className="min-w-0 space-y-1 wrap-break-word">
            <p className="font-bold">Lưu ý</p>
            {guide.notes.map((note, i) => (
              <p key={i}>
                <RichText text={note} />
              </p>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
