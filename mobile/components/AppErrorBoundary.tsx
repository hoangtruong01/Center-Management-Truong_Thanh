import { useEffect, useState } from "react";
import {
  View,
  Text,
  TouchableOpacity,
  StyleSheet,
  ScrollView,
  ActivityIndicator,
} from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { router, type ErrorBoundaryProps } from "expo-router";
import { colors } from "@/lib/theme/colors";

/**
 * Shown instead of a white screen / red box when a screen crashes while
 * rendering. Exported as `ErrorBoundary` from app/_layout.tsx, so it covers
 * every route. Plain View (no safe-area context): it must render even when the
 * layout that provides it is the part that failed.
 */
export function AppErrorBoundary({ error, retry }: ErrorBoundaryProps) {
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    console.error("[ErrorBoundary]", error);
  }, [error]);

  const onRetry = async () => {
    setBusy(true);
    try {
      await retry();
    } finally {
      setBusy(false);
    }
  };

  const onHome = async () => {
    setBusy(true);
    try {
      router.replace("/");
      await retry();
    } catch {
      setBusy(false);
    }
  };

  return (
    <View style={styles.container}>
      <ScrollView
        contentContainerStyle={styles.content}
        accessibilityLiveRegion="polite"
      >
        <View style={styles.iconWrap}>
          <Ionicons name="alert-circle" size={44} color={colors.amber} />
        </View>
        <Text style={styles.title} accessibilityRole="header">
          Màn hình gặp sự cố
        </Text>
        <Text style={styles.body}>
          Đã có lỗi khi hiển thị nội dung này. Dữ liệu của bạn không bị ảnh
          hưởng. Vui lòng thử lại, hoặc quay về trang chủ.
        </Text>

        <TouchableOpacity
          style={[styles.primaryBtn, busy && { opacity: 0.7 }]}
          onPress={onRetry}
          disabled={busy}
          accessibilityRole="button"
        >
          {busy ? (
            <ActivityIndicator color={colors.white} />
          ) : (
            <Text style={styles.primaryText}>Thử lại</Text>
          )}
        </TouchableOpacity>
        <TouchableOpacity
          style={styles.secondaryBtn}
          onPress={onHome}
          disabled={busy}
          accessibilityRole="button"
        >
          <Text style={styles.secondaryText}>Về trang chủ</Text>
        </TouchableOpacity>

        {__DEV__ && (
          <Text style={styles.devText} selectable>
            {String(error?.message || error)}
          </Text>
        )}
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: colors.white },
  content: {
    flexGrow: 1,
    justifyContent: "center",
    paddingHorizontal: 32,
    paddingVertical: 64,
  },
  iconWrap: {
    alignSelf: "center",
    width: 80,
    height: 80,
    borderRadius: 40,
    backgroundColor: colors.amberSoft,
    alignItems: "center",
    justifyContent: "center",
  },
  title: {
    marginTop: 16,
    fontSize: 20,
    fontWeight: "700",
    color: colors.ink,
    textAlign: "center",
  },
  body: {
    marginTop: 8,
    fontSize: 15,
    lineHeight: 22,
    color: colors.muted,
    textAlign: "center",
  },
  primaryBtn: {
    marginTop: 28,
    backgroundColor: colors.brand,
    borderRadius: 12,
    paddingVertical: 14,
    alignItems: "center",
  },
  primaryText: { color: colors.white, fontSize: 16, fontWeight: "600" },
  secondaryBtn: { marginTop: 12, paddingVertical: 12, alignItems: "center" },
  secondaryText: { color: colors.brandDark, fontSize: 15, fontWeight: "600" },
  devText: {
    marginTop: 24,
    fontSize: 12,
    color: colors.muted,
    fontFamily: "monospace",
  },
});
