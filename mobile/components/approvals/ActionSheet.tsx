import { useEffect, useState } from "react";
import {
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { Button, Input } from "@/components/ui";
import { RESET_AGAIN } from "@/lib/accounts/temp-password";
import { reasonError, TEXT_MAX, type RequestAction } from "@/lib/approvals/requests";
import { colors } from "@/lib/theme/colors";

export type SheetAction = Exclude<RequestAction, "approve">;

/** Asks for the note, the reason or a confirmation before a request is handled. */
export function ActionSheet({
  action,
  again,
  name,
  busy,
  disabled,
  error,
  onSubmit,
  onClose,
}: {
  action: SheetAction | null;
  /** Another admin has just given a password (said in `error`). */
  again: boolean;
  name: string;
  busy: boolean;
  /** Offline: nothing can be sent. */
  disabled: boolean;
  error: string | null;
  onSubmit: (action: SheetAction, text: string) => void;
  onClose: () => void;
}) {
  const insets = useSafeAreaInsets();
  const [text, setText] = useState("");
  const [invalid, setInvalid] = useState<string | null>(null);

  useEffect(() => {
    setText("");
    setInvalid(null);
  }, [action]);

  // Not while sending: the answer may hold a password shown only once.
  const close = () => !busy && onClose();

  const submit = () => {
    if (!action) return;
    const wrong = action === "reject" ? reasonError(text) : null;
    setInvalid(wrong);
    if (!wrong) onSubmit(action, text);
  };

  const copy = action && {
    resolve: { title: "Đánh dấu đã xử lý", text: null, button: "Xong" },
    reset: {
      title: `Cấp mật khẩu tạm cho ${name}?`,
      text: "Mật khẩu hiện tại hết hiệu lực ngay. Hãy chắc chắn đúng người yêu cầu.",
      button: again ? RESET_AGAIN : "Cấp mật khẩu tạm",
    },
    reject: {
      title: "Từ chối đăng ký",
      text: `Tài khoản của ${name} sẽ bị khoá.`,
      button: "Từ chối đăng ký",
    },
  }[action];

  return (
    <Modal visible={!!action} transparent animationType="slide" onRequestClose={close}>
      <KeyboardAvoidingView
        behavior={Platform.OS === "ios" ? "padding" : "height"}
        style={styles.wrap}
      >
        <Pressable style={styles.backdrop} onPress={close} accessibilityLabel="Đóng" />
        {copy && (
          <View style={styles.sheet} accessibilityViewIsModal>
            <ScrollView
              contentContainerStyle={[styles.content, { paddingBottom: insets.bottom + 20 }]}
              keyboardShouldPersistTaps="handled"
              bounces={false}
            >
              <Text style={styles.title} accessibilityRole="header">
                {copy.title}
              </Text>
              {copy.text && <Text style={styles.text}>{copy.text}</Text>}
              {action !== "reset" && (
                <Input
                  label={action === "reject" ? "Lý do" : "Ghi chú (không bắt buộc)"}
                  placeholder={action === "reject" ? undefined : "Ví dụ: đã gọi lại, hẹn tư vấn thứ 7"}
                  value={text}
                  onChangeText={setText}
                  maxLength={TEXT_MAX}
                  multiline
                  editable={!busy}
                  error={invalid ?? undefined}
                  containerStyle={styles.input}
                />
              )}
              {error && (
                <Text style={styles.error} accessibilityRole="alert">
                  {error}
                </Text>
              )}
              <Button
                title={copy.button}
                variant={action === "reject" ? "danger" : "primary"}
                onPress={submit}
                loading={busy}
                disabled={disabled}
              />
              <Button title="Huỷ" variant="outline" onPress={close} disabled={busy} style={styles.cancel} textStyle={styles.cancelText} />
            </ScrollView>
          </View>
        )}
      </KeyboardAvoidingView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  wrap: { flex: 1, justifyContent: "flex-end" },
  backdrop: { ...StyleSheet.absoluteFillObject, backgroundColor: "rgba(15,23,42,0.5)" },
  sheet: {
    maxHeight: "85%",
    backgroundColor: colors.white,
    borderTopLeftRadius: 20,
    borderTopRightRadius: 20,
  },
  content: { padding: 18, gap: 10 },
  title: { fontSize: 18, fontWeight: "700", color: colors.ink },
  text: { fontSize: 15, lineHeight: 22, color: colors.ink },
  input: { marginBottom: 4 },
  error: { fontSize: 14, lineHeight: 20, color: colors.red, fontWeight: "600" },
  cancel: { borderWidth: 1, borderColor: colors.line },
  cancelText: { color: colors.ink },
});
