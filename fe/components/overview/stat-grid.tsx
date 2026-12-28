import Link from "next/link";
import type { LucideIcon } from "lucide-react";
import { IconTile, type IconTone } from "@/components/ui/icon";
import { cn } from "@/lib/utils";

export interface StatItem {
  icon: LucideIcon;
  tone: IconTone;
  /** "—" khi chưa có số. */
  value: string | number;
  label: string;
  href: string;
}

/** Các ô số liệu ở Tổng quan, bấm vào thì mở màn tương ứng. */
export default function StatGrid({ items }: { items: StatItem[] }) {
  return (
    <ul className={cn("grid grid-cols-[repeat(auto-fit,minmax(min(100%,8.5rem),1fr))] gap-3 sm:grid-cols-2", items.length === 3 ? "lg:grid-cols-3" : "lg:grid-cols-4")}>
      {items.map(({ icon, tone, value, label, href }) => (
        <li key={label}>
          <Link
            href={href}
            className="flex h-full items-center gap-3 rounded-[20px] bg-white p-3 transition-colors hover:bg-blue-50 focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 sm:px-4 sm:py-3.5"
          >
            <IconTile icon={icon} tone={tone} />
            <span className="min-w-0">
              <b className="block text-xl font-extrabold leading-tight tabular-nums text-gray-900 sm:text-2xl">
                {value}
              </b>
              <span className="block text-[13px] leading-snug text-gray-600">{label}</span>
            </span>
          </Link>
        </li>
      ))}
    </ul>
  );
}
