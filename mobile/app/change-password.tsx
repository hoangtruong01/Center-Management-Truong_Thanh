import { useEffect, useState } from "react";
import {
  View,
  Text,
  TextInput,
  TouchableOpacity,
  StyleSheet,
  ActivityIndicator,
  KeyboardAvoidingView,
  Platform,
  ScrollView,
  BackHandler,
  Alert,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { Ionicons } from "@expo/vector-icons";
import { Redirect, router } from "expo-router";
import api, { isNetworkError } from "@/lib/api";
import { useAuthStore } from "@/lib/stores/auth-store";
import { serverMessage } from "@/lib/offline/attendance-queue";
import { saveTokensFromResponse } from "@/lib/auth/session-tokens";
import { colors } from "@/lib/theme/colors";

const MIN_LENGTH = 8; // same rule as the server (ChangePasswordDto, SEC-03 3.5)
const MAX_LENGTH = 128;

/**
 * Forced password change for accounts still on a default password
 * (imported, created by an admin). The server refuses every other request
 * with 403 MUST_CHANGE_PASSWORD until this is done, so there is no way back:
 * the only exits are saving a new password or signing in with another account.
 */
export default function ChangePasswordScreen() {
  const { isAuthenticated, isLoading, mustChangePassword, logout } =
    useAuthStore();
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Android back button: nowhere to go back to.
  useEffect(() => {
    const sub = BackHandler.addEventListener("hardwareBackPress", () => true);
    return () => sub.remove();
  }, []);

  if (isLoading) {
    return (
      <View style={styles.center}>
        <ActivityIndicator size="large" color={colors.brandDark} />
      </View>
    );
  }
  if (!isAuthenticated) return <Redirect href="/(auth)/login" />;
  // Opened without a pending change (old link, already done): go home.
  if (!mustChangePassword && !submitting) return <Redirect href="/" />;

  const validate = (): string | null => {
    if (password.length < MIN_LENGTH) {
      return `Mật khẩu mới phải có ít nhất ${MIN_LENGTH} ký tự.`;
    }
    if (password.length > MAX_LENGTH) {
      return `Mật khẩu mới tối đa ${MAX_LENGTH} ký tự.`;
    }
    if (password !== confirm) return "Hai mật khẩu nhập chưa khớp.";
    return null;
  };

  const handleSubmit = async () => {
    if (submitting) return;
    const problem = validate();
    if (problem) {
      setError(problem);
      return;
    }
    setError(null);
    setSubmitting(true);
    try {
      // Forced change: the server does not ask for the current password.
      const res = await api.post("/auth/change-password", {
        newPassword: password,
      });
      // Server mới trả token mới: lưu lại (server cũ không trả thì giữ phiên cũ).
      await saveTokensFromResponse(res.data, useAuthStore.getState().applyTokens);
      await useAuthStore.getState().completePasswordChange();
      // Start the app again from the root so every screen reloads its data
      // (screens left underneath got 403 while the change was pending).
      if (router.canDismiss()) router.dismissAll();
      router.replace("/");
    } catch (e: any) {
      setSubmitting(false);
      if (isNetworkError(e)) {
        setError("Không kết nối được máy chủ. Vui lòng kiểm tra mạng rồi thử lại.");
      } else if ((e?.response?.status ?? 0) >= 500) {
        setError("Máy chủ đang gặp sự cố. Vui lòng thử lại sau ít phút.");
      } else {
        setError(serverMessage(e, "Chưa đổi được mật khẩu. Vui lòng thử lại."));
      }
    }
  };

  const handleSignOut = () => {
    Alert.alert(
      "Đăng nhập tài khoản khác",
      "Bạn sẽ đăng xuất khỏi tài khoản này. Lần đăng nhập sau vẫn cần đặt mật khẩu mới.",
      [
        { text: "Huỷ", style: "cancel" },
        {
          text: "Đăng xuất",
          style: "destructive",
          onPress: async () => {
            await logout();
            router.replace("/(auth)/login");
          },
        },
      ],
    );
  };

  return (
    <SafeAreaView style={styles.safe}>
      <KeyboardAvoidingView
        style={{ flex: 1 }}
        behavior={Platform.OS === "ios" ? "padding" : undefined}
      >
        <ScrollView
          contentContainerStyle={styles.content}
          keyboardShouldPersistTaps="handled"
        >
          <View style={styles.iconWrap}>
            <Ionicons name="lock-closed" size={36} color={colors.brandDark} />
          </View>
          <Text style={styles.title}>Đặt mật khẩu mới</Text>
          <Text style={styles.subtitle}>
            Tài khoản của bạn đang dùng mật khẩu mặc định. Vui lòng đặt mật khẩu
            mới để tiếp tục.
          </Text>

          <Text style={styles.label}>Mật khẩu mới</Text>
          <View style={styles.inputRow}>
            <TextInput
              style={styles.input}
              value={password}
              onChangeText={(t) => {
                setPassword(t);
                if (error) setError(null);
              }}
              secureTextEntry={!showPassword}
              autoCapitalize="none"
              autoCorrect={false}
              textContentType="newPassword"
              autoComplete="password-new"
              maxLength={MAX_LENGTH}
              editable={!submitting}
              placeholder="Nhập mật khẩu mới"
              placeholderTextColor={colors.muted}
              returnKeyType="next"
            />
            <TouchableOpacity
              onPress={() => setShowPassword((v) => !v)}
              style={styles.eye}
              accessibilityRole="button"
              accessibilityLabel={showPassword ? "Ẩn mật khẩu" : "Hiện mật khẩu"}
            >
              <Ionicons
                name={showPassword ? "eye-off-outline" : "eye-outline"}
                size={22}
                color={colors.muted}
              />
            </TouchableOpacity>
          </View>
          <Text style={styles.hint}>Ít nhất {MIN_LENGTH} ký tự</Text>

          <Text style={[styles.label, { marginTop: 16 }]}>
            Nhập lại mật khẩu mới
          </Text>
          <View style={styles.inputRow}>
            <TextInput
              style={styles.input}
              value={confirm}
              onChangeText={(t) => {
                setConfirm(t);
                if (error) setError(null);
              }}
              secureTextEntry={!showPassword}
              autoCapitalize="none"
              autoCorrect={false}
              textContentType="newPassword"
              autoComplete="password-new"
              maxLength={MAX_LENGTH}
              editable={!submitting}
              placeholder="Nhập lại mật khẩu mới"
              placeholderTextColor={colors.muted}
              returnKeyType="done"
              onSubmitEditing={handleSubmit}
            />
          </View>

          {error && (
            <View style={styles.errorBox} accessibilityLiveRegion="polite">
              <Ionicons name="alert-circle" size={18} color={colors.red} />
              <Text style={styles.errorText}>{error}</Text>
            </View>
          )}

          <TouchableOpacity
            style={[styles.primaryBtn, submitting && { opacity: 0.7 }]}
            onPress={handleSubmit}
            disabled={submitting}
            accessibilityRole="button"
          >
            {submitting ? (
              <ActivityIndicator color={colors.white} />
            ) : (
              <Text style={styles.primaryText}>Lưu và tiếp tục</Text>
            )}
          </TouchableOpacity>

          <TouchableOpacity
            style={styles.secondaryBtn}
            onPress={handleSignOut}
            disabled={submitting}
            accessibilityRole="button"
          >
            <Text style={styles.secondaryText}>Đăng nhập tài khoản khác</Text>
          </TouchableOpacity>
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: colors.white },
  center: { flex: 1, alignItems: "center", justifyContent: "center" },
  content: { flexGrow: 1, justifyContent: "center", padding: 24 },
  iconWrap: {
    alignSelf: "center",
    width: 72,
    height: 72,
    borderRadius: 36,
    backgroundColor: colors.brandSoft,
    alignItems: "center",
    justifyContent: "center",
  },
  title: {
    marginTop: 16,
    fontSize: 22,
    fontWeight: "700",
    color: colors.ink,
    textAlign: "center",
  },
  subtitle: {
    marginTop: 8,
    marginBottom: 28,
    fontSize: 15,
    lineHeight: 22,
    color: colors.muted,
    textAlign: "center",
  },
  label: { fontSize: 14, fontWeight: "600", color: colors.ink, marginBottom: 6 },
  inputRow: {
    flexDirection: "row",
    alignItems: "center",
    borderWidth: 1,
    borderColor: colors.line,
    borderRadius: 12,
    backgroundColor: colors.page,
  },
  input: {
    flex: 1,
    paddingHorizontal: 14,
    paddingVertical: 12,
    fontSize: 16,
    color: colors.ink,
  },
  eye: { paddingHorizontal: 12, paddingVertical: 10 },
  hint: { marginTop: 6, fontSize: 13, color: colors.muted },
  errorBox: {
    flexDirection: "row",
    alignItems: "flex-start",
    gap: 8,
    marginTop: 16,
    padding: 12,
    borderRadius: 10,
    backgroundColor: colors.redSoft,
  },
  errorText: { flex: 1, fontSize: 14, lineHeight: 20, color: colors.red },
  primaryBtn: {
    marginTop: 24,
    backgroundColor: colors.brand,
    borderRadius: 12,
    paddingVertical: 14,
    alignItems: "center",
  },
  primaryText: { color: colors.white, fontSize: 16, fontWeight: "600" },
  secondaryBtn: { marginTop: 12, paddingVertical: 12, alignItems: "center" },
  secondaryText: { color: colors.brandDark, fontSize: 15, fontWeight: "600" },
});
