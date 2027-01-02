import { useState, type ReactNode } from "react";
import { BackHandler, Image, Linking, Modal, Platform, ScrollView, StyleSheet, Text, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { FullWindowOverlay } from "react-native-screens";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { Button } from "@/components/ui/Button";
import { PressScale } from "@/components/ui/PressScale";
import type { Gate } from "@/lib/app-config/app-config";
import { callPhone } from "@/lib/call-phone";
import { formatDateVN, formatTimeVN, toDate } from "@/lib/format/date";
import { CENTER_LINES } from "@/lib/guide/center";
import { colors } from "@/lib/theme/colors";

interface Props {
  gate: Exclude<Gate, { kind: "open" }>;
  checking: boolean;
  note: string | null;
  onRetry: () => void;
  /** Left out when an account is signed in on this phone: signing in would replace it. */
  onSignIn?: () => void;
}

/** Its own window, so a sheet left open under it (fees, attendance) is covered too. */
const Window = ({ children }: { children: ReactNode }) =>
  Platform.OS === "ios" ? (
    <FullWindowOverlay>{children}</FullWindowOverlay>
  ) : (
    // Back leaves the app: the screen underneath must not react to it
    <Modal visible animationType="fade" statusBarTranslucent onRequestClose={() => BackHandler.exitApp()}>
      {children}
    </Modal>
  );

/** "Cần cập nhật", or the maintenance screen of everyone but admins. */
export function GateCover({ gate, checking, note, onRetry, onSignIn }: Props) {
  const insets = useSafeAreaInsets();
  const [storeFailed, setStoreFailed] = useState(false);
  const update = gate.kind === "update";
  const storeUrl = update ? gate.storeUrl : null;
  const end = !update && toDate(gate.expectedEndAt) ? gate.expectedEndAt : null;
  const error = storeFailed ? "Không mở được cửa hàng ứng dụng. Vui lòng mở cửa hàng và tìm tên ứng dụng." : note;

  return (
    <Window>
      <ScrollView
        style={styles.screen}
        contentContainerStyle={[styles.content, { paddingTop: insets.top + 24, paddingBottom: insets.bottom + 24 }]}
        accessibilityViewIsModal
        bounces={false}
      >
        {update ? (
          <Ionicons name="cloud-download-outline" size={64} color={colors.brandDark} />
        ) : (
          <Image source={require("../../assets/images/icon.png")} style={styles.logo} accessibilityLabel="Giáo dục Trường Thành" accessibilityIgnoresInvertColors />
        )}
        <Text style={styles.title} accessibilityRole="header">
          {update ? "Cần cập nhật" : "Hệ thống đang bảo trì"}
        </Text>
        <Text style={styles.text}>
          {!update
            ? gate.message
            : storeUrl
              ? "Phiên bản bạn đang dùng đã cũ. Vui lòng cập nhật để tiếp tục sử dụng."
              : "Phiên bản bạn đang dùng đã cũ. Vui lòng cập nhật từ cửa hàng ứng dụng hoặc liên hệ trung tâm để được hỗ trợ."}
        </Text>
        {end && (
          <View style={styles.end} accessible>
            <Text style={styles.endLabel}>Dự kiến xong lúc</Text>
            <Text style={styles.endTime}>
              {formatTimeVN(end)}, {formatDateVN(end).slice(0, 5)}
            </Text>
          </View>
        )}
        {!!error && (
          <Text style={[styles.note, storeFailed && styles.error]} accessibilityLiveRegion="polite">
            {error}
          </Text>
        )}
        {storeUrl ? (
          <Button title="Cập nhật ngay" onPress={() => Linking.openURL(storeUrl).catch(() => setStoreFailed(true))} fullWidth />
        ) : (
          <Button title="Thử lại" onPress={onRetry} loading={checking} fullWidth />
        )}
        {CENTER_LINES.length > 0 && (
          <View style={styles.lines}>
            {CENTER_LINES.map(({ label }) => (
              <PressScale key={label} onPress={() => callPhone(label)} style={styles.line} accessibilityLabel={`Gọi ${label}`}>
                <Ionicons name="call-outline" size={18} color={colors.brandDark} />
                <Text style={styles.lineText}>{label}</Text>
              </PressScale>
            ))}
          </View>
        )}
        {!update && onSignIn && (
          <PressScale onPress={onSignIn} style={styles.signIn}>
            <Text style={styles.signInText}>Đăng nhập quản trị</Text>
          </PressScale>
        )}
      </ScrollView>
    </Window>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.white },
  content: { flexGrow: 1, alignItems: "center", justifyContent: "center", paddingHorizontal: 24, gap: 16 },
  logo: { width: 96, height: 96, borderRadius: 20 },
  title: { fontSize: 22, fontWeight: "800", color: colors.ink, textAlign: "center" },
  text: { fontSize: 15, lineHeight: 22, color: colors.muted, textAlign: "center" },
  end: { alignSelf: "stretch", alignItems: "center", gap: 2, borderRadius: 14, backgroundColor: colors.page, padding: 14 },
  endLabel: { fontSize: 13, lineHeight: 18, color: colors.muted },
  endTime: { fontSize: 20, fontWeight: "800", color: colors.ink },
  note: { fontSize: 14, lineHeight: 20, color: colors.muted, textAlign: "center" },
  error: { color: colors.red },
  lines: { flexDirection: "row", flexWrap: "wrap", justifyContent: "center", gap: 10 },
  line: {
    minHeight: 44,
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    paddingHorizontal: 14,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: colors.line,
  },
  lineText: { fontSize: 15, fontWeight: "700", color: colors.ink },
  signIn: { minHeight: 44, justifyContent: "center", paddingHorizontal: 12 },
  signInText: { fontSize: 14, fontWeight: "600", color: colors.brandDark },
});
