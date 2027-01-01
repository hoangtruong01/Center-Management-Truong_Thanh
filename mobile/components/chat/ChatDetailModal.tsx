import { useState, useEffect, useRef } from "react";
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
import ComposerNote from "@/components/chat/ComposerNote";
import { useOlderMessages } from "@/components/chat/older-messages";
import { getRoleColor, getRoleLabel } from "@/lib/chat/roles";
import { CHAT_MAX_LENGTH, idOf, validateChatText } from "@/lib/chat/send";
import { useAuthStore, useChatStore } from "@/lib/stores";
import type { Message, ChatUser } from "@/lib/stores";
import { colors } from "@/lib/theme/colors";
import { MessageBubble } from "./MessageBubble";
import { styles } from "./detail-styles";

export function ChatDetailModal({
  visible,
  onClose,
  recipient,
}: {
  visible: boolean;
  onClose: () => void;
  recipient: ChatUser | null;
}) {
  const { user, accessToken } = useAuthStore();
  const {
    messages,
    fetchMessages,
    sendMessage,
    setCurrentConversation,
    initializeSocket,
    typingUsers,
    onlineUsers,
    isLoading,
    markAsRead,
  } = useChatStore();
  const [inputText, setInputText] = useState("");
  const [sending, setSending] = useState(false);
  const [sendError, setSendError] = useState<string | null>(null);
  const scrollViewRef = useRef<FlatList>(null);
  const olderMessages = useOlderMessages(recipient?._id);

  useEffect(() => {
    setSendError(null);
    if (visible && recipient && accessToken) {
      initializeSocket(accessToken);
      setCurrentConversation(recipient._id);
      fetchMessages(recipient._id);
      markAsRead(recipient._id);
    }

    return () => {
      if (recipient) {
        setCurrentConversation(null);
      }
    };
  }, [visible, recipient, accessToken]);

  const conversationMessages = recipient
    ? messages[recipient._id] || []
    : [];

  const handleSend = async () => {
    if (!recipient || sending) return;
    const invalid = validateChatText(inputText);
    if (invalid) {
      setSendError(invalid);
      return;
    }
    setSending(true);
    setSendError(null);
    const result = await sendMessage(recipient._id, inputText);
    setSending(false);
    // A refused message keeps its text so it can be fixed and sent again
    if (result.ok) setInputText("");
    else setSendError(result.error);
  };
  const canSend = !!inputText.trim() && !sending;

  const isOnline = recipient ? onlineUsers.includes(recipient._id) : false;

  const renderMessage = ({ item }: { item: Message }) => (
    <MessageBubble message={item} isOwn={idOf(item.senderId) === idOf(user?._id)} />
  );

  if (!recipient) return null;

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
        keyboardVerticalOffset={Platform.OS === "ios" ? 63 : 0}
      >
        <SafeAreaView
          style={[styles.sheet, { flex: 1 }]}
          edges={['top', 'bottom']}
        >
          {/* Header */}
          <View style={styles.chatDetailHeader}>
            <TouchableOpacity
              onPress={onClose}
              style={styles.closeBtn}
              hitSlop={{ top: 15, bottom: 15, left: 15, right: 15 }}
              accessibilityRole="button"
              accessibilityLabel="Quay lại"
            >
              <Ionicons name="arrow-back" size={24} color={colors.ink} />
            </TouchableOpacity>
            <View style={styles.chatDetailInfo}>
              <View style={styles.chatAvatarWrapper}>
                <View style={[styles.chatDetailAvatar, { backgroundColor: getRoleColor(recipient.role) }]}>
                  <Text style={styles.chatDetailAvatarText}>
                    {recipient.name.charAt(0).toUpperCase()}
                  </Text>
                </View>
                {isOnline && <View style={styles.chatOnlineDot} />}
              </View>
              <View>
                <Text style={styles.chatDetailName}>{recipient.name}</Text>
                <Text style={styles.chatDetailRole}>
                  {getRoleLabel(recipient.role)}
                  {isOnline ? " • Trực tuyến" : ""}
                </Text>
              </View>
            </View>
          </View>

          {/* Messages Area */}
          <View style={{ flex: 1, backgroundColor: colors.page }}>
            {isLoading && conversationMessages.length === 0 ? (
              <View style={styles.loadingContainer}>
                <ActivityIndicator size="large" color={colors.brandDark} />
              </View>
            ) : conversationMessages.length === 0 ? (
              <View style={styles.emptyMessages}>
                <Ionicons name="chatbubbles-outline" size={64} color={colors.line} />
                <Text style={styles.emptyMsgText}>Chưa có tin nhắn</Text>
                <Text style={styles.emptyMsgSubtext}>Hãy gửi tin nhắn đầu tiên!</Text>
              </View>
            ) : (
              <FlatList
                ref={scrollViewRef}
                // Newest first, because the list is drawn upside down
                data={[...conversationMessages].reverse()}
                renderItem={renderMessage}
                keyExtractor={(item) => item._id}
                contentContainerStyle={[styles.messagesList, { paddingBottom: 10 }]}
                inverted={true}
                {...olderMessages}
                showsVerticalScrollIndicator={false}
              />
            )}
          </View>

          {/* Typing indicator */}
          {recipient && typingUsers[recipient._id] && (
            <View style={styles.typingIndicator}>
              <Text style={styles.typingText}>
                {recipient.name} đang nhập...
              </Text>
            </View>
          )}

          {/* Input */}
          <ComposerNote error={sendError} text={inputText} />
          <View style={styles.inputContainer}>
            <TextInput
              style={styles.chatInput}
              placeholder="Nhập tin nhắn..."
              value={inputText}
              onChangeText={(t) => {
                setInputText(t);
                if (sendError) setSendError(null);
              }}
              maxLength={CHAT_MAX_LENGTH}
              multiline
              placeholderTextColor={colors.muted}
            />
            <TouchableOpacity
              style={[
                styles.sendButton,
                !canSend && styles.sendButtonDisabled,
              ]}
              onPress={handleSend}
              disabled={!canSend}
              accessibilityRole="button"
              accessibilityLabel="Gửi"
              accessibilityState={{ disabled: !canSend, busy: sending }}
            >
              {sending ? (
                <ActivityIndicator size="small" color={colors.muted} />
              ) : (
                <Ionicons
                  name="send"
                  size={20}
                  color={canSend ? colors.white : colors.muted}
                />
              )}
            </TouchableOpacity>
          </View>
        </SafeAreaView>
      </KeyboardAvoidingView>
    </Modal>
  );
}
