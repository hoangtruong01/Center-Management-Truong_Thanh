import { useState, useEffect } from "react";
import {
  View,
  Text,
  TouchableOpacity,
  TextInput,
  Modal,
  FlatList,
  KeyboardAvoidingView,
  Platform,
  ActivityIndicator,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { Ionicons } from "@expo/vector-icons";
import { getRoleColor, getRoleLabel } from "@/lib/chat/roles";
import { useChatStore } from "@/lib/stores";
import type { ChatUser } from "@/lib/stores";
import { colors } from "@/lib/theme/colors";
import { styles } from "./new-chat-styles";

export function NewChatModal({
  visible,
  onClose,
  onSelectUser,
}: {
  visible: boolean;
  onClose: () => void;
  onSelectUser: (user: ChatUser) => void;
}) {
  const {
    availableUsers,
    fetchAvailableUsers,
    isLoading,
    onlineUsers,
  } = useChatStore();
  const [searchQuery, setSearchQuery] = useState("");

  useEffect(() => {
    if (visible) {
      fetchAvailableUsers();
    }
  }, [visible]);

  const filteredUsers = availableUsers.filter((user) =>
    user.name.toLowerCase().includes(searchQuery.toLowerCase()),
  );

  return (
    <Modal
      visible={visible}
      animationType="slide"
      presentationStyle="pageSheet"
      onRequestClose={onClose}
    >
      <KeyboardAvoidingView
        behavior={Platform.OS === "ios" ? "padding" : "height"}
        style={{ flex: 1 }}
      >
        <SafeAreaView
          style={[styles.newChatContainer, { flex: 1, backgroundColor: colors.white }]}
          edges={['top', 'bottom']}
        >
          {/* Header */}
          <View style={styles.newChatHeader}>
            <Text style={styles.newChatTitle}>Tin nhắn mới</Text>
            <TouchableOpacity
              onPress={onClose}
              hitSlop={{ top: 15, bottom: 15, left: 15, right: 15 }}
              accessibilityRole="button"
              accessibilityLabel="Đóng"
            >
              <Ionicons name="close" size={24} color={colors.muted} />
            </TouchableOpacity>
          </View>

          {/* Search Input */}
          <View style={styles.newChatSearch}>
            <Ionicons name="search" size={20} color={colors.muted} />
            <TextInput
              style={styles.newChatSearchInput}
              placeholder="Tìm kiếm người dùng..."
              value={searchQuery}
              onChangeText={setSearchQuery}
              placeholderTextColor={colors.muted}
              autoFocus={false}
            />
          </View>

          {/* Danh sách User */}
          {isLoading ? (
            <ActivityIndicator
              size="large"
              color={colors.brandDark}
              style={{ marginTop: 20 }}
            />
          ) : (
            <FlatList
              data={filteredUsers}
              keyExtractor={(item) => item._id}
              keyboardShouldPersistTaps="handled"
              showsVerticalScrollIndicator={false}
              renderItem={({ item }) => (
                <TouchableOpacity
                  style={styles.userItem}
                  onPress={() => {
                    onSelectUser(item);
                    onClose();
                  }}
                >
                  <View style={styles.userAvatarContainer}>
                    <View style={[styles.userAvatar, { backgroundColor: onlineUsers.includes(item._id) ? getRoleColor(item.role) : colors.muted }]}>
                      <Text style={styles.userAvatarText}>
                        {item.name.charAt(0).toUpperCase()}
                      </Text>
                    </View>
                    {onlineUsers.includes(item._id) && (
                      <View style={styles.onlineDot} />
                    )}
                  </View>
                  <View style={styles.userInfo}>
                    <Text style={styles.userName}>{item.name}</Text>
                    <Text style={styles.userRole}>
                      {getRoleLabel(item.role)}
                    </Text>
                  </View>
                </TouchableOpacity>
              )}
              ListEmptyComponent={
                <View style={styles.emptyUsers}>
                  <Text style={styles.emptyUsersText}>
                    Không tìm thấy người dùng
                  </Text>
                </View>
              }
            />
          )}
        </SafeAreaView>
      </KeyboardAvoidingView>
    </Modal>
  );
}
