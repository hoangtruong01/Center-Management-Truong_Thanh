import { ActivityIndicator, Alert, StyleSheet, Text, TouchableOpacity, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { useAuthStore } from "@/lib/stores/auth-store";
import { usePushStore } from "@/lib/push/use-push";
import { colors } from "@/lib/theme/colors";

const BENEFIT: Record<string, string> = {
  parent: "Nhận ngay khi con được điểm danh, có lịch học bù, học phí mới hoặc bài tập được chấm.",
  student: "Nhận ngay khi có lịch học bù, bài tập mới hoặc bài tập được chấm.",
  teacher: "Nhận ngay khi có lịch dạy mới, buổi học được duyệt hoặc tin nhắn mới.",
  admin: "Nhận ngay các yêu cầu và thông báo mới của trung tâm.",
};

/**
 * Home card inviting to turn on push (approved draft). The system dialog is
 * shown only after "Bật thông báo". "Để sau" hides it for 7 days, once.
 */
export default function PushPromptCard() {
  const user = useAuthStore((s) => s.user);
  const { userId, permission, preference, promptSnoozed, busy, enable, snooze } =
    usePushStore();

  if (
    !user ||
    userId !== user._id ||
    permission !== "undetermined" ||
    preference === "off" ||
    promptSnoozed
  ) {
    return null;
  }

  const onEnable = async () => {
    const result = await enable(user._id);
    if (result === "granted") {
      Alert.alert("Đã bật thông báo", "Bạn sẽ nhận thông báo trên điện thoại này.");
    }
  };

  return (
    <View style={styles.card}>
      <View style={styles.row}>
        <View style={styles.icon}>
          <Ionicons name="notifications-outline" size={22} color={colors.brand} />
        </View>
        <View style={{ flex: 1, gap: 4 }}>
          <Text style={styles.title}>Bật thông báo trên điện thoại</Text>
          <Text style={styles.text}>{BENEFIT[user.role] || BENEFIT.student}</Text>
        </View>
      </View>
      <View style={styles.actions}>
        <TouchableOpacity
          onPress={() => snooze(user._id)}
          disabled={busy}
          style={styles.later}
          accessibilityRole="button"
        >
          <Text style={styles.laterText}>Để sau</Text>
        </TouchableOpacity>
        <TouchableOpacity
          onPress={onEnable}
          disabled={busy}
          style={styles.enable}
          accessibilityRole="button"
        >
          {busy ? (
            <ActivityIndicator color={colors.white} />
          ) : (
            <Text style={styles.enableText}>Bật thông báo</Text>
          )}
        </TouchableOpacity>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    marginHorizontal: 16,
    marginTop: 12,
    padding: 14,
    borderRadius: 16,
    backgroundColor: colors.white,
    borderWidth: 1,
    borderColor: colors.brandSoft,
    gap: 12,
  },
  row: { flexDirection: "row", gap: 12 },
  icon: {
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: colors.brandSoft,
    alignItems: "center",
    justifyContent: "center",
  },
  title: { fontSize: 15, fontWeight: "700", color: colors.ink },
  text: { fontSize: 13, color: colors.muted, lineHeight: 19 },
  actions: { flexDirection: "row", gap: 8, justifyContent: "flex-end" },
  later: {
    minHeight: 44,
    paddingHorizontal: 16,
    borderRadius: 10,
    alignItems: "center",
    justifyContent: "center",
  },
  laterText: { fontSize: 14, fontWeight: "600", color: colors.muted },
  enable: {
    minHeight: 44,
    minWidth: 132,
    paddingHorizontal: 16,
    borderRadius: 10,
    backgroundColor: colors.brand,
    alignItems: "center",
    justifyContent: "center",
  },
  enableText: { fontSize: 14, fontWeight: "700", color: colors.white },
});
