import { Alert } from "react-native";
import Constants from "expo-constants";
import { hotlines } from "@/lib/auth/forgot-password";
import { callPhone } from "@/lib/call-phone";

/** Phone numbers of the center; none when the build was made without them. */
export const CENTER_LINES = hotlines(process.env.EXPO_PUBLIC_CENTER_HOTLINE);

/** "Liên hệ hỗ trợ": calls the only number, or asks which one. */
export function callCenter() {
  if (CENTER_LINES.length === 1) return callPhone(CENTER_LINES[0].label);
  if (!CENTER_LINES.length) return Alert.alert("Liên hệ trung tâm", "Ứng dụng chưa có số điện thoại hỗ trợ. Bạn hãy liên hệ trực tiếp trung tâm.");
  Alert.alert("Gọi trung tâm", "Chọn số để gọi trong giờ làm việc.", [
    ...CENTER_LINES.map(({ label }) => ({ text: label, onPress: () => callPhone(label) })),
    { text: "Đóng", style: "cancel" as const },
  ]);
}

/** "Về ứng dụng": name and version, both from app.json. */
export function showAbout() {
  const { name, version } = Constants.expoConfig ?? {};
  Alert.alert(name ?? "Ứng dụng", version ? `Phiên bản ${version}` : "Chưa biết phiên bản.");
}
