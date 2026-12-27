import { Text } from "react-native";
import { styles } from "@/components/schedule/styles";

/** Why a weekly lesson is off, on its own line so it never hides the class name. */
export default function LeaveReason({
  item,
}: {
  item: { isCancelledSlot?: boolean; cancelReason?: string };
}) {
  if (!item.isCancelledSlot || !item.cancelReason) return null;
  return (
    <Text style={[styles.subject, { color: "#B91C1C" }]} numberOfLines={2}>
      {item.cancelReason}
    </Text>
  );
}
