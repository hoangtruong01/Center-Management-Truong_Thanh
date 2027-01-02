"use client";

import { useState } from "react";
import MaintenanceStrip from "@/components/admin/maintenance/maintenance-strip";
import GuideInvite from "@/components/guide/guide-invite";
import GuideView from "@/components/guide/guide-view";
import HelpButton from "@/components/guide/help-button";
import NotificationCenter from "@/components/notification-center";
import AccountMenu from "@/components/shell/account-menu";
import { AllItems, BottomNav, SideMenu, type NavBadges } from "@/components/shell/nav-links";
import { PageHeadingContext } from "@/components/shell/page-heading";
import { useScrollToTop, useSection } from "@/components/shell/section";
import { ALL_ITEMS, GUIDE, HOME, labelOf, type NavRole } from "@/lib/navigation";
import { cn } from "@/lib/utils";

interface AppShellProps {
  role: NavRole;
  user: { name: string; email: string };
  avatarUrl: string | null;
  badges?: NavBadges;
  onOpenProfile: () => void;
  onLogout: () => void;
  /** Dải nằm dưới tiêu đề và dính theo khi cuộn (vd. thanh chọn con). */
  subheader?: React.ReactNode;
  children: React.ReactNode;
}

/** Khung trang sau khi đăng nhập: menu trái trên máy tính, thanh dưới trên điện thoại (UXW-08). */
export default function AppShell({
  role,
  user,
  avatarUrl,
  badges,
  onOpenProfile,
  onLogout,
  subheader,
  children,
}: AppShellProps) {
  const current = useSection();
  const [heading, setHeading] = useState<string | null>(null);
  useScrollToTop();

  return (
    <div className="min-h-dvh bg-gray-50 lg:grid lg:grid-cols-[232px_minmax(0,1fr)]">
      <a
        href="#noi-dung"
        className="sr-only focus:not-sr-only focus:fixed focus:left-3 focus:top-3 focus:z-50 focus:rounded-lg focus:bg-blue-600 focus:px-4 focus:py-2.5 focus:text-sm focus:font-semibold focus:text-white"
      >
        Đến nội dung chính
      </a>
      <SideMenu role={role} current={current} badges={badges} />
      <div className="flex min-w-0 flex-col">
        <div className="sticky top-0 z-30 border-b border-gray-200 bg-white">
          <header className="flex min-h-15 items-center gap-3 px-3.5 py-2 lg:min-h-16 lg:px-6">
            <h1 className="min-w-0 wrap-break-word text-xl font-extrabold leading-tight text-gray-900 lg:text-[26px]">
              {heading ?? labelOf(role, current)}
            </h1>
            <div className="ml-auto flex shrink-0 items-center gap-2">
              <HelpButton role={role} section={current} />
              <NotificationCenter userRole={role} />
              <AccountMenu
                name={user.name}
                email={user.email}
                avatarUrl={avatarUrl}
                onOpenProfile={onOpenProfile}
                onLogout={onLogout}
              />
            </div>
          </header>
          {role === "admin" && <MaintenanceStrip />}
          {subheader}
        </div>
        <main
          id="noi-dung"
          tabIndex={-1}
          className={cn(
            "w-full max-w-7xl flex-1 px-3.5 pt-3.5 focus:outline-none lg:px-6 lg:pt-5",
            // Chừa chỗ cho thanh dưới của điện thoại, và cho nút chat (quản trị không có nút này)
            role === "admin" ? "pb-24 lg:pb-5" : "pb-36 lg:pb-24",
          )}
        >
          {current === ALL_ITEMS && <AllItems role={role} badges={badges} />}
          {current === HOME && <GuideInvite role={role} />}
          <PageHeadingContext value={setHeading}>
            {current === GUIDE && <GuideView role={role} />}
            {children}
          </PageHeadingContext>
        </main>
      </div>
      <BottomNav role={role} current={current} badges={badges} />
    </div>
  );
}
