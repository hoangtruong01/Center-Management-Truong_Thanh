import { Text, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { styles } from "@/components/schedule/styles";
import { sessionStatusBadge } from "@/lib/schedule/session-errors";
import { cancelledSlotLabel } from "@/lib/schedule/cancelled-slots";

/**
 * "Chờ duyệt" / "Đã hủy" next to a session; nothing for approved sessions.
 * A fixed slot whose lesson was cancelled shows "Nghỉ · <lý do>".
 */
export default function SessionStatusBadge({
  status,
  cancelledSlot,
  reason,
}: {
  status?: string;
  cancelledSlot?: boolean;
  reason?: string;
}) {
  const badge = sessionStatusBadge(status);
  if (!badge) return null;
  const label = cancelledSlot ? cancelledSlotLabel(reason) : badge.label;
  return (
    <View
      style={[
        styles.statusBadge,
        { backgroundColor: badge.background, marginLeft: 4, flexShrink: 1 },
      ]}
      accessibilityLabel={`Trạng thái: ${label}`}
    >
      <Ionicons
        name={status === "pending" ? "hourglass-outline" : "close-circle"}
        size={10}
        color={badge.color}
      />
      <Text
        style={[styles.statusText, { color: badge.color, flexShrink: 1 }]}
        numberOfLines={1}
      >
        {label}
      </Text>
    </View>
  );
}
