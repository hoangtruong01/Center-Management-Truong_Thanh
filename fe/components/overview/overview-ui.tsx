import { useId, type ReactNode } from "react";
import Link from "next/link";
import { Button } from "@/components/ui/button";
import { Skeleton, SkeletonRegion } from "@/components/ui/skeleton";
import type { TagTone } from "@/lib/overview/lessons";
import { cn } from "@/lib/utils";

export interface Stat {
  label: string;
  value: ReactNode;
}

const BOX = "overflow-hidden rounded-[20px] bg-white";

/** Dải số liệu ở đầu màn Tổng quan. */
export function StatStrip({ stats }: { stats: Stat[] }) {
  return (
    <dl className={cn(BOX, "flex flex-wrap gap-px bg-gray-200")}>
      {stats.map(({ label, value }) => (
        <div key={label} className="flex-[1_1_130px] bg-white px-4 py-3">
          <dt className="text-[13px] text-gray-600">{label}</dt>
          <dd className="text-2xl font-extrabold leading-snug tabular-nums text-gray-900">{value}</dd>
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
      <h2 id={id} className="px-4 pb-1.5 pt-3.5 text-[17px] font-extrabold text-gray-900">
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
  lead,
  title,
  detail,
  tag,
  below,
  href,
  children,
}: {
  time?: string;
  /** Icon hoặc ô màu môn học ở đầu dòng. */
  lead?: ReactNode;
  title: string;
  detail?: ReactNode;
  /** Nhãn dưới dòng phụ, khi cuối dòng đã có nút. */
  tag?: ReactNode;
  /** Phần dưới cùng, vd. thanh tiến độ. */
  below?: ReactNode;
  /** Có thì cả dòng là liên kết. */
  href?: string;
  /** Nhãn hoặc nút ở cuối dòng. */
  children?: ReactNode;
}) {
  const content = (
    <>
      {lead}
      {time && <span className="w-13 shrink-0 font-bold tabular-nums text-gray-900">{time}</span>}
      <div className="min-w-0 flex-1 basis-32">
        <p className="wrap-break-word font-bold text-gray-900">{title}</p>
        {detail && <p className="wrap-break-word text-[13px] text-gray-600">{detail}</p>}
        {tag && <p className="mt-1 flex">{tag}</p>}
        {below}
      </div>
      {children}
    </>
  );
  return (
    <li className="border-t border-gray-200">
      {href ? (
        <Link
          href={href}
          className={cn(
            ROW,
            "transition-colors hover:bg-gray-50 focus:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-blue-500",
          )}
        >
          {content}
        </Link>
      ) : (
        <div className={ROW}>{content}</div>
      )}
    </li>
  );
}

/** Phóng to chữ thì nhãn hoặc nút xuống dòng, không ép tên thành cột một chữ. */
const ROW = "flex flex-wrap items-center gap-3 px-4 py-2.5";

const TONE: Record<TagTone, string> = {
  red: "bg-red-100 text-red-600",
  amber: "bg-amber-100 text-amber-700",
  gray: "bg-gray-100 text-gray-700",
  green: "bg-green-100 text-green-600",
  violet: "bg-[#f0e9ff] text-[#6d28d9]",
};

export function Tag({
  tone,
  className,
  children,
}: {
  tone: TagTone;
  className?: string;
  children: ReactNode;
}) {
  return (
    <span className={cn("shrink-0 rounded-md px-2 py-0.5 text-xs font-bold", TONE[tone], className)}>
      {children}
    </span>
  );
}

const ACTION =
  "inline-flex min-h-10 shrink-0 items-center rounded-lg border px-3 text-sm font-semibold transition active:scale-[0.97] focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 lg:min-h-9";
const ACTION_SOFT = "border-gray-300 bg-white text-gray-900 hover:bg-gray-50";
const ACTION_MAIN =
  "border-blue-600 bg-blue-600 text-white hover:bg-blue-700 focus-visible:ring-offset-2";

/** `target` nói rõ nút này cho dòng nào, để người dùng trình đọc màn hình phân biệt. */
type ActionProps = { label: string; target: string };

/** `main`: nút chính của thẻ. */
export function ActionLink({ label, target, href, main }: ActionProps & { href: string; main?: boolean }) {
  return (
    <Link
      href={href}
      aria-label={`${label}: ${target}`}
      className={cn(ACTION, main ? ACTION_MAIN : ACTION_SOFT)}
    >
      {label}
    </Link>
  );
}

export function ActionButton({ label, target, onClick }: ActionProps & { onClick: () => void }) {
  return (
    <button type="button" aria-label={`${label}: ${target}`} onClick={onClick} className={cn(ACTION, ACTION_SOFT)}>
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

/** Dòng chữ khi thẻ không có gì. */
export function OverviewNote({ children }: { children: ReactNode }) {
  return (
    <p className="border-t border-gray-200 px-4 py-6 text-center text-sm text-gray-600">{children}</p>
  );
}

/** Khung xám cùng dáng với OverviewRow khi thẻ đang tải; `children` là câu cho trình đọc màn hình. */
export function OverviewLoading({ children }: { children: ReactNode }) {
  return (
    <SkeletonRegion label={children}>
      <SkeletonRows />
    </SkeletonRegion>
  );
}

/** Khung xám cho cả hai thẻ, khi chưa có danh sách lớp nên chưa dựng được thẻ nào. */
export function OverviewPageLoading() {
  return (
    <SkeletonRegion label="Đang tải dữ liệu...">
      <OverviewColumns>
        {[0, 1].map((card) => (
          <div key={card} className={BOX}>
            <Skeleton className="mx-4 mb-3 mt-4 h-5 w-36" />
            <SkeletonRows />
          </div>
        ))}
      </OverviewColumns>
    </SkeletonRegion>
  );
}

function SkeletonRows() {
  return [0, 1, 2].map((row) => (
    <div key={row} className="flex items-center gap-3 border-t border-gray-200 px-4 py-3">
      <Skeleton className="h-4 w-11 shrink-0" />
      <div className="flex-1 space-y-2">
        <Skeleton className="h-4 w-2/5" />
        <Skeleton className="h-3 w-3/5" />
      </div>
    </div>
  ));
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

/** Chỉ để nhìn: con số đã ghi bằng chữ ở bên cạnh. */
export function ProgressBar({ percent, color }: { percent: number; color?: string }) {
  return (
    <div aria-hidden className="mt-3 h-2 overflow-hidden rounded-full bg-gray-200">
      <div className="h-full rounded-full bg-green-600" style={{ width: `${percent}%`, backgroundColor: color }} />
    </div>
  );
}
