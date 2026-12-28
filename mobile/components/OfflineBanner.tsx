import { useEffect, type ReactNode } from "react";
import {
  View,
  Text,
  TouchableOpacity,
  StyleSheet,
  AppState,
  ActivityIndicator,
} from "react-native";
import { Ionicons } from "@expo/vector-icons";
import {
  SafeAreaInsetsContext,
  useSafeAreaInsets,
} from "react-native-safe-area-context";
import { probeServer, useNetworkStatus } from "@/lib/network-status";
import { colors } from "@/lib/theme/colors";

const RECHECK_MS = 15_000;

/**
 * Banner + app. While the banner is shown it already covers the status-bar
 * area, so the screens below get a top inset of 0 (otherwise headers using
 * the insets would leave an empty band under the banner).
 */
export function OfflineLayout({ children }: { children: ReactNode }) {
  const offline = useNetworkStatus((s) => s.offline);
  const insets = useSafeAreaInsets();
  return (
    <View style={{ flex: 1 }}>
      <OfflineBanner />
      <SafeAreaInsetsContext.Provider
        value={offline ? { ...insets, top: 0 } : insets}
      >
        <View style={{ flex: 1 }}>{children}</View>
      </SafeAreaInsetsContext.Provider>
    </View>
  );
}

/**
 * Thin banner at the top of every screen while the server can't be reached.
 * Not shown over modals (they open in their own window).
 * Re-checks on its own every 15 s and when the app returns to the foreground.
 */
export function OfflineBanner() {
  const offline = useNetworkStatus((s) => s.offline);
  const checking = useNetworkStatus((s) => s.checking);
  const insets = useSafeAreaInsets();

  useEffect(() => {
    if (!offline) return;
    const timer = setInterval(() => probeServer(), RECHECK_MS);
    const sub = AppState.addEventListener("change", (s) => {
      if (s === "active") probeServer();
    });
    return () => {
      clearInterval(timer);
      sub.remove();
    };
  }, [offline]);

  if (!offline) return null;

  return (
    <View
      style={[styles.banner, { paddingTop: insets.top + 6 }]}
      accessibilityRole="alert"
      accessibilityLiveRegion="polite"
    >
      <Ionicons name="cloud-offline-outline" size={18} color={colors.white} />
      <Text style={styles.text} numberOfLines={2}>
        Không kết nối được máy chủ. Dữ liệu có thể chưa cập nhật.
      </Text>
      <TouchableOpacity
        onPress={() => probeServer()}
        disabled={checking}
        style={styles.btn}
        accessibilityRole="button"
        accessibilityLabel="Kiểm tra lại kết nối"
        hitSlop={8}
      >
        {checking ? (
          <ActivityIndicator size="small" color={colors.white} />
        ) : (
          <Text style={styles.btnText}>Thử lại</Text>
        )}
      </TouchableOpacity>
    </View>
  );
}

const styles = StyleSheet.create({
  banner: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    paddingHorizontal: 12,
    paddingBottom: 8,
    backgroundColor: colors.amber,
  },
  text: { flex: 1, color: colors.white, fontSize: 13, lineHeight: 18 },
  btn: {
    minWidth: 64,
    minHeight: 32,
    paddingHorizontal: 10,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: "rgba(255,255,255,0.7)",
    alignItems: "center",
    justifyContent: "center",
  },
  btnText: { color: colors.white, fontSize: 13, fontWeight: "600" },
});
