import { View, Text, TouchableOpacity } from "react-native";
import { getRoleColor } from "@/lib/chat/roles";
import { idOf } from "@/lib/chat/send";
import { messageTime } from "@/lib/chat/time";
import { useAuthStore } from "@/lib/stores";
import type { Conversation } from "@/lib/stores";
import { colors } from "@/lib/theme/colors";
import { styles } from "./list-styles";

interface Props {
  conv: Conversation;
  isOnline: boolean;
  onPress: () => void;
}

export function ConversationRow({ conv, isOnline, onPress }: Props) {
  const { user } = useAuthStore();

  return (
    <TouchableOpacity
      style={styles.chatItem}
      onPress={onPress}
      activeOpacity={0.7}
    >
      <View style={styles.avatarContainer}>
        <View style={[styles.avatar, { backgroundColor: isOnline ? getRoleColor(conv.otherUser.role) : colors.muted }]}>
          <Text style={styles.avatarText}>
            {conv.otherUser.name.charAt(0).toUpperCase()}
          </Text>
        </View>
        {isOnline && <View style={styles.onlineBadge} />}
      </View>

      <View style={styles.chatContent}>
        <View style={styles.chatItemHeader}>
          <Text style={styles.chatName} numberOfLines={1}>
            {conv.otherUser.name}
          </Text>
          <Text style={styles.chatTime}>
            {conv.lastMessage
              ? messageTime(conv.lastMessage.createdAt)
              : ""}
          </Text>
        </View>
        <View style={styles.chatFooter}>
          <Text
            style={[
              styles.lastMessage,
              conv.unreadCount > 0 && styles.lastMessageUnread,
            ]}
            numberOfLines={1}
          >
            {conv.lastMessage ? (
              <>
                {idOf(conv.lastMessage.senderId) === idOf(user?._id) ? "Bạn: " : ""}
                {conv.lastMessage.content}
              </>
            ) : "Chưa có tin nhắn"}
          </Text>
          {conv.unreadCount > 0 && (
            <View style={styles.unreadBadge}>
              <Text style={styles.unreadText}>
                {conv.unreadCount}
              </Text>
            </View>
          )}
        </View>
      </View>
    </TouchableOpacity>
  );
}
