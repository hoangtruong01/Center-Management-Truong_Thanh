// PLT-05.MOB, PLT-20: covers the app with "Cần cập nhật" or the maintenance
// screen when GET /app/config or a refused request says so. The app opens right
// away; the check runs next to it. Rules live in lib/app-config.
import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { AppState, Keyboard, Platform, StyleSheet, View } from "react-native";
import { router, usePathname } from "expo-router";
import Constants from "expo-constants";
import axios from "axios";
import { API_BASE_URL } from "@/lib/config";
import { isCovered, loadGate } from "@/lib/app-config/app-config";
import { openAdminSignIn, reportMaintenance, setGate, useGate } from "@/lib/app-config/gate-store";
import socketService from "@/lib/socket";
import { useAuthStore } from "@/lib/stores/auth-store";
import { GateCover } from "./GateCover";
import { MaintenanceStrip } from "./MaintenanceStrip";

const TIMEOUT_MS = 8000;
const CHECK_MS = 60_000;

// Plain axios: no session token, not cancelled on logout.
const fetchConfig = () =>
  axios.get(`${API_BASE_URL}/app/config`, { timeout: TIMEOUT_MS }).then((r) => r.data);

export function AppConfigGate({ children }: { children: ReactNode }) {
  const { gate, adminSignIn } = useGate();
  const path = usePathname();
  const signedIn = useAuthStore((s) => s.isAuthenticated);
  const admin = useAuthStore((s) => s.isAuthenticated && s.user?.role === "admin");
  const [checking, setChecking] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  const busy = useRef(false);

  const check = useCallback(async (byUser: boolean) => {
    if (busy.current) return;
    busy.current = true;
    if (byUser) {
      setChecking(true);
      setNote(null);
    }
    const { turn } = useGate.getState();
    const next = await loadGate(fetchConfig, Platform.OS, Constants.expoConfig?.version);
    // Something newer was said meanwhile (a refused request, the admin's button)
    if (next && turn === useGate.getState().turn) setGate(next);
    if (byUser) {
      if (!next) setNote("Chưa kết nối được máy chủ. Vui lòng thử lại sau ít phút.");
      else if (next.kind === "maintenance") setNote("Hệ thống vẫn đang bảo trì. Khi xong, màn này tự đóng.");
      setChecking(false);
    }
    busy.current = false;
  }, []);

  useEffect(() => {
    void check(false);
    // Only while the app is on screen; at once when it comes back
    const timer = setInterval(() => AppState.currentState === "active" && check(false), CHECK_MS);
    const state = AppState.addEventListener("change", (s) => s === "active" && check(false));
    const stop = socketService.subscribe("maintenance", (info) => (info?.enabled ? reportMaintenance(info) : check(false)));
    return () => {
      clearInterval(timer);
      state.remove();
      stop();
    };
  }, [check]);

  const maintenance = gate.kind === "maintenance";
  const covered = isCovered(gate, { admin, signingIn: adminSignIn });

  useEffect(() => {
    if (covered) Keyboard.dismiss();
    else setNote(null);
  }, [covered]);

  const wasMaintenance = useRef(false);
  useEffect(() => {
    if (wasMaintenance.current && !maintenance) socketService.resume();
    wasMaintenance.current = maintenance;
  }, [maintenance]);

  const signIn = () => {
    // Already there: what was typed stays
    if (path !== "/login") router.replace("/(auth)/login");
    openAdminSignIn();
  };

  return (
    <View style={styles.fill}>
      <View
        style={styles.fill}
        accessibilityElementsHidden={covered}
        importantForAccessibility={covered ? "no-hide-descendants" : "auto"}
      >
        <MaintenanceStrip mode={!maintenance || covered ? null : admin ? "admin" : "signIn"}>{children}</MaintenanceStrip>
      </View>
      {covered && gate.kind !== "open" && (
        <GateCover gate={gate} checking={checking} note={note} onRetry={() => check(true)} onSignIn={signedIn ? undefined : signIn} />
      )}
    </View>
  );
}

const styles = StyleSheet.create({ fill: { flex: 1 } });
