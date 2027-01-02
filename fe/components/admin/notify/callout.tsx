import type { ReactNode } from "react";
import type { LucideIcon } from "lucide-react";
import { Icon } from "@/components/ui/icon";
import { cn } from "@/lib/utils";

const TONE = {
  blue: "bg-blue-50 text-blue-900",
  green: "bg-green-50 text-green-900",
  amber: "bg-amber-50 text-amber-900",
  gray: "bg-gray-100 text-gray-800",
};

/** Khung báo có icon, tiêu đề đậm và một câu giải thích. */
export default function Callout({
  tone,
  icon,
  title,
  className,
  children,
}: {
  tone: keyof typeof TONE;
  icon: LucideIcon;
  title: ReactNode;
  className?: string;
  children?: ReactNode;
}) {
  return (
    <div role="status" className={cn("flex gap-2.5 rounded-xl px-3.5 py-3 text-sm", TONE[tone], className)}>
      <Icon icon={icon} flat className="mt-px" />
      <div className="min-w-0 flex-1">
        <p className="wrap-break-word font-bold">{title}</p>
        {children && <div className="mt-0.5 wrap-break-word">{children}</div>}
      </div>
    </div>
  );
}
