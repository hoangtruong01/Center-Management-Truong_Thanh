// ACC-05.MOB: "Quên mật khẩu" — request a reset, or send a message to the center.
// Logic (validation, texts, 429) lives in lib/auth/forgot-password.ts.
import { useState } from "react";
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  TouchableOpacity,
  KeyboardAvoidingView,
  Platform,
  Linking,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { Ionicons } from "@expo/vector-icons";
import { router } from "expo-router";
import api from "@/lib/api";
import { Button, Card, Input } from "@/components/ui";
import {
  CONTACT_DONE,
  CONTACT_TYPES,
  FORGOT_DONE,
  contactInput,
  forgotInput,
  hotlines,
  requestError,
  type ContactType,
  type Hotline,
} from "@/lib/auth/forgot-password";
import { colors } from "@/lib/theme/colors";

const HOTLINES = hotlines(process.env.EXPO_PUBLIC_CENTER_HOTLINE);
const FALLBACK = "Chưa gửi được yêu cầu. Vui lòng thử lại.";

type Mode = "forgot" | "contact";

export default function ForgotPasswordScreen() {
  const [mode, setMode] = useState<Mode>("forgot");
  const [done, setDone] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [sending, setSending] = useState(false);

  const [email, setEmail] = useState("");
  const [contact, setContact] = useState({
    name: "",
    email: "",
    phone: "",
    message: "",
    type: "support" as ContactType,
  });

  const goBack = () => (router.canGoBack() ? router.back() : router.replace("/(auth)/login"));

  const switchMode = (next: Mode) => {
    setMode(next);
    setError(null);
    setDone(null);
    if (next === "contact" && !contact.email) setContact((c) => ({ ...c, email }));
  };

  const send = async () => {
    setError(null);
    const checked = mode === "forgot" ? forgotInput(email) : contactInput(contact);
    if (!checked.ok) {
      setError(checked.message);
      return;
    }
    setSending(true);
    try {
      if (mode === "forgot") {
        await api.post("/auth/forgot-password", checked.body);
        setDone(FORGOT_DONE);
      } else {
        await api.post("/auth/contact-admin", checked.body);
        setDone(CONTACT_DONE);
      }
    } catch (e) {
      setError(requestError(e, FALLBACK));
    } finally {
      setSending(false);
    }
  };

  const callHotline = (line: Hotline) => {
    Linking.openURL(line.url).catch(() =>
      setError(`Không mở được trình gọi điện. Vui lòng gọi ${line.label}.`),
    );
  };

  return (
    <SafeAreaView style={styles.container} edges={["top", "left", "right", "bottom"]}>
      <View style={styles.header}>
        <TouchableOpacity
          onPress={goBack}
          style={styles.back}
          accessibilityRole="button"
          accessibilityLabel="Quay lại"
        >
          <Ionicons name="arrow-back" size={24} color={colors.ink} />
        </TouchableOpacity>
        <Text style={styles.headerTitle}>
          {mode === "forgot" ? "Quên mật khẩu" : "Liên hệ trung tâm"}
        </Text>
        <View style={styles.back} />
      </View>

      <KeyboardAvoidingView
        style={{ flex: 1 }}
        behavior={Platform.OS === "ios" ? "padding" : undefined}
      >
        <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
          {done ? (
            <Card style={styles.doneCard}>
              <Ionicons name="checkmark-circle" size={56} color={colors.green} />
              <Text style={styles.doneText} accessibilityLiveRegion="polite">
                {done}
              </Text>
              <Button title="Về trang đăng nhập" onPress={goBack} fullWidth />
            </Card>
          ) : (
            <Card>
              {mode === "forgot" ? (
                <>
                  <Text style={styles.intro}>
                    Nhập email đăng ký tài khoản. Trung tâm sẽ liên hệ để cấp lại mật khẩu.
                  </Text>
                  <Input
                    label="Email"
                    icon="mail-outline"
                    value={email}
                    onChangeText={setEmail}
                    placeholder="ten@gmail.com"
                    keyboardType="email-address"
                    autoCapitalize="none"
                    autoComplete="email"
                    required
                  />
                </>
              ) : (
                <>
                  <Text style={styles.intro}>
                    Không nhớ email đăng ký, hoặc cần hỗ trợ khác? Để lại thông tin, trung tâm sẽ liên hệ lại.
                  </Text>
                  <View style={styles.types}>
                    {CONTACT_TYPES.map((t) => {
                      const active = contact.type === t.value;
                      return (
                        <TouchableOpacity
                          key={t.value}
                          onPress={() => setContact((c) => ({ ...c, type: t.value }))}
                          style={[styles.chip, active && styles.chipActive]}
                          accessibilityRole="radio"
                          accessibilityState={{ selected: active }}
                        >
                          <Text style={[styles.chipText, active && styles.chipTextActive]}>
                            {t.label}
                          </Text>
                        </TouchableOpacity>
                      );
                    })}
                  </View>
                  <Input
                    label="Họ tên"
                    icon="person-outline"
                    value={contact.name}
                    onChangeText={(name) => setContact((c) => ({ ...c, name }))}
                    placeholder="Nguyễn Văn A"
                    maxLength={100}
                    required
                  />
                  <Input
                    label="Số điện thoại"
                    icon="call-outline"
                    value={contact.phone}
                    onChangeText={(phone) => setContact((c) => ({ ...c, phone }))}
                    placeholder="0901 234 567"
                    keyboardType="phone-pad"
                    maxLength={20}
                  />
                  <Input
                    label="Email để nhận phản hồi"
                    hint="Cần ít nhất số điện thoại hoặc email. Có thể khác email đăng ký."
                    icon="mail-outline"
                    value={contact.email}
                    onChangeText={(v) => setContact((c) => ({ ...c, email: v }))}
                    placeholder="ten@gmail.com"
                    keyboardType="email-address"
                    autoCapitalize="none"
                  />
                  <Input
                    label="Nội dung"
                    icon="chatbox-outline"
                    value={contact.message}
                    onChangeText={(message) => setContact((c) => ({ ...c, message }))}
                    placeholder="Ví dụ: Tôi quên mật khẩu tài khoản phụ huynh của con Nguyễn Văn B"
                    multiline
                    maxLength={1000}
                    required
                  />
                </>
              )}

              {error && (
                <Text style={styles.error} accessibilityLiveRegion="polite">
                  {error}
                </Text>
              )}

              <Button
                title={sending ? "Đang gửi..." : "Gửi yêu cầu"}
                onPress={send}
                loading={sending}
                disabled={sending}
                fullWidth
              />
            </Card>
          )}

          {!done && (
            <View style={styles.more}>
              <Button
                title={mode === "forgot" ? "Liên hệ trung tâm" : "Quay lại: quên mật khẩu"}
                variant="outline"
                onPress={() => switchMode(mode === "forgot" ? "contact" : "forgot")}
                fullWidth
              />
              {HOTLINES.map((line) => (
                <Button
                  key={line.url}
                  title={`Gọi hotline ${line.label}`}
                  variant="outline"
                  onPress={() => callHotline(line)}
                  icon={<Ionicons name="call" size={18} color={colors.brandDark} />}
                  fullWidth
                />
              ))}
            </View>
          )}
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: colors.page },
  header: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: 8,
    paddingVertical: 8,
    backgroundColor: colors.white,
  },
  back: { width: 40, height: 40, alignItems: "center", justifyContent: "center" },
  headerTitle: { fontSize: 18, fontWeight: "700", color: colors.ink },
  content: { padding: 16, gap: 16 },
  intro: { fontSize: 14, color: colors.muted, lineHeight: 20, marginBottom: 12 },
  types: { flexDirection: "row", flexWrap: "wrap", gap: 8, marginBottom: 12 },
  chip: {
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 999,
    borderWidth: 1,
    borderColor: colors.line,
    backgroundColor: colors.white,
  },
  chipActive: { borderColor: colors.brand, backgroundColor: colors.brandSoft },
  chipText: { fontSize: 13, color: colors.ink },
  chipTextActive: { color: colors.brandDark, fontWeight: "600" },
  error: { color: colors.red, fontSize: 14, marginBottom: 12 },
  doneCard: { alignItems: "center", gap: 16 },
  doneText: { fontSize: 15, color: colors.ink, textAlign: "center", lineHeight: 22 },
  more: { gap: 12 },
});
