"use client";

import { useLayoutEffect, useRef } from "react";
import Link from "next/link";
import { ArrowLeftRight, Ellipsis, TrendingUp, type LucideIcon } from "lucide-react";
import { Icon } from "@/components/ui/icon";
import { ALL_ITEMS, itemsOf, NAV, pathOf, type NavItem, type NavRole } from "@/lib/navigation";
import { cn } from "@/lib/utils";

/** Số việc đang chờ của từng mục. */
export type NavBadges = Partial<Record<string, number>>;

interface NavProps {
  role: NavRole;
  current: string;
  badges?: NavBadges;
}

const FOCUS = "focus:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-blue-500";

/** Icon chỉ có nét, không tô mảng nhạt. */
const FLAT_ICONS = new Set<LucideIcon>([ArrowLeftRight, Ellipsis, TrendingUp]);

const PILL =
  "pointer-events-none absolute left-0 top-0 bg-blue-50 transition-transform ease-soft";

function CountBadge({ count, className }: { count?: number; className?: string }) {
  if (!count) return null;
  return (
    <span
      className={cn(
        "min-w-5 rounded-full bg-red-700 px-1.5 text-center text-xs font-bold leading-5 text-white",
        className,
      )}
    >
      {count > 99 ? "99+" : count}
      <span className="sr-only"> việc chờ</span>
    </span>
  );
}

function ItemLink({
  role,
  item,
  active,
  count,
  className,
}: {
  role: NavRole;
  item: NavItem;
  active: boolean;
  count?: number;
  className?: string;
}) {
  return (
    <Link
      href={pathOf(role, item.section)}
      aria-current={active ? "page" : undefined}
      className={cn(
        "relative flex min-h-9 items-center gap-2.5 rounded-xl px-2.5 py-1.5 text-sm transition-colors",
        active ? "font-bold text-blue-700" : "font-medium text-gray-700 hover:bg-gray-100",
        FOCUS,
        className,
      )}
    >
      <Icon icon={item.icon} flat={FLAT_ICONS.has(item.icon)} />
      <span className="min-w-0">{item.label}</span>
      <CountBadge count={count} className="ml-auto" />
    </Link>
  );
}

/**
 * Nền của mục đang chọn, trượt từ mục cũ sang mục mới. Đặt thẳng vào style vì vị trí phải đo từ
 * trang đã dựng; lần đầu và khi menu đổi cỡ thì đặt ngay, không trượt.
 */
function useSlidingPill(current: string) {
  const nav = useRef<HTMLElement>(null);
  const pill = useRef<HTMLSpanElement>(null);
  const shown = useRef<string | null>(null);

  useLayoutEffect(() => {
    const place = (slide: boolean) => {
      const link = nav.current?.querySelector<HTMLElement>("[aria-current=page]");
      const box = pill.current;
      if (!box) return;
      box.hidden = !link?.offsetHeight;
      if (!link?.offsetHeight) return;
      box.style.transitionDuration = slide ? "350ms" : "0ms";
      box.style.width = `${link.offsetWidth}px`;
      box.style.height = `${link.offsetHeight}px`;
      box.style.transform = `translate(${link.offsetLeft}px, ${link.offsetTop}px)`;
    };
    place(shown.current !== null && shown.current !== current);
    shown.current = current;

    let first = true;
    const watch = new ResizeObserver(() => {
      if (!first) place(false);
      first = false;
    });
    if (nav.current) watch.observe(nav.current);
    return () => watch.disconnect();
  }, [current]);

  return { nav, pill };
}

/** Menu cạnh trái trên máy tính. */
export function SideMenu({ role, current, badges }: NavProps) {
  const { nav, pill } = useSlidingPill(current);
  return (
    <nav
      ref={nav}
      aria-label="Menu chính"
      className="sticky top-0 hidden h-dvh flex-col overflow-y-auto border-r border-gray-200 bg-white px-2.5 py-3.5 lg:flex"
    >
      <span ref={pill} hidden aria-hidden className={cn(PILL, "rounded-xl")} />
      <Link
        href={pathOf(role, NAV[role].bottom[0])}
        aria-label="Trường Thành Education, về Tổng quan"
        className={cn("mb-2 flex items-center gap-2.5 rounded-lg px-2 py-1 font-extrabold leading-tight text-gray-900", FOCUS)}
      >
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src="/logo-bieu-tuong.png" alt="" width={42} height={42} className="h-[42px] w-[42px] shrink-0 object-contain" />
        <span>
          Trường Thành
          <br />
          Education
        </span>
      </Link>
      {NAV[role].groups.map((group) => (
        <div key={group.title ?? group.name ?? ""} role="group" aria-label={group.title ?? group.name}>
          {group.title && (
            <p className="px-2.5 pb-1 pt-3 text-xs font-bold text-gray-600">{group.title}</p>
          )}
          {group.items.map((item) => (
            <ItemLink
              key={item.section}
              role={role}
              item={item}
              active={item.section === current}
              count={badges?.[item.section]}
            />
          ))}
        </div>
      ))}
    </nav>
  );
}

/** Thanh dưới trên điện thoại: bốn mục hay dùng và "Thêm". */
export function BottomNav({ role, current, badges }: NavProps) {
  const items = itemsOf(role);
  const { bottom } = NAV[role];
  const shown = bottom.flatMap((section) => items.find((item) => item.section === section) ?? []);
  const hiddenCount = items
    .filter((item) => !bottom.includes(item.section))
    .reduce((sum, item) => sum + (badges?.[item.section] ?? 0), 0);
  const cells = [
    ...shown.map((item) => ({ ...item, count: badges?.[item.section], active: item.section === current })),
    {
      section: ALL_ITEMS,
      label: "Thêm",
      shortLabel: undefined,
      icon: Ellipsis,
      count: hiddenCount,
      active: !bottom.includes(current),
    },
  ];

  const activeIndex = cells.findIndex((cell) => cell.active);

  return (
    <nav
      aria-label="Menu chính"
      className="fixed inset-x-0 bottom-0 z-30 grid grid-cols-5 border-t border-gray-200 bg-white pb-[env(safe-area-inset-bottom)] lg:hidden"
    >
      <span
        aria-hidden
        className={cn(PILL, "h-14 w-1/5 bg-transparent p-1 duration-[400ms]")}
        style={{ transform: `translateX(${activeIndex * 100}%)` }}
      >
        <span className="block h-full rounded-[18px] bg-blue-50" />
      </span>
      {cells.map((cell) => (
        <Link
          key={cell.section}
          href={pathOf(role, cell.section)}
          aria-current={cell.active ? "page" : undefined}
          className={cn(
            "relative grid min-h-14 content-center justify-items-center gap-0.5 px-0.5 text-xs transition-colors",
            cell.active ? "font-bold text-blue-700" : "text-gray-600",
            FOCUS,
          )}
        >
          <Icon icon={cell.icon} flat={FLAT_ICONS.has(cell.icon)} className="h-[22px] w-[22px]" />
          {cell.shortLabel ?? cell.label}
          <CountBadge count={cell.count} className="absolute left-1/2 top-0.5 ml-1.5" />
        </Link>
      ))}
    </nav>
  );
}

/** Màn "Thêm": mọi mục, chia nhóm như menu trên máy tính. */
export function AllItems({ role, badges }: Omit<NavProps, "current">) {
  return (
    <div className="space-y-4">
      {NAV[role].groups.map((group) => (
        <section key={group.title ?? group.name ?? ""} aria-label={group.title ?? group.name ?? "Chung"}>
          <h2 className="mb-1.5 text-sm font-bold text-gray-900">{group.title ?? group.name ?? "Chung"}</h2>
          <div className="grid grid-cols-2 gap-2 lg:grid-cols-4">
            {group.items.map((item) => (
              <ItemLink
                key={item.section}
                role={role}
                item={item}
                active={false}
                count={badges?.[item.section]}
                className="min-h-13 bg-white"
              />
            ))}
          </div>
        </section>
      ))}
    </div>
  );
}
