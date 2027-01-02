import type { Metadata } from "next";
import type React from "react";
import { Manrope, JetBrains_Mono } from "next/font/google";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import Toaster from "@/components/ui/toaster";
import ChatButton from "@/components/chat-button";
import MaintenanceGate from "@/components/maintenance-gate";
import MustChangePasswordGate from "@/components/must-change-password-gate";
import "./globals.css";

const manrope = Manrope({
  subsets: ["latin", "vietnamese"],
  variable: "--font-manrope",
});
const jetbrainsMono = JetBrains_Mono({
  subsets: ["latin", "vietnamese"],
  variable: "--font-jetbrains",
});

export const metadata: Metadata = {
  title: "Trường Thành Education - Quản lý trung tâm dạy thêm",
  description:
    "Hệ thống quản lý trung tâm dạy thêm hiệu quả với dashboard cho học sinh, giáo viên, phụ huynh và quản trị viên",
  // Icon của tab trình duyệt: app/favicon.ico, Next tự thêm.
  icons: { apple: "/apple-icon.png" },
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="vi">
      <body
        suppressHydrationWarning
        className={`${manrope.variable} ${jetbrainsMono.variable} font-sans antialiased`}
      >
        {children}
        <ChatButton />
        <MustChangePasswordGate />
        <MaintenanceGate />
        <ConfirmDialog />
        <Toaster />
      </body>
    </html>
  );
}
