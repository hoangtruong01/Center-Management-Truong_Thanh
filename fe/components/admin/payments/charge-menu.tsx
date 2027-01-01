import { useEffect, useRef, type KeyboardEvent } from "react";
import { ChevronDown } from "lucide-react";
import { ACTION } from "@/components/admin/payments/charge-actions";
import { Button } from "@/components/ui/button";
import { Icon } from "@/components/ui/icon";
import type { ChargeAction } from "@/lib/payments/charge";
import { cn } from "@/lib/utils";

interface ChargeMenuProps {
  id: string;
  name: string;
  actions: ChargeAction[];
  open: boolean;
  /** Mở lên trên, cho các dòng cuối danh sách. */
  upward: boolean;
  onToggle: (open: boolean) => void;
  onPick: (action: ChargeAction) => void;
}

/** Nút "Sửa khoản" và menu việc làm được. Escape do hộp chứa nó đóng. */
export default function ChargeMenu({ id, name, actions, open, upward, onToggle, onPick }: ChargeMenuProps) {
  const root = useRef<HTMLDivElement>(null);
  const toggle = useRef(onToggle);
  useEffect(() => {
    toggle.current = onToggle;
  });

  useEffect(() => {
    if (!open) return;
    root.current?.querySelector<HTMLElement>("[role=menuitem]")?.focus();
    const onPointerDown = (e: PointerEvent) => {
      if (!root.current?.contains(e.target as Node)) toggle.current(false);
    };
    document.addEventListener("pointerdown", onPointerDown);
    return () => document.removeEventListener("pointerdown", onPointerDown);
  }, [open]);

  const move = (e: KeyboardEvent) => {
    const items = [...(root.current?.querySelectorAll<HTMLElement>("[role=menuitem]") ?? [])];
    const at = items.indexOf(document.activeElement as HTMLElement);
    const next = { ArrowDown: at + 1, ArrowUp: at - 1, Home: 0, End: -1 }[e.key];
    if (next === undefined) return;
    e.preventDefault();
    items.at(next % items.length)?.focus();
  };

  return (
    <div
      ref={root}
      className="relative"
      onBlur={(e) => {
        if (open && e.relatedTarget && !e.currentTarget.contains(e.relatedTarget)) onToggle(false);
      }}
    >
      <Button
        id={id}
        type="button"
        variant="outline"
        size="sm"
        className="min-h-10"
        aria-haspopup="menu"
        aria-expanded={open}
        aria-label={`Sửa khoản của ${name}`}
        onClick={() => onToggle(!open)}
      >
        Sửa khoản <ChevronDown className="h-4 w-4" aria-hidden />
      </Button>
      {open && (
        <div
          role="menu"
          aria-label={`Sửa khoản của ${name}`}
          onKeyDown={move}
          className={cn(
            "absolute right-0 z-10 w-52 rounded-xl border border-gray-200 bg-white p-1 shadow-lg",
            upward ? "bottom-full mb-1" : "top-full mt-1",
          )}
        >
          {actions.map((action) => (
            <button
              key={action}
              type="button"
              role="menuitem"
              tabIndex={-1}
              onClick={() => onPick(action)}
              className="flex min-h-10 w-full items-center gap-2.5 rounded-lg px-3 text-left text-sm font-semibold text-gray-900 hover:bg-gray-50 focus:bg-gray-100 focus:outline-none"
            >
              <Icon icon={ACTION[action].icon} flat={action === "unwaive"} />
              {ACTION[action].label}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
