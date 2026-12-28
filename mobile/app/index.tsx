import { Redirect } from "expo-router";
import { useAuthStore } from "@/lib/stores";
import { ActivityIndicator, View } from "react-native";
import { colors } from "@/lib/theme/colors";

export default function Index() {
  const { isAuthenticated, isLoading, user, mustChangePassword } =
    useAuthStore();

  if (isLoading) {
    return (
      <View style={{ flex: 1, justifyContent: "center", alignItems: "center" }}>
        <ActivityIndicator size="large" color={colors.brandDark} />
      </View>
    );
  }

  if (isAuthenticated) {
    if (mustChangePassword) return <Redirect href="/change-password" />;
    if (user?.role === "admin") {
      return <Redirect href="/(tabs)/admin" />;
    }
    return <Redirect href="/(tabs)" />;
  }

  return <Redirect href="/(auth)/login" />;
}
