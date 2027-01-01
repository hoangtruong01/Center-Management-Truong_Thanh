"use client";

import Link from "next/link";
import { ClipboardList, CircleHelp, Phone, UserRound } from "lucide-react";
import type { ChatRecipient } from "@/components/chat-window";
import ContactRow from "@/components/contact-row";
import { Card } from "@/components/ui/card";
import { IconTile, type IconTone } from "@/components/ui/icon";
import { HOTLINES, telHref } from "@/lib/guide/hotlines";
import { GUIDE, pathOf } from "@/lib/navigation";
import { useChatStore } from "@/lib/stores/chat-store";

const SUPPORT: { label: string; href: string; icon: typeof Phone; tone: IconTone }[] = [
  ...HOTLINES.map((phone) => ({
    label: `Gọi ${phone}`,
    href: telHref(phone),
    icon: Phone,
    tone: "blue" as const,
  })),
  { label: "Câu hỏi thường gặp", href: pathOf("student", GUIDE), icon: CircleHelp, tone: "amber" },
  { label: "Góp ý", href: pathOf("student", "incidents"), icon: ClipboardList, tone: "violet" },
];

interface ContactsPanelProps {
  classes: { name: string; teacherName?: string }[];
  onChat: (teacher: ChatRecipient) => void;
}

/** Màn Liên hệ của học sinh. */
export default function ContactsPanel({ classes, onChat }: ContactsPanelProps) {
  const teachers = useChatStore((state) => state.availableUsers);

  return (
    <Card className="overflow-hidden">
      <p className="px-4 py-4 text-sm text-gray-600">Nhắn tin trực tiếp với giáo viên của bạn</p>
      {teachers.length === 0 && (
        <div className="flex flex-col items-center gap-2 border-t border-gray-200 px-4 py-8 text-center text-sm text-gray-600">
          <IconTile icon={UserRound} />
          <p className="font-bold text-gray-900">Chưa có giáo viên nào</p>
          <p>Bạn cần tham gia lớp học để liên hệ với giáo viên</p>
        </div>
      )}
      <ul className="border-t border-gray-200">
        {teachers.map((teacher) => {
          const own = classes.find(({ teacherName }) => teacherName === teacher.name);
          return (
            <ContactRow
              key={teacher._id}
              name={teacher.name}
              detail={own ? `Giáo viên lớp ${own.name}` : "Giáo viên"}
              isOnline={!!teacher.isOnline}
              onChat={() => onChat(teacher)}
            />
          );
        })}
      </ul>

      <div className="border-t border-gray-200 p-4">
        <h2 className="mb-3 text-sm font-semibold text-gray-700">Hỗ trợ nhanh</h2>
        <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
          {SUPPORT.map(({ label, href, icon, tone }) => (
            <Link
              key={label}
              href={href}
              className="flex flex-col items-center gap-1.5 rounded-xl border border-gray-200 p-3 text-center text-[13px] font-semibold text-gray-900 transition-colors hover:bg-gray-50 focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-500"
            >
              <IconTile icon={icon} tone={tone} />
              {label}
            </Link>
          ))}
        </div>
      </div>
    </Card>
  );
}
