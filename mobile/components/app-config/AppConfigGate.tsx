// PLT-05.MOB: covers the app with "Cần cập nhật" or the maintenance screen when
// GET /app/config says so. The app opens right away; the check runs next to it.
// Rules live in lib/app-config/app-config.ts.
import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import {
  AppState,
  BackHandler,
  Keyboard,
  Linking,
  Platform,
  StyleSheet,
  Text,
  View,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { Ionicons } from "@expo/vector-icons";
import Constants from "expo-constants";
import axios from "axios";
import { API_BASE_URL } from "@/lib/config";
import { Button } from "@/components/ui";
import { loadGate, OPEN, type Gate } from "@/lib/app-config/app-config";
import { colors } from "@/lib/theme/colors";

const TIMEOUT_MS = 8000;

// Plain axios: no session token, not cancelled on logout.
const fetchConfig = () =>
  axios.get(`${API_BASE_URL}/app/config`, { timeout: TIMEOUT_MS }).then((r) => r.data);

export function AppConfigGate({ children }: { children: ReactNode }) {
  const [gate, setGate] = useState<Gate>(OPEN);
  const [checking, setChecking] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const busy = useRef(false);

  const check = useCallback(async (byUser: boolean) => {
    if (busy.current) return;
    busy.current = true;
    setChecking(true);
    setError(null);
    const next = await loadGate(fetchConfig, Platform.OS, Constants.expoConfig?.version);
    if (next) setGate(next);
    else if (byUser) setError("Chưa kết nối được máy chủ. Vui lòng thử lại sau ít phút.");
    busy.current = false;
    setChecking(false);
  }, []);

  useEffect(() => {
    check(false);
  }, [check]);

  const blocked = gate.kind !== "open";

  useEffect(() => {
    if (!blocked) return;
    Keyboard.dismiss();
    // The screen underneath must not react to the Android back button.
    const back = BackHandler.addEventListener("hardwareBackPress", () => {
      BackHandler.exitApp();
      return true;
    });
    // Coming back to the app: maintenance may be over.
    const state = AppState.addEventListener("change", (s) => {
      if (s === "active") check(false);
    });
    return () => {
      back.remove();
      state.remove();
    };
  }, [blocked, check]);

  const openStore = (url: string) => {
    setError(null);
    Linking.openURL(url).catch(() =>
      setError("Không mở được cửa hàng ứng dụng. Vui lòng mở cửa hàng và tìm tên ứng dụng."),
    );
  };

  return (
    <View style={styles.fill}>
      <View
        style={styles.fill}
        accessibilityElementsHidden={blocked}
        importantForAccessibility={blocked ? "no-hide-descendants" : "auto"}
      >
        {children}
      </View>

      {gate.kind !== "open" && (
        <SafeAreaView style={styles.cover} accessibilityViewIsModal>
          <Ionicons
            name={gate.kind === "update" ? "cloud-download-outline" : "construct-outline"}
            size={64}
            color={colors.brandDark}
          />
          <Text style={styles.title} accessibilityRole="header">
            {gate.kind === "update" ? "Cần cập nhật" : "Đang bảo trì"}
          </Text>
          <Text style={styles.text}>
            {gate.kind === "maintenance"
              ? gate.message
              : gate.storeUrl
                ? "Phiên bản bạn đang dùng đã cũ. Vui lòng cập nhật để tiếp tục sử dụng."
                : "Phiên bản bạn đang dùng đã cũ. Vui lòng cập nhật từ cửa hàng ứng dụng hoặc liên hệ trung tâm để được hỗ trợ."}
          </Text>
          {error && (
            <Text style={styles.error} accessibilityLiveRegion="polite">
              {error}
            </Text>
          )}
          {gate.kind === "update" && gate.storeUrl ? (
            <Button title="Cập nhật ngay" onPress={() => openStore(gate.storeUrl!)} fullWidth />
          ) : (
            <Button
              title="Thử lại"
              onPress={() => check(true)}
              loading={checking}
              disabled={checking}
              fullWidth
            />
          )}
        </SafeAreaView>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  cover: {
    ...StyleSheet.absoluteFillObject,
    zIndex: 1000,
    elevation: 1000,
    backgroundColor: colors.white,
    alignItems: "center",
    justifyContent: "center",
    padding: 24,
    gap: 16,
  },
  title: { fontSize: 22, fontWeight: "700", color: colors.ink },
  text: { fontSize: 15, lineHeight: 22, color: colors.muted, textAlign: "center" },
  error: { fontSize: 14, color: colors.red, textAlign: "center" },
});
