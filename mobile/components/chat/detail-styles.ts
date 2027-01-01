import { StyleSheet } from "react-native";
import { colors } from "@/lib/theme/colors";

export const styles = StyleSheet.create({
  loadingContainer: {
    flex: 1,
    justifyContent: "center",
    alignItems: "center",
  },
  chatDetailHeader: {
    flexDirection: "row",
    alignItems: "center",
    paddingHorizontal: 16,
    paddingVertical: 12,
    borderBottomWidth: 1,
    borderBottomColor: colors.line,
    backgroundColor: colors.white,
  },
  chatDetailInfo: {
    flexDirection: "row",
    alignItems: "center",
    flex: 1,
  },
  chatAvatarWrapper: {
    position: "relative",
    marginRight: 12,
  },
  chatDetailAvatar: {
    width: 40,
    height: 40,
    borderRadius: 20,
    justifyContent: "center",
    alignItems: "center",
  },
  chatDetailAvatarText: {
    color: colors.white,
    fontSize: 16,
    fontWeight: "bold",
  },
  chatOnlineDot: {
    position: "absolute",
    bottom: 0,
    right: 0,
    width: 12,
    height: 12,
    borderRadius: 6,
    backgroundColor: colors.green,
    borderWidth: 2,
    borderColor: colors.white,
  },
  chatDetailName: {
    fontSize: 16,
    fontWeight: "600",
    color: colors.ink,
  },
  chatDetailRole: {
    fontSize: 12,
    color: colors.muted,
  },
  messagesList: {
    padding: 16,
  },
  messageContainer: {
    marginBottom: 12,
  },
  ownMessage: {
    alignItems: "flex-end",
  },
  otherMessage: {
    alignItems: "flex-start",
  },
  messageBubble: {
    maxWidth: "80%",
    padding: 12,
    borderRadius: 16,
  },
  ownBubble: {
    backgroundColor: colors.brand,
    borderBottomRightRadius: 4,
  },
  otherBubble: {
    backgroundColor: colors.white,
    borderBottomLeftRadius: 4,
  },
  messageText: {
    fontSize: 15,
    color: colors.ink,
  },
  ownMessageText: {
    color: colors.white,
  },
  messageTime: {
    fontSize: 10,
    color: colors.muted,
    marginTop: 4,
  },
  ownMessageTime: {
    color: colors.white,
  },
  typingIndicator: {
    padding: 16,
    paddingTop: 0,
  },
  typingText: {
    fontSize: 12,
    color: colors.muted,
    fontStyle: "italic",
  },
  inputContainer: {
    flexDirection: "row",
    alignItems: "flex-end",
    padding: 12,
    borderTopWidth: 1,
    borderTopColor: colors.line,
  },
  chatInput: {
    flex: 1,
    backgroundColor: colors.page,
    borderRadius: 20,
    paddingHorizontal: 16,
    paddingVertical: 10,
    fontSize: 15,
    maxHeight: 100,
    color: colors.ink,
  },
  sendButton: {
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: colors.brand,
    justifyContent: "center",
    alignItems: "center",
    marginLeft: 8,
  },
  sendButtonDisabled: {
    backgroundColor: colors.graySoft,
  },
  emptyMessages: {
    flex: 1,
    justifyContent: "center",
    alignItems: "center",
  },
  emptyMsgText: {
    fontSize: 16,
    color: colors.muted,
    marginTop: 12,
  },
  emptyMsgSubtext: {
    fontSize: 14,
    color: colors.muted,
    marginTop: 4,
  },

  sheet: {
    flex: 1,
    backgroundColor: colors.page,
  },
  closeBtn: {
    width: 40,
    height: 40,
    justifyContent: "center",
    alignItems: "center",
  },
});
