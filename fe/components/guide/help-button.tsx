"use client";

import { useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ArrowLeft, ChevronRight, CircleHelp } from "lucide-react";
import GuideArticle from "@/components/guide/guide-article";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { Icon } from "@/components/ui/icon";
import { guideLoader, guidesOf } from "@/lib/guide/load";
import type { Guide } from "@/lib/guide/types";
import { logWarn } from "@/lib/log";
import { GUIDE, labelOf, pathOf, type NavRole } from "@/lib/navigation";
import { notify } from "@/lib/notify";
import { cn } from "@/lib/utils";

const FOCUS = "focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-500";

/** Trượt từ dưới lên ở điện thoại, sát cạnh phải ở máy tính. */
const SHEET =
  "guide-sheet absolute inset-x-0 bottom-0 mx-0 flex max-h-[calc(100dvh-60px)]! max-w-none flex-col overflow-hidden rounded-none rounded-t-[22px] p-0 lg:inset-y-0 lg:left-auto lg:max-h-none! lg:w-[440px] lg:rounded-none lg:rounded-l-[20px]";

/** Nút ? cạnh chuông: hướng dẫn của đúng màn đang mở, không phải rời trang. */
export default function HelpButton({ role, section }: { role: NavRole; section: string }) {
  const router = useRouter();
  const [guides, setGuides] = useState<Guide[] | null>(null);
  const isOpening = useRef(false);

  const open = async () => {
    if (isOpening.current) return;
    isOpening.current = true;
    try {
      const own = guidesOf(await guideLoader(role)()).filter((guide) => guide.section === section);
      if (own.length > 0) setGuides(own);
      else router.push(pathOf(role, GUIDE));
    } catch (err) {
      logWarn("Không tải được hướng dẫn:", err);
      notify.error("Chưa mở được hướng dẫn. Kiểm tra mạng rồi thử lại.");
    } finally {
      isOpening.current = false;
    }
  };

  // Ở chính trang Hướng dẫn thì nút này không dẫn đi đâu.
  if (section === GUIDE) return null;
  return (
    <>
      <button
        type="button"
        onClick={() => void open()}
        aria-haspopup="dialog"
        aria-label="Cách dùng màn này"
        className={cn("rounded-full p-2 transition hover:bg-gray-100", FOCUS)}
      >
        <CircleHelp size={22} aria-hidden />
      </button>
      <Dialog open={!!guides} onOpenChange={() => setGuides(null)}>
        <DialogContent className={SHEET}>
          {guides && (
            <HelpPanel
              guides={guides}
              label={labelOf(role, section)}
              allHref={pathOf(role, GUIDE)}
              onClose={() => setGuides(null)}
            />
          )}
        </DialogContent>
      </Dialog>
    </>
  );
}

function HelpPanel({
  guides,
  label,
  allHref,
  onClose,
}: {
  guides: Guide[];
  label: string;
  allHref: string;
  onClose: () => void;
}) {
  const [guide, setGuide] = useState<Guide | null>(null);
  /** Bài vừa đọc: quay lại danh sách thì tiêu điểm về đúng dòng đó. */
  const [lastId, setLastId] = useState("");

  return (
    <>
      <div className="flex items-start gap-1 px-4 pb-3 pr-14 pt-4 lg:px-5 lg:pr-14">
        {guide && (
          <button
            type="button"
            autoFocus
            aria-label="Quay lại danh sách"
            onClick={() => setGuide(null)}
            className={cn("-ml-2.5 -mt-1.5 grid h-10 w-10 shrink-0 place-items-center rounded-full hover:bg-gray-100", FOCUS)}
          >
            <ArrowLeft className="h-5 w-5" aria-hidden />
          </button>
        )}
        <div className="min-w-0">
          <DialogTitle className="wrap-break-word text-[19px] font-extrabold text-gray-900">
            {guide ? guide.title : `Cách dùng ${label}`}
          </DialogTitle>
          {!guide && (
            <DialogDescription className="text-[13px] text-gray-600">Chọn việc bạn cần làm</DialogDescription>
          )}
        </div>
      </div>
      <div
        key={guide?.id ?? ""}
        tabIndex={0}
        role="group"
        aria-label={guide ? "Nội dung bài" : "Danh sách bài"}
        className="min-h-0 flex-1 overflow-y-auto px-4 pb-4 focus:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-blue-500 lg:px-5"
      >
        {guide ? (
          <GuideArticle guide={guide} />
        ) : (
          <ul className="divide-y divide-gray-200 overflow-hidden rounded-2xl border border-gray-200">
            {guides.map((item) => (
              <li key={item.id}>
                <button
                  type="button"
                  autoFocus={item.id === lastId}
                  onClick={() => {
                    setLastId(item.id);
                    setGuide(item);
                  }}
                  className={cn(
                    "flex w-full items-center gap-3 px-4 py-3 text-left transition-colors hover:bg-gray-50 focus-visible:ring-inset",
                    FOCUS,
                  )}
                >
                  <span className="min-w-0 flex-1 wrap-break-word">
                    <span className="block font-bold text-gray-900">{item.title}</span>
                    <span className="block text-[13px] text-gray-600">{item.when}</span>
                  </span>
                  <Icon icon={ChevronRight} flat className="text-gray-500" />
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>
      <div className="flex justify-end border-t border-gray-200 px-4 pb-4 pt-3 lg:px-5">
        <Link
          href={allHref}
          onClick={onClose}
          className={cn(
            "inline-flex min-h-11 w-full items-center justify-center rounded-[10px] border border-gray-300 px-4 text-sm font-semibold text-gray-900 transition-colors hover:bg-gray-50 lg:w-auto",
            FOCUS,
          )}
        >
          Xem tất cả hướng dẫn
        </Link>
      </div>
    </>
  );
}
