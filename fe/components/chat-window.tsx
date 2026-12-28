"use client";
import { useState, useRef, useCallback, useEffect, useLayoutEffect, useMemo } from "react";
import LoadMore from "@/components/load-more";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { X, Send, User } from "lucide-react";
import {
  CHAT_MESSAGE_MAX_LENGTH,
  NOT_LOADED,
  useChatStore,
} from "@/lib/stores/chat-store";
import { useAuthStore } from "@/lib/stores/auth-store";
import { prefersReducedMotion } from "@/lib/motion";

interface ChatWindowProps {
  recipient?: {
    _id: string;
    name: string;
    role: string;
  };
  // Legacy props for backward compatibility
  recipientName?: string;
  recipientRole?: string;
  currentUserName?: string;
  onClose: () => void;
}

export default function ChatWindow({
  recipient,
  recipientName,
  recipientRole,
  onClose,
}: ChatWindowProps) {
  const [text, setText] = useState("");
  const [isSending, setIsSending] = useState(false);
  const listRef = useRef<HTMLDivElement>(null);
  /** Khung tin nhắn ở lần vẽ trước, để giữ nguyên chỗ đang đọc khi danh sách đổi. */
  const view = useRef({
    recipientId: "",
    lastMessageId: "",
    /** Tin đầu tiên và vị trí của nó: trang cũ hơn chèn lên trên thì tin này bị đẩy xuống. */
    first: null as HTMLElement | null,
    firstTop: 0,
    scrollTop: 0,
    /** Đang xem các tin cuối: có tin mới thì cuộn theo. */
    atEnd: true,
  });
  const typingTimeoutRef = useRef<NodeJS.Timeout>(undefined);

  const { user: currentUser } = useAuthStore();
  const {
    messages,
    older,
    typingUsers,
    onlineUsers,
    error: chatError,
    fetchMessages,
    loadOlderMessages,
    sendMessage,
    setCurrentConversation,
    markAsRead,
    clearError,
  } = useChatStore();
  const [sendError, setSendError] = useState<string | null>(null);

  // Support both new recipient object and legacy props
  const recipientId = recipient?._id;
  const displayName = recipient?.name || recipientName || "Unknown";
  const displayRole = recipient?.role || recipientRole || "user";

  const conversationMessages = useMemo(
    () => (recipientId ? messages[recipientId] || [] : []),
    [messages, recipientId],
  );
  const { loaded, cursor, loading, error: loadError } =
    older[recipientId ?? ""] ?? NOT_LOADED;
  /** Còn tin cũ hơn chưa tải về. */
  const hasOlder = !loaded || cursor !== null;
  const loadOlder = useCallback(() => {
    if (recipientId) void loadOlderMessages(recipientId);
  }, [recipientId, loadOlderMessages]);

  const lastMessage = conversationMessages[conversationMessages.length - 1];
  const isMine = (msg: (typeof conversationMessages)[number]) => {
    // Handle both populated senderId object and string ID
    const senderId = typeof msg.senderId === "object" ? msg.senderId?._id : msg.senderId;
    return senderId === currentUser?._id;
  };
  const lastMessageId = lastMessage?._id ?? "";

  const isRecipientOnline = recipientId
    ? onlineUsers.includes(recipientId)
    : false;
  const isRecipientTyping = recipientId ? typingUsers[recipientId] : false;

  useEffect(() => {
    // Set current conversation and fetch messages only if we have a valid recipient ID
    if (recipientId) {
      setCurrentConversation(recipientId);
      fetchMessages(recipientId);
    }

    return () => {
      setCurrentConversation(null);
    };
  }, [recipientId, setCurrentConversation, fetchMessages]);

  // Thẻ trình duyệt đang ẩn thì chưa tính là đã đọc, quay lại mới tính.
  useEffect(() => {
    if (!recipientId) return;
    const markSeen = () => {
      if (document.visibilityState === "visible") markAsRead(recipientId);
    };
    markSeen();
    document.addEventListener("visibilitychange", markSeen);
    return () => document.removeEventListener("visibilitychange", markSeen);
  }, [recipientId, conversationMessages, markAsRead]);

  // Mở hội thoại, hoặc đang xem các tin cuối thì cuộn xuống tin mới. Đang đọc tin cũ thì
  // giữ nguyên chỗ, kể cả khi trang cũ hơn được chèn lên trên.
  useLayoutEffect(() => {
    const list = listRef.current;
    if (!list) return;
    const before = view.current;
    const isOpening = before.recipientId !== recipientId || !before.lastMessageId;
    const hasNew = before.lastMessageId !== lastMessageId;
    const atEnd = before.atEnd || isOpening;
    if (atEnd) {
      list.scrollTo({
        top: list.scrollHeight,
        behavior: hasNew && !isOpening && !prefersReducedMotion() ? "smooth" : "instant",
      });
    } else if (before.first?.isConnected) {
      list.scrollTop += before.first.offsetTop - before.firstTop;
    } else {
      // Lỡ quá nhiều tin nên danh sách bắt đầu lại: về tin gần chỗ đang đọc nhất.
      list.scrollTop = 0;
    }
    const first = list.querySelector<HTMLElement>("[data-message]");
    view.current = {
      recipientId: recipientId ?? "",
      lastMessageId,
      first,
      firstTop: first?.offsetTop ?? 0,
      scrollTop: list.scrollTop,
      atEnd,
    };
  }, [
    recipientId,
    conversationMessages,
    lastMessageId,
    isRecipientTyping,
    hasOlder,
    loading,
    loadError,
  ]);

  const handleScroll = () => {
    const list = listRef.current;
    if (!list) return;
    const now = view.current;
    // Chỉ coi là rời các tin cuối khi cuộn lên, không phải lúc đang cuộn dần xuống tin mới.
    if (list.scrollHeight - list.scrollTop - list.clientHeight < 40) now.atEnd = true;
    else if (list.scrollTop < now.scrollTop) now.atEnd = false;
    now.scrollTop = list.scrollTop;
  };

  const handleSend = async () => {
    if (!text.trim() || isSending || !recipientId) return;

    setIsSending(true);
    setSendError(null);
    try {
      await sendMessage(recipientId, text.trim());
      setText("");
      // Tin có thể đã hiện trước, hoặc hiện ngay sau dòng này.
      view.current.atEnd = true;
      listRef.current?.scrollTo({
        top: listRef.current.scrollHeight,
        behavior: prefersReducedMotion() ? "instant" : "smooth",
      });
    } catch {
      // Tin bị từ chối: giữ nguyên nội dung trong ô nhập để gửi lại, hiện lỗi bên dưới.
      setSendError(useChatStore.getState().error || "Chưa gửi được tin nhắn");
    } finally {
      setIsSending(false);
    }
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      handleSend();
    }
  };

  const handleTextChange = (e: React.ChangeEvent<HTMLTextAreaElement>) => {
    setText(e.target.value);
    if (sendError) {
      setSendError(null);
      clearError();
    }

    // Handle typing indicator
    if (typingTimeoutRef.current) {
      clearTimeout(typingTimeoutRef.current);
    }

    // Send typing start
    // socketService.setTyping(recipient._id, true);

    // Set timeout to stop typing
    typingTimeoutRef.current = setTimeout(() => {
      // socketService.setTyping(recipient._id, false);
    }, 1000);
  };

  const formatTime = (dateString: string) => {
    return new Date(dateString).toLocaleTimeString("vi-VN", {
      hour: "2-digit",
      minute: "2-digit",
    });
  };

  return (
    <div className="fixed inset-x-4 bottom-4 z-50 ml-auto max-w-sm sm:inset-x-0 sm:bottom-0 sm:h-screen sm:max-w-none md:max-w-md lg:max-w-lg">
      <Card className="p-4 sm:p-5 shadow-2xl sm:h-full sm:flex sm:flex-col">
        {/* Header */}
        <div className="flex items-center justify-between mb-4 pb-3 border-b">
          <div className="flex items-center gap-3">
            <div className="relative">
              <div className="w-10 h-10 rounded-full bg-linear-to-br from-blue-500 to-indigo-600 flex items-center justify-center text-white shrink-0">
                <User className="w-6 h-6" />
              </div>
              {isRecipientOnline && (
                <div className="absolute -bottom-1 -right-1 w-3 h-3 bg-green-500 rounded-full border-2 border-white"></div>
              )}
            </div>
            <div>
              <p className="font-semibold text-gray-900">{displayName}</p>
              <p className="text-xs text-gray-500 capitalize flex items-center gap-2">
                {displayRole}
                {isRecipientOnline && (
                  <span className="text-green-500">● Online</span>
                )}
              </p>
            </div>
          </div>
          <button
            onClick={onClose}
            className="p-2 rounded-lg hover:bg-gray-100 transition-colors shrink-0"
            title="Đóng"
          >
            <X className="w-5 h-5 text-gray-500" />
          </button>
        </div>

        {/* Messages */}
        <div
          ref={listRef}
          onScroll={handleScroll}
          tabIndex={0}
          role="region"
          aria-label={`Tin nhắn với ${displayName}`}
          className="min-h-64 max-h-96 sm:flex-1 sm:max-h-none relative overflow-y-auto [overflow-anchor:none] mb-4 space-y-3"
        >
          {recipientId && hasOlder && (
            <LoadMore
              scrollRef={listRef}
              loading={loading}
              error={loadError}
              onLoad={loadOlder}
            />
          )}
          {!recipientId ? (
            <div className="text-center py-8 text-gray-500">
              <p className="font-medium">Không thể trò chuyện</p>
              <p className="text-sm">
                Vui lòng chọn người nhận từ danh sách chat
              </p>
            </div>
          ) : conversationMessages.length === 0 && !hasOlder ? (
            <div className="text-center py-8 text-gray-500">
              <p className="font-medium">Chưa có tin nhắn nào</p>
              <p className="text-sm">Bắt đầu trò chuyện nhé!</p>
            </div>
          ) : (
            conversationMessages.map((msg) => {
              const isMe = isMine(msg);
              return (
                <div
                  key={msg._id}
                  data-message
                  className={`flex items-end gap-2 ${
                    isMe ? "flex-row-reverse" : ""
                  }`}
                >
                  {/* Avatar */}
                  <div
                    className={`w-8 h-8 rounded-full flex items-center justify-center text-xs font-semibold shrink-0 ${
                      isMe
                        ? "bg-linear-to-br from-green-500 to-emerald-600 text-white"
                        : "bg-linear-to-br from-blue-500 to-indigo-600 text-white"
                    }`}
                  >
                    {(isMe ? currentUser?.name : displayName)
                      ?.charAt(0)
                      .toUpperCase()}
                  </div>

                  {/* Message bubble */}
                  <div
                    className={`max-w-[70%] ${
                      isMe ? "items-end" : "items-start"
                    } flex flex-col gap-1`}
                  >
                    <div
                      className={`px-4 py-2 rounded-2xl ${
                        isMe
                          ? "bg-green-500 text-white rounded-br-none"
                          : "bg-gray-100 text-gray-900 rounded-bl-none"
                      }`}
                    >
                      <p className="text-sm wrap-break-word whitespace-pre-wrap">
                        {msg.content}
                      </p>
                    </div>
                    <p className="text-xs text-gray-500 px-2">
                      {formatTime(msg.createdAt)}
                    </p>
                  </div>
                </div>
              );
            })
          )}

          {/* Typing indicator */}
          {isRecipientTyping && (
            <div className="flex items-end gap-2">
              <div className="w-8 h-8 rounded-full bg-linear-to-br from-blue-500 to-indigo-600 flex items-center justify-center text-xs font-semibold text-white">
                {displayName.charAt(0).toUpperCase()}
              </div>
              <div className="bg-gray-100 rounded-2xl rounded-bl-none px-4 py-2">
                <div className="flex space-x-1">
                  <div className="w-2 h-2 bg-gray-400 rounded-full animate-bounce"></div>
                  <div
                    className="w-2 h-2 bg-gray-400 rounded-full animate-bounce"
                    style={{ animationDelay: "0.1s" }}
                  ></div>
                  <div
                    className="w-2 h-2 bg-gray-400 rounded-full animate-bounce"
                    style={{ animationDelay: "0.2s" }}
                  ></div>
                </div>
              </div>
            </div>
          )}
        </div>

        {/* Input */}
        {(sendError || chatError) && (
          <p role="alert" className="mb-2 text-sm text-red-600">
            {sendError || chatError}
          </p>
        )}
        <div className="flex gap-2 items-end">
          <Textarea
            value={text}
            onChange={handleTextChange}
            onKeyDown={handleKeyDown}
            placeholder="Nhập tin nhắn... "
            className="flex-1 resize-none min-h-10 max-h-30"
            rows={1}
            maxLength={CHAT_MESSAGE_MAX_LENGTH}
          />
          <Button
            onClick={handleSend}
            disabled={!text.trim() || isSending}
            className="bg-blue-600 hover:bg-blue-700 disabled:opacity-50 shrink-0"
            title="Gửi tin nhắn"
          >
            <Send className="w-4 h-4" />
          </Button>
        </div>
      </Card>
    </div>
  );
}
