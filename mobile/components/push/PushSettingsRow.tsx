import { ActivityIndicator, Linking, StyleSheet, Switch, Text, TouchableOpacity, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { useAuthStore } from "@/lib/stores/auth-store";
import { usePushStore } from "@/lib/push/use-push";

/**
 * "Thông báo trên điện thoại" in Profile (approved draft). Renders nothing
 * when push is off for this build or not possible on this phone.
 */
export default function PushSettingsRow({ isDark }: { isDark?: boolean }) {
  const user = useAuthStore((s) => s.user);
  const { userId, permission, preference, registered, busy, enable, disable } =
    usePushStore();

  if (!user || userId !== user._id || permission === "unavailable") return null;

  const blocked = permission === "blocked";
  const on = permission === "granted" && preference !== "off";
  const status = blocked
    ? "Đang tắt trong Cài đặt của điện thoại"
    : on
      ? registered
        ? "Đang bật trên máy này"
        : "Đang bật, chờ kết nối máy chủ"
      : "Đang tắt";

  const onToggle = (value: boolean) => {
    if (value) enable(user._id);
    else disable(user._id);
  };

  return (
    <View style={[styles.card, { backgroundColor: isDark ? "#111827" : "#FFFFFF" }]}>
      <View style={styles.row}>
        <View style={styles.icon}>
          <Ionicons name="notifications-outline" size={20} color="#2563EB" />
        </View>
        <View style={{ flex: 1 }}>
          <Text style={[styles.label, { color: isDark ? "#E5E7EB" : "#374151" }]}>
            Thông báo trên điện thoại
          </Text>
          <Text style={[styles.status, blocked && styles.statusBlocked]}>{status}</Text>
        </View>
        {busy ? (
          <ActivityIndicator color="#2563EB" />
        ) : blocked ? null : (
          <Switch
            value={on}
            onValueChange={onToggle}
            accessibilityLabel="Thông báo trên điện thoại"
          />
        )}
      </View>
      {blocked && (
        <TouchableOpacity
          onPress={() => Linking.openSettings()}
          style={styles.settings}
          accessibilityRole="button"
        >
          <Text style={styles.settingsText}>Mở Cài đặt để bật lại</Text>
        </TouchableOpacity>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  card: { borderRadius: 16, padding: 14, gap: 10 },
  row: { flexDirection: "row", alignItems: "center", gap: 12, minHeight: 44 },
  icon: {
    width: 36,
    height: 36,
    borderRadius: 10,
    backgroundColor: "#EFF6FF",
    alignItems: "center",
    justifyContent: "center",
  },
  label: { fontSize: 15, fontWeight: "600" },
  status: { fontSize: 12, color: "#6B7280", marginTop: 2 },
  statusBlocked: { color: "#B45309" },
  settings: {
    minHeight: 44,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: "#BFDBFE",
    backgroundColor: "#EFF6FF",
    alignItems: "center",
    justifyContent: "center",
  },
  settingsText: { fontSize: 14, fontWeight: "600", color: "#1D4ED8" },
});
