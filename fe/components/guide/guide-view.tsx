"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useSearchParams } from "next/navigation";
import Link from "next/link";
import { ArrowLeft, ChevronRight, Phone, SearchX } from "lucide-react";
import { SearchBox } from "@/components/admin/filters";
import GuideArticle from "@/components/guide/guide-article";
import StartTasks from "@/components/guide/start-tasks";
import { LoadFailed, OverviewCard, OverviewLoading } from "@/components/overview/overview-ui";
import PageHeading from "@/components/shell/page-heading";
import { Icon, IconTile } from "@/components/ui/icon";
import { HOTLINES, telHref } from "@/lib/guide/hotlines";
import { guideLoader, guidesOf } from "@/lib/guide/load";
import { searchGuides } from "@/lib/guide/search";
import type { Guide, GuideTopic } from "@/lib/guide/types";
import { itemsOf, labelOf, pathOf, type NavRole } from "@/lib/navigation";
import { useLoad } from "@/lib/overview/use-load";
import { cn } from "@/lib/utils";

const PARAM = "bai";
const FOCUS = "focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-500";
const rowId = (id: string) => `bai-${id}`;

/** Trang Hướng dẫn sử dụng: danh sách bài và bài đang mở (`?bai=<id>`). */
export default function GuideView({ role }: { role: NavRole }) {
  const { data: topics, failed, retry } = useLoad(guideLoader(role));
  return (
    <>
      <PageHeading text="Hướng dẫn sử dụng" />
      {failed ? (
        <div className="overflow-hidden rounded-[20px] bg-white">
          <LoadFailed onRetry={retry}>Chưa tải được hướng dẫn.</LoadFailed>
        </div>
      ) : topics ? (
        <Guides role={role} topics={topics} />
      ) : (
        <div className="overflow-hidden rounded-[20px] bg-white">
          <OverviewLoading>Đang tải hướng dẫn...</OverviewLoading>
        </div>
      )}
    </>
  );
}

/**
 * Máy tính: danh sách và bài cạnh nhau, chưa chọn thì hiện bài đầu. Điện thoại: chỉ hiện một trong
 * hai, nên mở bài hay quay lại thì đưa tiêu điểm theo.
 */
function Guides({ role, topics }: { role: NavRole; topics: GuideTopic[] }) {
  const [query, setQuery] = useState("");
  const opened = useSearchParams().get(PARAM);
  const all = useMemo(() => guidesOf(topics), [topics]);
  const chosen = all.find((guide) => guide.id === opened);
  const shown = chosen ?? all[0];
  const nameOf = useCallback((section: string) => labelOf(role, section), [role]);
  const found = useMemo(() => searchGuides(topics, query, nameOf), [topics, query, nameOf]);
  const count = guidesOf(found).length;

  const heading = useRef<HTMLHeadingElement>(null);
  const fromList = useRef(false);
  const lastId = useRef(chosen?.id);

  useEffect(() => {
    const before = lastId.current;
    lastId.current = chosen?.id;
    if (before === chosen?.id) return;
    // Máy tính: cả hai cột đều đang hiện, tiêu điểm đứng yên ở dòng vừa bấm.
    const row = document.getElementById(rowId(chosen?.id ?? before ?? ""));
    if (chosen && !row?.offsetParent) {
      window.scrollTo(0, 0);
      heading.current?.focus({ preventScroll: true });
    } else if (!chosen && !heading.current?.offsetParent) {
      row?.focus({ preventScroll: true });
    }
  }, [chosen]);

  const openGuide = (id: string) => {
    if (id === chosen?.id) return;
    fromList.current = true;
    window.history.pushState(null, "", `?${PARAM}=${encodeURIComponent(id)}`);
  };

  const backToList = () => {
    // Từ danh sách bấm vào thì lùi lại, trình duyệt trả về đúng chỗ đang cuộn.
    if (fromList.current) window.history.back();
    else window.history.replaceState(null, "", window.location.pathname);
    fromList.current = false;
  };

  return (
    <div className="space-y-4">
      <div className={cn("space-y-4", chosen && "hidden lg:block")}>
        <SearchBox
          label="Tìm hướng dẫn"
          placeholder="Bạn muốn làm gì? Ví dụ: học phí, quên mật khẩu"
          value={query}
          onChange={setQuery}
          className="[&_input]:min-h-12 [&_input]:rounded-[14px] [&_input]:bg-white [&_input]:text-[15px]"
        />
        <p role="status" className="sr-only">
          {query.trim() && (count > 0 ? `${count} bài hướng dẫn` : "Không có hướng dẫn nào khớp")}
        </p>
        {role === "admin" && (
          <div hidden={!!query.trim()}>
            <StartTasks />
          </div>
        )}
      </div>

      {chosen && (
        <button
          type="button"
          onClick={backToList}
          className={cn("inline-flex min-h-10 items-center gap-1.5 rounded px-0.5 text-sm font-semibold text-blue-700 hover:underline lg:hidden", FOCUS)}
        >
          <Icon icon={ArrowLeft} flat />
          Tất cả hướng dẫn
        </button>
      )}

      <div className="grid items-start gap-4 lg:grid-cols-[minmax(0,420px)_minmax(0,1fr)]">
        <div className={cn("grid gap-4", chosen && "hidden lg:grid")}>
          {count === 0 && <NoMatch />}
          {found.map((topic) => (
            <OverviewCard key={topic.title} title={topic.title}>
              <ul>
                {topic.guides.map((guide) => (
                  <GuideRow
                    key={guide.id}
                    role={role}
                    guide={guide}
                    chosen={guide.id === shown?.id}
                    onOpen={() => openGuide(guide.id)}
                  />
                ))}
              </ul>
            </OverviewCard>
          ))}
        </div>

        {shown && (
          <section
            key={shown.id}
            aria-labelledby="ten-bai"
            className={cn(
              "rounded-[20px] bg-white p-5 lg:sticky lg:top-20 lg:max-h-[calc(100dvh-6rem)] lg:overflow-y-auto",
              !chosen && "hidden lg:block",
            )}
          >
            <h2
              id="ten-bai"
              ref={heading}
              tabIndex={-1}
              className="mb-1 wrap-break-word text-[22px] font-extrabold leading-tight text-gray-900 focus:outline-none"
            >
              {shown.title}
            </h2>
            <GuideArticle guide={shown} />
            <OpenSection role={role} section={shown.section} />
          </section>
        )}
      </div>
    </div>
  );
}

function GuideRow({
  role,
  guide,
  chosen,
  onOpen,
}: {
  role: NavRole;
  guide: Guide;
  /** Bài đang hiện ở cột bên; điện thoại không có cột này nên không tô. */
  chosen: boolean;
  onOpen: () => void;
}) {
  const item = itemsOf(role).find(({ section }) => section === guide.section);
  return (
    <li className="border-t border-gray-200">
      <button
        id={rowId(guide.id)}
        type="button"
        onClick={onOpen}
        aria-current={chosen ? "true" : undefined}
        className={cn(
          "flex w-full items-center gap-3 px-4 py-3 text-left transition-colors hover:bg-gray-50 focus-visible:ring-inset",
          chosen && "lg:bg-blue-50 lg:hover:bg-blue-50",
          FOCUS,
        )}
      >
        {item && <IconTile icon={item.icon} tone="gray" />}
        <span className="min-w-0 flex-1 wrap-break-word">
          <span className="block font-bold text-gray-900">{guide.title}</span>
          <span className="block text-[13px] text-gray-600">{item?.label}</span>
        </span>
        <Icon icon={ChevronRight} flat className="text-gray-500" />
      </button>
    </li>
  );
}

function OpenSection({ role, section }: { role: NavRole; section: string }) {
  const item = itemsOf(role).find((i) => i.section === section);
  if (!item) return null;
  return (
    <Link
      href={pathOf(role, section)}
      className={cn(
        "mt-4.5 inline-flex min-h-11 items-center gap-2 rounded-[10px] bg-blue-600 px-4 text-sm font-semibold text-white transition-colors hover:bg-blue-700 focus-visible:ring-offset-2",
        FOCUS,
      )}
    >
      <Icon icon={item.icon} />
      Mở {item.label}
    </Link>
  );
}

function NoMatch() {
  return (
    <section className="grid justify-items-center gap-2.5 rounded-[20px] bg-white px-5 py-9 text-center text-sm text-gray-600">
      <IconTile icon={SearchX} flat tone="gray" />
      <div>
        <h2 className="text-base font-bold text-gray-900">Không có hướng dẫn nào khớp</h2>
        <p>Thử từ khác, hoặc gọi trung tâm để được hỗ trợ.</p>
      </div>
      <div className="flex flex-wrap justify-center gap-2">
        {HOTLINES.map((phone) => (
          <a
            key={phone}
            href={telHref(phone)}
            className={cn("inline-flex min-h-11 items-center gap-2 whitespace-nowrap rounded-[10px] border border-gray-300 px-4 font-semibold text-gray-900 transition-colors hover:bg-gray-50", FOCUS)}
          >
            <Icon icon={Phone} />
            {phone}
          </a>
        ))}
      </div>
    </section>
  );
}
