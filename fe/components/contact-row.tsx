import { MessageCircle, UserRound } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Icon, IconTile } from "@/components/ui/icon";
import { cn } from "@/lib/utils";

interface ContactRowProps {
  name: string;
  detail: string;
  /** Bỏ trống khi màn đó không biết người này có đang hoạt động hay không. */
  isOnline?: boolean;
  onChat: () => void;
}

/** Một người trong màn Liên hệ, đặt trong <ul>. */
export default function ContactRow({ name, detail, isOnline, onChat }: ContactRowProps) {
  return (
    <li className="flex flex-wrap items-center gap-3 border-t border-gray-200 px-4 py-3 first:border-t-0">
      <IconTile icon={UserRound} className="rounded-full" />
      <div className="min-w-0 flex-1 basis-32">
        <p className="wrap-break-word font-bold text-gray-900">{name}</p>
        <p className="wrap-break-word text-[13px] text-gray-600">{detail}</p>
        {isOnline !== undefined && (
          <p className="flex items-center gap-1.5 text-[13px] text-gray-600">
            <span aria-hidden className={cn("h-2 w-2 rounded-full", isOnline ? "bg-green-600" : "bg-gray-300")} />
            {isOnline ? "Đang hoạt động" : "Không hoạt động"}
          </p>
        )}
      </div>
      <Button className="min-h-10" aria-label={`Chat với ${name}`} onClick={onChat}>
        <Icon icon={MessageCircle} className="mr-1.5" />
        Chat
      </Button>
    </li>
  );
}
