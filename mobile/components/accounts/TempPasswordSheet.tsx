import {
  Alert,
  Modal,
  Platform,
  ScrollView,
  Share,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { Ionicons } from "@expo/vector-icons";
import { MSG_CLOSE_CONFIRM, MSG_NO_TEMP, MSG_ONCE } from "@/lib/accounts/temp-password";
import { colors } from "@/lib/theme/colors";

export interface TempPasswordInfo {
  title: string;
  name: string;
  email: string;
  /** null: the server sent none (older server). */
  password: string | null;
}

/**
 * Full-screen box that shows a temporary password once (approved draft).
 * The text is exactly what the server sent: no dashes or spaces are added,
 * only letter spacing. It cannot be dismissed by a tap outside; the Android
 * back button asks first. The parent drops the password when it closes.
 */
export default function TempPasswordSheet({
  info,
  onClose,
}: {
  info: TempPasswordInfo | null;
  onClose: () => void;
}) {
  const password = info?.password ?? null;

  const askClose = () => {
    if (!password) {
      onClose();
      return;
    }
    Alert.alert("Đóng hộp này?", MSG_CLOSE_CONFIRM, [
      { text: "Ở lại", style: "cancel" },
      { text: "Đóng", style: "destructive", onPress: onClose },
    ]);
  };

  const share = () => {
    if (!password) return;
    Share.share({ message: password }).catch(() => undefined);
  };

  return (
    <Modal
      visible={!!info}
      animationType="fade"
      presentationStyle="fullScreen"
      onRequestClose={askClose}
    >
      <SafeAreaView style={styles.container}>
        {info && (
          <ScrollView contentContainerStyle={styles.content}>
            <View style={styles.iconWrap}>
              <Ionicons name="checkmark-circle" size={56} color={colors.green} />
            </View>
            <Text style={styles.title} accessibilityRole="header">
              {info.title}
            </Text>
            <Text style={styles.who} numberOfLines={2}>
              {[info.name, info.email].filter(Boolean).join(" · ")}
            </Text>

            {password ? (
              <>
                <View style={styles.passwordBox}>
                  <Text
                    style={styles.password}
                    selectable
                    accessibilityLabel={`Mật khẩu tạm: ${password.split("").join(" ")}`}
                  >
                    {password}
                  </Text>
                </View>
                <View style={styles.warning}>
                  <Ionicons name="warning" size={18} color={colors.amber} />
                  <Text style={styles.warningText}>{MSG_ONCE}</Text>
                </View>
                <TouchableOpacity
                  style={styles.secondaryButton}
                  onPress={share}
                  accessibilityRole="button"
                >
                  <Ionicons name="share-outline" size={20} color={colors.brandDark} />
                  <Text style={styles.secondaryText}>Chia sẻ / sao chép</Text>
                </TouchableOpacity>
                <TouchableOpacity
                  style={styles.primaryButton}
                  onPress={onClose}
                  accessibilityRole="button"
                >
                  <Text style={styles.primaryText}>Đã giao, đóng</Text>
                </TouchableOpacity>
              </>
            ) : (
              <>
                <View style={styles.warning}>
                  <Ionicons name="information-circle" size={18} color={colors.amber} />
                  <Text style={styles.warningText}>{MSG_NO_TEMP}</Text>
                </View>
                <TouchableOpacity
                  style={styles.primaryButton}
                  onPress={onClose}
                  accessibilityRole="button"
                >
                  <Text style={styles.primaryText}>Đóng</Text>
                </TouchableOpacity>
              </>
            )}
          </ScrollView>
        )}
      </SafeAreaView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: colors.white },
  content: { padding: 24, paddingTop: 48, gap: 16 },
  iconWrap: { alignItems: "center" },
  title: { fontSize: 22, fontWeight: "700", color: colors.ink, textAlign: "center" },
  who: { fontSize: 14, color: colors.muted, textAlign: "center" },
  passwordBox: {
    borderWidth: 1,
    borderColor: colors.brand,
    backgroundColor: colors.brandSoft,
    borderRadius: 14,
    paddingVertical: 20,
    paddingHorizontal: 12,
    alignItems: "center",
  },
  password: {
    fontSize: 26,
    fontWeight: "700",
    color: colors.ink,
    letterSpacing: 3,
    fontFamily: Platform.select({ ios: "Menlo", android: "monospace", default: "monospace" }),
    textAlign: "center",
  },
  warning: {
    flexDirection: "row",
    gap: 8,
    backgroundColor: colors.amberSoft,
    borderRadius: 12,
    padding: 12,
  },
  warningText: { flex: 1, fontSize: 14, color: colors.amber, lineHeight: 20 },
  secondaryButton: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
    borderWidth: 1,
    borderColor: colors.brand,
    borderRadius: 12,
    paddingVertical: 14,
  },
  secondaryText: { fontSize: 15, fontWeight: "600", color: colors.brandDark },
  primaryButton: {
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: colors.brand,
    borderRadius: 12,
    paddingVertical: 14,
  },
  primaryText: { fontSize: 15, fontWeight: "700", color: colors.white },
});
