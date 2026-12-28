import { ActivityIndicator, ScrollView, StyleSheet, Text, View } from "react-native";
import { router } from "expo-router";
import { SafeAreaView } from "react-native-safe-area-context";
import { Button, DuoIcon } from "@/components/ui";
import { useAuthStore } from "@/lib/stores/auth-store";
import { colors } from "@/lib/theme/colors";

/** "/" picks the right start: Home of the role, the forced password change or the sign-in screen. */
function toStart() {
  if (router.canDismiss()) router.dismissAll();
  router.replace("/");
}

/** A link this version of the app has no screen for, e.g. a notification made for a newer one. */
export default function NotFound() {
  const isLoading = useAuthStore((s) => s.isLoading);
  const isAuthenticated = useAuthStore((s) => s.isAuthenticated);

  // The saved sign-in is still being read: same picture as the normal start.
  if (isLoading) {
    return (
      <View style={styles.wait}>
        <ActivityIndicator size="large" color={colors.brandDark} />
      </View>
    );
  }

  return (
    <SafeAreaView style={styles.screen}>
      <ScrollView contentContainerStyle={styles.content}>
        <View style={styles.badge} aria-hidden importantForAccessibility="no-hide-descendants">
          <DuoIcon name="search" size={40} color={colors.brandDark} />
        </View>
        <Text style={styles.title} accessibilityRole="header">
          Không mở được mục này
        </Text>
        <Text style={styles.text}>Có thể ứng dụng cần cập nhật lên bản mới.</Text>
        <View style={styles.actions}>
          <Button title={isAuthenticated ? "Về trang chủ" : "Đăng nhập"} onPress={toStart} fullWidth />
          {isAuthenticated && router.canGoBack() ? (
            <Button title="Quay lại" variant="outline" onPress={() => router.back()} fullWidth />
          ) : null}
        </View>
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  wait: { flex: 1, justifyContent: "center", alignItems: "center" },
  screen: { flex: 1, backgroundColor: colors.white },
  content: { flexGrow: 1, justifyContent: "center", alignItems: "center", paddingHorizontal: 32, paddingVertical: 48 },
  badge: {
    width: 88,
    height: 88,
    borderRadius: 44,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: colors.brandSoft,
  },
  title: { marginTop: 20, fontSize: 20, fontWeight: "700", color: colors.ink, textAlign: "center" },
  text: { marginTop: 8, fontSize: 15, lineHeight: 22, color: colors.muted, textAlign: "center" },
  actions: { alignSelf: "stretch", marginTop: 28, gap: 12 },
});
