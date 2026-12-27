"use client";

import { useEffect, useRef, useState } from "react";
import { CircleUserRound, LogOut } from "lucide-react";

interface AccountMenuProps {
  name: string;
  email: string;
  avatarUrl: string | null;
  onOpenProfile: () => void;
  onLogout: () => void;
}

const ITEM =
  "flex min-h-10 w-full items-center gap-2.5 px-4 py-2 text-left text-sm text-gray-700 hover:bg-gray-100 focus:outline-none focus-visible:bg-gray-100 focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-blue-500";

/** Ảnh đại diện ở góc phải: mở hồ sơ hoặc đăng xuất. */
export default function AccountMenu({ name, email, avatarUrl, onOpenProfile, onLogout }: AccountMenuProps) {
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (e: PointerEvent) => {
      if (!root.current?.contains(e.target as Node)) setOpen(false);
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      setOpen(false);
      trigger.current?.focus();
    };
    document.addEventListener("pointerdown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [open]);

  const choose = (action: () => void) => () => {
    setOpen(false);
    action();
  };

  return (
    <div ref={root} className="relative">
      <button
        ref={trigger}
        type="button"
        aria-label="Tài khoản của tôi"
        aria-expanded={open}
        onClick={() => setOpen(!open)}
        className="grid h-10 w-10 place-items-center rounded-full focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-500"
      >
        <span className="grid h-[34px] w-[34px] place-items-center overflow-hidden rounded-full bg-blue-50 text-sm font-bold text-blue-700">
          {avatarUrl ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={avatarUrl} alt="" className="h-full w-full object-cover" />
          ) : (
            name.trim().charAt(0).toUpperCase()
          )}
        </span>
      </button>

      {open && (
        <div className="absolute right-0 top-12 z-50 w-60 rounded-xl border border-gray-200 bg-white py-1.5 shadow-lg">
          <div className="mb-1 border-b border-gray-200 px-4 py-2.5">
            <p className="truncate text-sm font-semibold text-gray-900">{name}</p>
            <p className="truncate text-xs text-gray-600">{email}</p>
          </div>
          <button type="button" className={ITEM} onClick={choose(onOpenProfile)}>
            <CircleUserRound className="h-5 w-5" aria-hidden />
            Hồ sơ
          </button>
          <button type="button" className={ITEM} onClick={choose(onLogout)}>
            <LogOut className="h-5 w-5" aria-hidden />
            Đăng xuất
          </button>
        </div>
      )}
    </div>
  );
}
