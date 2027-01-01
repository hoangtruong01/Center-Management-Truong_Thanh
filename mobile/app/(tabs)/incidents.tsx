import { useState, useEffect, useCallback } from "react";
import {
  View,
  Text,
  ScrollView,
  TouchableOpacity,
  TextInput,
  RefreshControl,
  ActivityIndicator,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { Ionicons } from "@expo/vector-icons";
import { ChatDetailModal } from "@/components/chat/ChatDetailModal";
import { ConversationRow } from "@/components/chat/ConversationRow";
import { NewChatModal } from "@/components/chat/NewChatModal";
import { styles } from "@/components/chat/list-styles";
import { IncidentsListModal } from "@/components/incidents/IncidentsListModal";
import { useAuthStore, useChatStore } from "@/lib/stores";
import type { Conversation, ChatUser } from "@/lib/stores";
import { colors } from "@/lib/theme/colors";

export default function ChatScreen() {
  const { accessToken } = useAuthStore();
  const {
    conversations,
    fetchConversations,
    initializeSocket,
    onlineUsers,
    isLoading,
  } = useChatStore();
  const [searchQuery, setSearchQuery] = useState("");
  const [refreshing, setRefreshing] = useState(false);
  const [showNewChat, setShowNewChat] = useState(false);
  const [showChatDetail, setShowChatDetail] = useState(false);
  const [selectedUser, setSelectedUser] = useState<ChatUser | null>(null);
  const [showIncidentsList, setShowIncidentsList] = useState(false);

  useEffect(() => {
    if (accessToken) {
      initializeSocket(accessToken);
      fetchConversations();
    }
  }, [accessToken]);

  const onRefresh = useCallback(async () => {
    setRefreshing(true);
    await fetchConversations();
    setRefreshing(false);
  }, []);

  const handleOpenChat = (conversation: Conversation) => {
    setSelectedUser({
      _id: conversation.otherUser._id,
      name: conversation.otherUser.name,
      role: conversation.otherUser.role,
      isOnline: onlineUsers.includes(conversation.otherUser._id),
    });
    setShowChatDetail(true);
  };

  const handleSelectNewUser = (chatUser: ChatUser) => {
    setSelectedUser(chatUser);
    setShowChatDetail(true);
  };

  const filteredConversations = conversations.filter((conv) =>
    conv.otherUser.name
      .toLowerCase()
      .includes(searchQuery.toLowerCase()),
  );

  const totalUnread = conversations.reduce(
    (sum, conv) => sum + (conv.unreadCount || 0),
    0,
  );

  return (
    <SafeAreaView style={styles.container} edges={["left", "right"]}>
      {/* Header */}
      <View style={styles.header}>
        <View style={styles.headerLeft}>
          <Text style={styles.headerTitle}>Tin nhắn</Text>
          {totalUnread > 0 && (
            <View style={styles.headerUnreadBadge}>
              <Text style={styles.headerUnreadText}>
                {totalUnread > 99 ? "99+" : totalUnread}
              </Text>
            </View>
          )}
        </View>
        <View style={styles.headerActions}>
          <TouchableOpacity
            style={styles.headerBtn}
            onPress={() => setShowIncidentsList(true)}
            accessibilityRole="button"
            accessibilityLabel="Báo cáo sự cố"
          >
            <Ionicons name="warning-outline" size={22} color={colors.amber} />
          </TouchableOpacity>
          <TouchableOpacity
            style={styles.headerBtn}
            onPress={() => setShowNewChat(true)}
            accessibilityRole="button"
            accessibilityLabel="Tạo cuộc trò chuyện mới"
          >
            <Ionicons name="create-outline" size={22} color={colors.brandDark} />
          </TouchableOpacity>
        </View>
      </View>

      {/* Search Bar */}
      <View style={styles.searchContainer}>
        <View style={styles.searchWrapper}>
          <Ionicons name="search" size={20} color={colors.muted} />
          <TextInput
            style={styles.searchInput}
            placeholder="Tìm kiếm cuộc trò chuyện..."
            value={searchQuery}
            onChangeText={setSearchQuery}
            placeholderTextColor={colors.muted}
          />
          {searchQuery ? (
            <TouchableOpacity onPress={() => setSearchQuery("")} accessibilityRole="button" accessibilityLabel="Đóng">
              <Ionicons name="close-circle" size={18} color={colors.muted} />
            </TouchableOpacity>
          ) : null}
        </View>
      </View>

      {/* Conversations List */}
      {isLoading && conversations.length === 0 ? (
        <View style={styles.loadingContainer}>
          <ActivityIndicator size="large" color={colors.brandDark} />
        </View>
      ) : filteredConversations.length === 0 ? (
        <View style={styles.emptyContainer}>
          <Ionicons name="chatbubbles-outline" size={64} color={colors.line} />
          <Text style={styles.emptyTitle}>Chưa có cuộc trò chuyện</Text>
          <Text style={styles.emptySubtitle}>
            Nhấn nút{" "}
            <Ionicons name="create-outline" size={18} color={colors.brandDark} /> để bắt
            đầu trò chuyện mới
          </Text>
        </View>
      ) : (
        <ScrollView
          style={styles.scrollView}
          showsVerticalScrollIndicator={false}
          refreshControl={
            <RefreshControl refreshing={refreshing} onRefresh={onRefresh} />
          }
        >
          <View style={styles.listContainer}>
            {filteredConversations.map((conv) => (
              <ConversationRow
                key={conv._id}
                conv={conv}
                isOnline={onlineUsers.includes(conv.otherUser._id)}
                onPress={() => handleOpenChat(conv)}
              />
            ))}
          </View>
        </ScrollView>
      )}

      {/* Modals */}
      <NewChatModal
        visible={showNewChat}
        onClose={() => setShowNewChat(false)}
        onSelectUser={handleSelectNewUser}
      />

      <ChatDetailModal
        visible={showChatDetail}
        onClose={() => {
          setShowChatDetail(false);
          setSelectedUser(null);
        }}
        recipient={selectedUser}
      />

      <IncidentsListModal
        visible={showIncidentsList}
        onClose={() => setShowIncidentsList(false)}
      />
    </SafeAreaView>
  );
}
