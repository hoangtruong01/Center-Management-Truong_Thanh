import { useEffect } from "react";
import { Stack } from "expo-router";
import { StatusBar } from "expo-status-bar";
import { SafeAreaProvider } from "react-native-safe-area-context";
import { useAuthStore } from "@/lib/stores";

import { GestureHandlerRootView } from "react-native-gesture-handler";
import { OfflineLayout } from "@/components/OfflineBanner";
import { AppConfigGate } from "@/components/app-config/AppConfigGate";
import { DoneLayer } from "@/components/ui/DoneLayer";
import { colors } from "@/lib/theme/colors";

// Friendly screen with "Thử lại" when any route crashes while rendering.
export { AppErrorBoundary as ErrorBoundary } from "@/components/AppErrorBoundary";

export default function RootLayout() {
  const { loadAuthFromStorage } = useAuthStore();

  useEffect(() => {
    loadAuthFromStorage();
  }, []);

  return (
    <GestureHandlerRootView style={{ flex: 1 }}>
      <SafeAreaProvider>
        <AppConfigGate>
        {/* Offline banner in the layout flow (not floating): pushes screens
            down instead of covering their header / back button. */}
        <DoneLayer>
        <OfflineLayout>
        <Stack screenOptions={{ headerShown: false }}>
          <Stack.Screen name="index" options={{ headerShown: false }} />
          <Stack.Screen name="(auth)" options={{ headerShown: false }} />
          <Stack.Screen name="(tabs)" options={{ headerShown: false }} />
          <Stack.Screen
            name="change-password"
            options={{ headerShown: false, gestureEnabled: false }}
          />
          <Stack.Screen name="grades/index" options={{ headerShown: false }} />
          <Stack.Screen name="assignments/index" options={{ headerShown: false }} />
          <Stack.Screen name="assignments/form" options={{ headerShown: false }} />
          <Stack.Screen name="assignments/[id]" options={{ headerShown: false }} />
          <Stack.Screen
            name="assignments/submissions/[id]"
            options={{ headerShown: false }}
          />
          <Stack.Screen
            name="assignments/grade/[submissionId]"
            options={{ headerShown: false }}
          />
          <Stack.Screen name="leaderboard" options={{ headerShown: false }} />
          <Stack.Screen name="attendance/index" options={{ headerShown: false }} />
          <Stack.Screen name="attendance/alerts" options={{ headerShown: false }} />
          <Stack.Screen name="makeup/index" options={{ headerShown: false }} />
          <Stack.Screen name="makeup/form" options={{ headerShown: false }} />
          <Stack.Screen name="makeup/[id]" options={{ headerShown: false }} />
          <Stack.Screen name="guide/index" options={{ headerShown: false }} />
          <Stack.Screen name="guide/[id]" options={{ headerShown: false }} />
          <Stack.Screen name="learning/[id]" options={{ headerShown: false }} />
          <Stack.Screen name="receipt/[id]" options={{ headerShown: false }} />
          <Stack.Screen name="leave/index" options={{ headerShown: false }} />
          <Stack.Screen name="leave/form" options={{ headerShown: false }} />
          <Stack.Screen name="leave/[id]" options={{ headerShown: false }} />
          <Stack.Screen
            name="requests/[id]"
            options={{
              headerShown: true,
              title: "Chi tiết yêu cầu",
              headerStyle: { backgroundColor: colors.brand },
              headerTintColor: colors.white,
              headerBackTitle: "Quay lại",
            }}
          />
          <Stack.Screen
            name="incidents-report"
            options={{ headerShown: false }}
          />
        </Stack>
        </OfflineLayout>
        </DoneLayer>
        </AppConfigGate>
        <StatusBar style="auto" />
      </SafeAreaProvider>
    </GestureHandlerRootView>
  );
}
