import { useEffect, useState, type ReactNode } from "react";
import { ActivityIndicator, StyleSheet, Text, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { SafeAreaInsetsContext, useSafeAreaInsets } from "react-native-safe-area-context";
import { PressScale } from "@/components/ui/PressScale";
import { loadMaintenance, sinceText, useMaintenance } from "@/lib/app-config/admin-maintenance";
import { askStopMaintenance } from "@/lib/app-config/ask-maintenance";
import { closeAdminSignIn } from "@/lib/app-config/gate-store";
import { colors } from "@/lib/theme/colors";

interface Props {
  /** admin: over every screen of an admin. signIn: over the login screen opened from the maintenance screen. */
  mode: "admin" | "signIn" | null;
  children: ReactNode;
}

/** The app, and during maintenance a strip above it that takes the status bar's place. */
export function MaintenanceStrip({ mode, children }: Props) {
  const insets = useSafeAreaInsets();
  const since = useMaintenance((s) => (s.state?.enabled ? sinceText(s.state.startedAt) : ""));
  const [busy, setBusy] = useState(false);
  const admin = mode === "admin";

  useEffect(() => {
    // Since when; without it the strip only leaves the hour out
    if (admin) loadMaintenance().catch(() => {});
  }, [admin]);

  return (
    <View style={styles.fill}>
      {mode && (
        <View style={[styles.strip, { paddingTop: insets.top + 4 }]} accessibilityLiveRegion="polite">
          <Ionicons name="construct-outline" size={18} color={colors.amber} />
          <Text style={styles.text}>
            {admin ? `Đang bảo trì${since ? ` từ ${since}` : ""}. Chỉ admin dùng được hệ thống.` : "Đang bảo trì. Chỉ quản trị viên đăng nhập được."}
          </Text>
          <PressScale onPress={() => (admin ? askStopMaintenance(setBusy) : closeAdminSignIn())} disabled={busy} style={styles.button}>
            {busy ? <ActivityIndicator size="small" color={colors.amber} /> : <Text style={styles.buttonText}>{admin ? "Tắt bảo trì" : "Quay lại"}</Text>}
          </PressScale>
        </View>
      )}
      <SafeAreaInsetsContext.Provider value={mode ? { ...insets, top: 0 } : insets}>
        <View style={[styles.fill, mode && styles.below]}>{children}</View>
      </SafeAreaInsetsContext.Provider>
    </View>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  // The drawings behind the login screen reach above it
  below: { overflow: "hidden" },
  strip: { flexDirection: "row", alignItems: "center", gap: 8, paddingHorizontal: 12, paddingBottom: 4, backgroundColor: colors.amberSoft },
  text: { flex: 1, fontSize: 13, lineHeight: 18, fontWeight: "600", color: colors.amber },
  button: { minHeight: 44, minWidth: 64, justifyContent: "center", alignItems: "center", paddingHorizontal: 6 },
  buttonText: { fontSize: 14, fontWeight: "800", color: colors.amber, textDecorationLine: "underline" },
});
