"use client";

import { useEffect, useRef } from "react";
import ChildAvatar from "@/components/parent/child-avatar";
import { isLearning } from "@/lib/learning/family";
import { LEARNING_LOOK } from "@/lib/learning/text";
import { useParentDashboardStore, type ChildInfo } from "@/lib/stores/parent-dashboard-store";
import { cn } from "@/lib/utils";

function statusOf(child: ChildInfo) {
  if (child.learningStatus && !isLearning(child)) return LEARNING_LOOK[child.learningStatus].label;
  return child.archivedAt && "Đã nghỉ";
}

/** Thanh chọn con dưới tiêu đề. Một con thì không cần chọn. */
export default function ChildSwitcher() {
  const { data, selectChild } = useParentDashboardStore();
  const current = useRef<HTMLButtonElement>(null);
  const childId = data?.child?._id;

  // Nhiều con trên điện thoại: con đang xem phải nằm trong phần nhìn thấy.
  useEffect(() => {
    current.current?.scrollIntoView({ block: "nearest", inline: "nearest" });
  }, [childId]);

  if (!data || data.children.length < 2) return null;

  return (
    <div className="border-t border-gray-100 bg-white">
      <div
        role="group"
        aria-label="Chọn con"
        className="flex gap-2 overflow-x-auto px-3.5 py-2 lg:px-6"
      >
        {data.children.map((child) => {
          const active = child._id === childId;
          const note = [child.studentCode, statusOf(child)].filter(Boolean).join(" · ");
          return (
            <button
              key={child._id}
              ref={active ? current : undefined}
              type="button"
              aria-pressed={active}
              onClick={() => !active && void selectChild(child)}
              className={cn(
                "flex min-h-11 shrink-0 items-center gap-2 rounded-full border py-1 pl-1 pr-3.5 text-left text-sm leading-tight focus:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-blue-500",
                active
                  ? "border-blue-600 bg-blue-50 font-bold text-blue-700"
                  : "border-gray-200 bg-white text-gray-900 hover:bg-gray-50",
              )}
            >
              <ChildAvatar name={child.name} avatarUrl={child.avatarUrl} />
              <span>
                {child.name}
                {note && <span className="block text-xs font-normal text-gray-600">{note}</span>}
              </span>
            </button>
          );
        })}
      </div>
    </div>
  );
}
