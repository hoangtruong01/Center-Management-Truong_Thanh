import { useId, type ReactNode } from "react";
import Link from "next/link";
import { Button } from "@/components/ui/button";
import type { TagTone } from "@/lib/overview/lessons";
import { cn } from "@/lib/utils";

export interface Stat {
  label: string;
  value: ReactNode;
}

const BOX = "overflow-hidden rounded-xl border border-gray-200 bg-white";

/** Dải số liệu ở đầu màn Tổng quan. */
export function StatStrip({ stats }: { stats: Stat[] }) {
  return (
    <dl className={cn(BOX, "flex flex-wrap gap-px bg-gray-200")}>
      {stats.map(({ label, value }) => (
        <div key={label} className="flex-[1_1_130px] bg-white px-4 py-3">
          <dt className="text-[13px] text-gray-600">{label}</dt>
          <dd className="text-[22px] font-bold leading-snug tabular-nums text-gray-900">{value}</dd>
        </div>
      ))}
    </dl>
  );
}

/** Hai thẻ cạnh nhau trên máy tính, xếp dọc trên điện thoại. */
export function OverviewColumns({ children }: { children: ReactNode }) {
  return <div className="grid items-start gap-4 lg:grid-cols-[3fr_2fr]">{children}</div>;
}

export function OverviewCard({
  title,
  footer,
  children,
}: {
  title: string;
  footer?: ReactNode;
  children: ReactNode;
}) {
  const id = useId();
  return (
    <section aria-labelledby={id} className={BOX}>
      <h2 id={id} className="px-4 pb-1.5 pt-3.5 text-[15px] font-bold text-gray-900">
        {title}
      </h2>
      {children}
      {footer && (
        <div className="flex flex-wrap items-center gap-x-3 border-t border-gray-200 px-4 py-2 text-[13px] text-gray-600">
          {footer}
        </div>
      )}
    </section>
  );
}

export function OverviewRow({
  time,
  title,
  detail,
  children,
}: {
  time?: string;
  title: string;
  detail?: ReactNode;
  /** Nhãn hoặc nút ở cuối dòng. */
  children?: ReactNode;
}) {
  return (
    <li className="flex items-center gap-3 border-t border-gray-200 px-4 py-2.5">
      {time && <span className="w-13 shrink-0 font-bold tabular-nums text-gray-900">{time}</span>}
      <div className="min-w-0 flex-1">
        <p className="wrap-break-word font-bold text-gray-900">{title}</p>
        {detail && <p className="wrap-break-word text-[13px] text-gray-600">{detail}</p>}
      </div>
      {children}
    </li>
  );
}

const TONE: Record<TagTone, string> = {
  red: "bg-red-50 text-red-700",
  amber: "bg-amber-50 text-amber-800",
  gray: "bg-gray-100 text-gray-700",
};

export function Tag({ tone, children }: { tone: TagTone; children: ReactNode }) {
  return (
    <span className={cn("shrink-0 rounded-md px-2 py-0.5 text-xs font-bold", TONE[tone])}>
      {children}
    </span>
  );
}

const ACTION =
  "inline-flex min-h-10 shrink-0 items-center rounded-lg border border-gray-300 bg-white px-3 text-sm font-semibold text-gray-900 hover:bg-gray-50 focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 lg:min-h-9";

/** `target` nói rõ nút này cho dòng nào, để người dùng trình đọc màn hình phân biệt. */
type ActionProps = { label: string; target: string };

export function ActionLink({ label, target, href }: ActionProps & { href: string }) {
  return (
    <Link href={href} aria-label={`${label}: ${target}`} className={ACTION}>
      {label}
    </Link>
  );
}

export function ActionButton({ label, target, onClick }: ActionProps & { onClick: () => void }) {
  return (
    <button type="button" aria-label={`${label}: ${target}`} onClick={onClick} className={ACTION}>
      {label}
    </button>
  );
}

export function FooterLink({ href, children }: { href: string; children: ReactNode }) {
  return (
    <Link
      href={href}
      className="inline-flex min-h-10 items-center rounded font-semibold text-blue-700 hover:underline focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 lg:min-h-8"
    >
      {children}
    </Link>
  );
}

/** Dòng chữ khi thẻ đang tải hoặc không có gì. */
export function OverviewNote({ loading, children }: { loading?: boolean; children: ReactNode }) {
  return (
    <p
      role={loading ? "status" : undefined}
      className="border-t border-gray-200 px-4 py-6 text-center text-sm text-gray-600"
    >
      {children}
    </p>
  );
}

export function LoadFailed({ children, onRetry }: { children: ReactNode; onRetry: () => void }) {
  return (
    <div
      role="alert"
      className="flex flex-wrap items-center justify-between gap-2 border-t border-gray-200 bg-amber-50 px-4 py-2.5 text-sm text-amber-900"
    >
      {children}
      <Button variant="outline" size="sm" onClick={onRetry}>
        Thử lại
      </Button>
    </div>
  );
}
