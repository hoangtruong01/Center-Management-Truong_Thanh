import LoadMoreFooter from "@/components/LoadMoreFooter";
import { useChatStore } from "@/lib/stores/chat-store";

/**
 * Props of the message list for loading older messages when it is scrolled up.
 * The list is inverted: its end and its footer are at the top of the screen.
 */
export function useOlderMessages(otherUserId: string | undefined) {
  const older = useChatStore((s) => (otherUserId ? s.older[otherUserId] : undefined));
  const loadOlderMessages = useChatStore((s) => s.loadOlderMessages);
  const load = () => {
    if (otherUserId) void loadOlderMessages(otherUserId);
  };
  return {
    // After a failed page only "Thử lại" asks again
    onEndReached: () => {
      if (!older?.failed) load();
    },
    onEndReachedThreshold: 0.5,
    ListFooterComponent: (
      <LoadMoreFooter
        loading={!!older?.loading}
        error={older?.failed ? "Chưa tải được tin nhắn cũ hơn." : null}
        onRetry={load}
      />
    ),
  };
}
