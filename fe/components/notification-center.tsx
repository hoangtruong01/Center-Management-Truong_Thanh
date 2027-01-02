"use client";
import { useState, useEffect, useRef } from "react";
import Link from "next/link";
import { Bell, CheckCircle, AlertCircle, Info, Megaphone } from "lucide-react";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Badge } from "@/components/ui/badge";
import { useConfirm } from "@/components/ui/confirm-dialog";
import LoadMore from "@/components/load-more";
import { useNotificationsStore, type Notification } from "@/lib/stores/notifications-store";
import socketService, {
  NOTIFICATION_NEW_EVENT,
  type NotificationRealtimePayload,
} from "@/lib/socket";
import { lessonHref } from "@/lib/attendance/open-lesson";
import { leaveHref } from "@/lib/leave/open-leave";
import { feeHref } from "@/lib/payments/fee-link";
import { scheduleHref } from "@/lib/schedule/schedule-link";
import { formatDateTime } from "@/lib/date";
import { logError } from "@/lib/log";
import { notify } from "@/lib/notify";

const READ_FAILED = "Chưa đánh dấu đã đọc được, vui lòng thử lại";
const DELETE_FAILED = "Chưa xóa được thông báo, vui lòng thử lại";

export default function NotificationCenter({ userRole }: { userRole: string }) {
  const [isOpen, setIsOpen] = useState(false);
  /** Thông báo của trung tâm đang mở để đọc đủ nội dung. */
  const [reading, setReading] = useState<Notification | null>(null);
  const bellRef = useRef<HTMLButtonElement>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const confirm = useConfirm();

  const {
    notifications,
    nextCursor,
    loaded,
    unreadCount,
    isLoading,
    error,
    fetchNotifications,
    loadMore,
    markAsRead,
    markAllAsRead,
    deleteNotification,
    clearAll,
    addIncoming,
  } = useNotificationsStore();
  /** Còn thông báo chưa tải về. */
  const hasMore = !loaded || nextCursor !== null;

  useEffect(() => {
    void fetchNotifications();
  }, [fetchNotifications]);

  useEffect(() => {
    if (!isOpen) return;
    const closeOnEscape = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      setIsOpen(false);
      bellRef.current?.focus();
    };
    document.addEventListener("keydown", closeOnEscape);
    return () => document.removeEventListener("keydown", closeOnEscape);
  }, [isOpen]);

  // Thông báo thời gian thực: thêm ngay vào danh sách và số đếm.
  // Mất kết nối rồi nối lại thì tải lại danh sách để không sót thông báo trong lúc mất mạng.
  useEffect(() => {
    // Đã kết nối sẵn thì lần "connect" kế tiếp là nối lại.
    let connectedOnce = socketService.isConnected();
    const offNew = socketService.subscribe(
      NOTIFICATION_NEW_EVENT,
      (payload: NotificationRealtimePayload) => addIncoming(payload),
    );
    const offConnect = socketService.subscribe("connect", () => {
      if (connectedOnce) void fetchNotifications();
      connectedOnce = true;
    });
    return () => {
      offNew();
      offConnect();
    };
  }, [addIncoming, fetchNotifications]);

  /** Cảnh báo về học phí là khoản quá hạn: màu đỏ như nhãn "Quá hạn". */
  const iconFor = (type: Notification["type"], isFee: boolean) => {
    switch (type) {
      case "success":
        return <CheckCircle className="text-green-600" size={18} />;
      case "warning":
        return <AlertCircle className={isFee ? "text-red-600" : "text-orange-600"} size={18} />;
      case "error":
        return <AlertCircle className="text-red-600" size={18} />;
      case "reminder":
        return <Bell className="text-purple-600" size={18} />;
      case "announcement":
        return <Megaphone className="text-violet-700" size={18} />;
      case "info":
      default:
        return <Info className="text-blue-600" size={18} />;
    }
  };

  const markOne = async (id: string) => {
    try {
      await markAsRead(id);
    } catch (error) {
      logError("Failed to mark notification as read", error);
      notify.error(READ_FAILED);
    }
  };

  const read = (n: Notification) => {
    setReading(n);
    if (n.isRead) return;
    markAsRead(n._id).catch((error) => {
      // Trung tâm vừa thu hồi thì thông báo không còn: tải lại danh sách, người đang đọc vẫn đọc tiếp.
      logError("Failed to mark announcement as read", error);
      void fetchNotifications();
    });
  };

  const remove = async (id: string) => {
    try {
      await deleteNotification(id);
    } catch (error) {
      logError("Failed to delete notification", error);
      notify.error(DELETE_FAILED);
    }
  };

  const handleMarkAll = async () => {
    try {
      await markAllAsRead();
    } catch (error) {
      logError("Failed to mark all as read", error);
      notify.error(READ_FAILED);
    }
  };

  const handleDeleteAll = async () => {
    const confirmed = await confirm({
      title: "Xóa tất cả thông báo của bạn?",
      description: "Thông báo chung của trung tâm vẫn được giữ lại.",
      confirmLabel: "Xóa tất cả",
      danger: true,
    });
    if (!confirmed) return;
    try {
      await clearAll();
    } catch (error) {
      logError("Failed to delete all notifications", error);
      notify.error(DELETE_FAILED);
    }
  };

  return (
    <div className="relative">
      <button
        ref={bellRef}
        type="button"
        onClick={() => setIsOpen(!isOpen)}
        aria-label={unreadCount > 0 ? `Thông báo, ${unreadCount} chưa đọc` : "Thông báo"}
        aria-expanded={isOpen}
        className="relative p-2 hover:bg-gray-100 rounded-full transition"
      >
        <Bell size={22} />
        {unreadCount > 0 && (
          <Badge
            className="absolute -top-1 -right-1 bg-red-600 text-white h-5 w-5 justify-center flex items-center"
            variant="destructive"
          >
            {unreadCount > 99 ? "99+" : unreadCount}
          </Badge>
        )}
      </button>

      {isOpen && (
        <Card className="absolute right-0 top-12 w-80 max-w-[calc(100vw-5.5rem)] shadow-2xl z-50 overflow-hidden">
          <div className="p-4 border-b flex justify-between items-center bg-white sticky top-0">
            <div>
              <p className="font-semibold text-gray-900">Thông báo</p>
              <p className="text-xs text-gray-500">Vai trò: {userRole}</p>
            </div>
            <div className="flex gap-2 divide-x">
              {unreadCount > 0 && (
                <button
                  onClick={handleMarkAll}
                  className="text-xs text-blue-600 hover:text-blue-800 font-medium transition-colors"
                >
                  Đọc hết
                </button>
              )}
              {(nextCursor || notifications.some((n) => n.userId)) && (
                <button
                  onClick={handleDeleteAll}
                  className="text-xs text-red-600 hover:text-red-800 font-medium transition-colors pl-2"
                >
                  Xóa tất cả
                </button>
              )}
            </div>
          </div>

          <div ref={listRef} className="max-h-80 overflow-y-auto divide-y bg-white">
            {!hasMore && notifications.length === 0 ? (
              <div className="p-8 text-center flex flex-col items-center justify-center gap-2">
                <Bell className="text-gray-300" size={32} />
                <p className="text-sm text-gray-500 font-medium">Không có thông báo</p>
              </div>
            ) : (
              notifications.map((n) => {
                const feePage = feeHref(n.link, userRole);
                const lessonPage = lessonHref(n.link, userRole);
                const schedulePage = scheduleHref(n.link, userRole);
                const href = feePage ?? lessonPage ?? leaveHref(n.link, userRole) ?? schedulePage;
                const isAnnouncement = n.type === "announcement";
                return (
                <div
                  key={n._id}
                  className={`relative p-4 flex gap-3 items-start transition-colors ${!n.isRead ? 'bg-blue-50/50' : 'hover:bg-gray-50'}`}
                >
                  <div className="mt-0.5 shrink-0 bg-white rounded-full p-1 shadow-xs border border-gray-100">
                    {iconFor(n.type, feePage !== null)}
                  </div>
                  <div className="flex-1 min-w-0">
                    <p className={`text-sm ${!n.isRead ? 'font-semibold text-gray-900' : 'font-medium text-gray-700'}`}>
                      {n.title}
                    </p>
                    <p
                      className={`mt-1 text-xs leading-relaxed text-gray-600 wrap-anywhere ${isAnnouncement ? "line-clamp-2" : "line-clamp-6"}`}
                    >
                      {n.message}
                    </p>
                    <div className="mt-2 flex items-center justify-between text-[11px] text-gray-500">
                      <span>{new Date(n.createdAt).toLocaleDateString("vi-VN", { hour: '2-digit', minute: '2-digit' })}</span>
                      <div className="flex gap-3">
                        {isAnnouncement && (
                          <button
                            type="button"
                            aria-label={`Xem chi tiết: ${n.title}`}
                            onClick={() => read(n)}
                            className="font-medium text-blue-600 transition-colors after:absolute after:inset-0 hover:text-blue-800"
                          >
                            Xem chi tiết
                          </button>
                        )}
                        {!isAnnouncement && href && (
                          <Link
                            href={href}
                            onClick={() => {
                              setIsOpen(false);
                              if (!n.isRead) void markOne(n._id);
                            }}
                            className="font-medium text-blue-600 transition-colors after:absolute after:inset-0 hover:text-blue-800"
                          >
                            {feePage ? "Xem học phí" : lessonPage ? "Điểm danh" : schedulePage ? "Xem lịch" : "Xem đơn"}
                          </Link>
                        )}
                        <button
                          onClick={() => !n.isRead && markOne(n._id)}
                          className={`relative z-10 font-medium transition-colors ${n.isRead
                              ? 'text-gray-500 cursor-default'
                              : 'text-blue-600 hover:text-blue-800'
                            }`}
                          disabled={n.isRead}
                        >
                          Đã đọc
                        </button>
                        {/* Thông báo chung (không userId) chỉ admin xoá được */}
                        {(n.userId || userRole === "admin") && (
                          <button
                            onClick={() => remove(n._id)}
                            className="relative z-10 text-red-700 hover:text-red-800 transition-colors"
                          >
                            Xóa
                          </button>
                        )}
                      </div>
                    </div>
                  </div>
                </div>
                );
              })
            )}
            {hasMore && (
              <LoadMore
                scrollRef={listRef}
                loading={isLoading}
                error={error}
                onLoad={loadMore}
              />
            )}
          </div>
        </Card>
      )}

      {reading && (
        <Dialog open onOpenChange={() => setReading(null)}>
          <DialogContent>
            <DialogHeader className="pr-8 text-left">
              <DialogTitle className="wrap-anywhere">{reading.title}</DialogTitle>
              <DialogDescription className="text-gray-600">
                {formatDateTime(reading.createdAt)} · Giáo dục Trường Thành
              </DialogDescription>
            </DialogHeader>
            <p className="mt-4 whitespace-pre-line leading-relaxed wrap-anywhere text-gray-800">{reading.message}</p>
            <DialogFooter className="mt-6">
              <Button variant="outline" className="min-h-11" onClick={() => setReading(null)}>
                Đóng
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      )}
    </div>
  );
}
