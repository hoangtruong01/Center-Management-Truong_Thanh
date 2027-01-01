"use client";

import { Check } from "lucide-react";
import Link from "next/link";
import { loadStartProgress, START_TASKS } from "@/lib/guide/start-tasks";
import { labelOf, pathOf } from "@/lib/navigation";
import { useLoad } from "@/lib/overview/use-load";
import { cn } from "@/lib/utils";

/**
 * 6 việc bắt đầu của quản trị. Chưa biết thì chưa hiện, để trung tâm đã xong cả 6 không thấy thẻ
 * này nháy lên. Tải hỏng thì vẫn liệt kê việc nhưng không nói việc nào đã xong.
 */
export default function StartTasks() {
  const { data: done, failed } = useLoad(loadStartProgress);
  if (!failed && (!done || done.every(Boolean))) return null;

  const next = done ? done.indexOf(false) : -1;
  return (
    <section aria-labelledby="bat-dau" className="rounded-[20px] bg-white px-4 py-4 sm:px-5">
      <div className="flex items-start justify-between gap-4">
        <div>
          <h2 id="bat-dau" className="text-lg font-extrabold text-gray-900">
            Bắt đầu dùng hệ thống
          </h2>
          <p className="text-[13px] text-gray-600">
            Làm lần lượt 6 việc này là trung tâm chạy được.
            {done && " Việc nào đã có dữ liệu thì tự đánh dấu xong."}
          </p>
        </div>
        {done && (
          <p className="whitespace-nowrap font-extrabold tabular-nums text-green-600">
            {done.filter(Boolean).length}/{START_TASKS.length} xong
          </p>
        )}
      </div>
      <ol className="mt-3.5 grid gap-2.5 lg:grid-cols-3">
        {START_TASKS.map(({ title, section }, i) => {
          const isDone = !!done?.[i];
          const isNext = i === next;
          const label = labelOf("admin", section);
          return (
            <li
              key={title}
              className={cn(
                "flex flex-wrap items-center gap-2.5 rounded-[14px] border p-3",
                isNext ? "border-blue-600 bg-blue-50" : "border-gray-200",
                isDone && "py-2 lg:py-3",
              )}
            >
              <span
                aria-hidden
                className={cn(
                  "grid h-[30px] w-[30px] shrink-0 place-items-center rounded-full text-sm font-extrabold",
                  isDone ? "bg-green-100 text-green-600" : isNext ? "bg-blue-600 text-white" : "bg-gray-100 text-gray-700",
                )}
              >
                {isDone ? <Check className="h-[18px] w-[18px]" /> : i + 1}
              </span>
              <div className="min-w-0 flex-[1_1_110px]">
                <p className="wrap-break-word font-bold text-gray-900">{title}</p>
                <p className={cn("text-[13px]", isNext ? "text-gray-700" : "text-gray-600")}>
                  {isDone ? "Đã xong" : label}
                </p>
              </div>
              {isNext && (
                <Link
                  href={pathOf("admin", section)}
                  aria-label={`Làm ngay: ${title}`}
                  className="inline-flex min-h-10 items-center rounded-[10px] bg-blue-600 px-3 text-sm font-semibold text-white transition-colors hover:bg-blue-700 focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 focus-visible:ring-offset-2"
                >
                  Làm ngay
                </Link>
              )}
            </li>
          );
        })}
      </ol>
    </section>
  );
}
