import { View, Text } from "react-native";
import { messageTime } from "@/lib/chat/time";
import type { Message } from "@/lib/stores";
import { styles } from "./detail-styles";

export function MessageBubble({ message, isOwn }: { message: Message; isOwn: boolean }) {
  return (
    <View
      style={[
        styles.messageContainer,
        isOwn ? styles.ownMessage : styles.otherMessage,
      ]}
    >
      <View
        style={[
          styles.messageBubble,
          isOwn ? styles.ownBubble : styles.otherBubble,
        ]}
      >
        <Text
          style={[
            styles.messageText,
            isOwn && styles.ownMessageText,
          ]}
        >
          {message.content}
        </Text>
        <Text
          style={[
            styles.messageTime,
            isOwn && styles.ownMessageTime,
          ]}
        >
          {messageTime(message.createdAt)}
        </Text>
      </View>
    </View>
  );
}
