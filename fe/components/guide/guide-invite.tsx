"use client";

import { useState } from "react";
import Link from "next/link";
import { BookOpen } from "lucide-react";
import { IconTile } from "@/components/ui/icon";
import { closeInvite, isInviteClosed } from "@/lib/guide/invite";
import { GUIDE, pathOf, type NavRole } from "@/lib/navigation";
import { useAuthStore } from "@/lib/stores/auth-store";
import { cn } from "@/lib/utils";

const BUTTON =
  "inline-flex min-h-11 flex-1 items-center justify-center whitespace-nowrap rounded-[10px] border px-4 text-sm font-semibold transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 focus-visible:ring-offset-2 sm:flex-none";

/** Lời mời ở Tổng quan, hiện tới khi người dùng bấm một trong hai nút. */
export default function GuideInvite({ role }: { role: NavRole }) {
  const userId = useAuthStore((state) => state.user?._id);
  return userId ? <Invite key={userId} role={role} userId={userId} /> : null;
}

function Invite({ role, userId }: { role: NavRole; userId: string }) {
  const [closed, setClosed] = useState(() => isInviteClosed(userId));
  if (closed) return null;

  const close = () => {
    closeInvite(userId);
    setClosed(true);
  };

  return (
    <section
      aria-label="Lời mời xem hướng dẫn"
      className="mb-4 flex flex-wrap items-center gap-3 rounded-[20px] bg-white px-4 py-4 sm:px-5"
    >
      <IconTile icon={BookOpen} />
      <div className="min-w-0 flex-[1_1_170px]">
        <p className="font-bold text-gray-900">Mới dùng lần đầu?</p>
        <p className="text-[13px] text-gray-600">
          Xem cách làm những việc hay dùng nhất, mỗi việc vài bước.
        </p>
      </div>
      <div className="flex w-full gap-3 sm:w-auto">
        <button type="button" onClick={close} className={cn(BUTTON, "border-gray-300 text-gray-900 hover:bg-gray-50")}>
          Để sau
        </button>
        <Link
          href={pathOf(role, GUIDE)}
          onClick={close}
          className={cn(BUTTON, "border-blue-600 bg-blue-600 text-white hover:bg-blue-700")}
        >
          Xem hướng dẫn
        </Link>
      </div>
    </section>
  );
}
