import { StyleSheet } from "react-native";
import { colors } from "@/lib/theme/colors";

export const styles = StyleSheet.create({
  newChatContainer: {
    backgroundColor: colors.white,
    borderTopLeftRadius: 20,
    borderTopRightRadius: 20,
    maxHeight: "80%",
    paddingBottom: 20,
  },
  newChatHeader: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    padding: 16,
    borderBottomWidth: 1,
    borderBottomColor: colors.line,
  },
  newChatTitle: {
    fontSize: 18,
    fontWeight: "600",
    color: colors.ink,
  },
  newChatSearch: {
    flexDirection: "row",
    alignItems: "center",
    margin: 16,
    padding: 12,
    backgroundColor: colors.page,
    borderRadius: 12,
  },
  newChatSearchInput: {
    flex: 1,
    marginLeft: 8,
    fontSize: 15,
    color: colors.ink,
  },
  userItem: {
    flexDirection: "row",
    alignItems: "center",
    padding: 12,
    marginHorizontal: 16,
    borderBottomWidth: 1,
    borderBottomColor: colors.line,
  },
  userAvatarContainer: {
    position: "relative",
    marginRight: 12,
  },
  userAvatar: {
    width: 48,
    height: 48,
    borderRadius: 24,
    justifyContent: "center",
    alignItems: "center",
  },
  userAvatarText: {
    color: colors.white,
    fontSize: 18,
    fontWeight: "bold",
  },
  onlineDot: {
    position: "absolute",
    bottom: 2,
    right: 2,
    width: 12,
    height: 12,
    borderRadius: 6,
    backgroundColor: colors.green,
    borderWidth: 2,
    borderColor: colors.white,
  },
  userInfo: {
    flex: 1,
  },
  userName: {
    fontSize: 16,
    fontWeight: "600",
    color: colors.ink,
  },
  userRole: {
    fontSize: 13,
    color: colors.muted,
  },
  emptyUsers: {
    padding: 40,
    alignItems: "center",
  },
  emptyUsersText: {
    fontSize: 14,
    color: colors.muted,
  },

});
