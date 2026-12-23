import { Text, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { styles } from "@/components/schedule/styles";
import { sessionStatusBadge } from "@/lib/schedule/session-errors";

/** "Chờ duyệt" / "Đã hủy" next to a session; nothing for approved sessions. */
export default function SessionStatusBadge({ status }: { status?: string }) {
  const badge = sessionStatusBadge(status);
  if (!badge) return null;
  return (
    <View
      style={[styles.statusBadge, { backgroundColor: badge.background, marginLeft: 4 }]}
      accessibilityLabel={`Trạng thái: ${badge.label}`}
    >
      <Ionicons
        name={status === "pending" ? "hourglass-outline" : "close-circle"}
        size={10}
        color={badge.color}
      />
      <Text style={[styles.statusText, { color: badge.color }]}>{badge.label}</Text>
    </View>
  );
}
