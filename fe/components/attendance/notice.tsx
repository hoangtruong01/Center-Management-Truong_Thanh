import type { ReactNode } from "react";
import type { LucideIcon } from "lucide-react";
import { Icon } from "@/components/ui/icon";
import { cn } from "@/lib/utils";

const TONE = {
  amber: "bg-amber-50 text-amber-900",
  blue: "bg-blue-50 text-blue-900",
  gray: "bg-gray-100 text-gray-800",
};

/** Câu báo ở đầu bảng điểm danh. */
export function Notice({
  icon,
  title,
  tone,
  children,
}: {
  icon: LucideIcon;
  title?: string;
  tone: keyof typeof TONE;
  children?: ReactNode;
}) {
  return (
    <div className={cn("mb-4 flex gap-2.5 rounded-lg px-4 py-3 text-sm", TONE[tone])}>
      <Icon icon={icon} className="mt-px" />
      <p>
        {title && <b className="block">{title}</b>}
        {children}
      </p>
    </div>
  );
}
