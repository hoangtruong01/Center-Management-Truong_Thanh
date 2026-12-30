import type { LucideIcon, LucideProps } from "lucide-react";
import { subjectLook } from "@/lib/constants/subjects";
import { cn } from "@/lib/utils";

type IconProps = Omit<LucideProps, "ref"> & {
  icon: LucideIcon;
  /** Icon chỉ có nét (mũi tên, dấu tích, Sigma...) thì không tô mảng. */
  flat?: boolean;
};

/** Icon Lucide có thêm mảng nhạt cùng màu chữ. Dùng thay emoji ở mọi màn. */
export function Icon({ icon: Glyph, flat, className, ...props }: IconProps) {
  return (
    <Glyph
      aria-hidden
      strokeWidth={1.9}
      fill={flat ? "none" : "currentColor"}
      fillOpacity={0.22}
      className={cn("h-[18px] w-[18px] shrink-0", className)}
      {...props}
    />
  );
}

/** Icon đứng trong dòng chữ, to theo cỡ chữ của dòng đó. */
export function InlineIcon({ className, ...props }: IconProps) {
  return (
    <Icon
      className={cn("mr-1 inline-block h-[1.2em] w-[1.2em] align-[-0.22em]", className)}
      {...props}
    />
  );
}

const TONE = {
  blue: "bg-blue-50 text-blue-700",
  green: "bg-green-100 text-green-600",
  amber: "bg-amber-100 text-amber-700",
  red: "bg-red-100 text-red-600",
  teal: "bg-[#dbf5f1] text-[#0f766e]",
  violet: "bg-[#f0e9ff] text-[#6d28d9]",
  gray: "bg-gray-100 text-gray-700",
};

export type IconTone = keyof typeof TONE;

const TILE = "grid h-10 w-10 shrink-0 place-items-center rounded-xl";

/** Icon trong ô màu 40px, đứng đầu thẻ hoặc đầu dòng. */
export function IconTile({
  icon,
  flat,
  tone = "blue",
  className,
}: Pick<IconProps, "icon" | "flat" | "className"> & { tone?: IconTone }) {
  return (
    <span className={cn(TILE, TONE[tone], className)}>
      <Icon icon={icon} flat={flat} className="h-[22px] w-[22px]" />
    </span>
  );
}

/** Ô màu theo môn học, đọc được cả tên lớp như "Toán 9A". */
export function SubjectTile({ subject, className }: { subject: string; className?: string }) {
  const { icon, flat, color, soft } = subjectLook(subject);
  return (
    <span className={cn(TILE, className)} style={{ color, backgroundColor: soft }}>
      <Icon icon={icon} flat={flat} className="h-[22px] w-[22px]" />
    </span>
  );
}
