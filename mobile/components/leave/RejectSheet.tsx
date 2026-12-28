import { useEffect, useState } from "react";
import { KeyboardAvoidingView, Modal, Platform, Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { Button, Input } from "@/components/ui";
import { LEAVE_NOTE_MAX, type LeaveRequest } from "@/lib/leave/api";
import { colors } from "@/lib/theme/colors";

interface Props {
  /** The request being refused; null: closed. */
  leave: LeaveRequest | null;
  busy: boolean;
  error: string | null;
  onSubmit: (reason: string) => void;
  onClose: () => void;
}

/** Refusing a leave request needs a reason, which the parent reads. */
export function RejectSheet({ leave, busy, error, onSubmit, onClose }: Props) {
  const insets = useSafeAreaInsets();
  const [text, setText] = useState("");
  const [missing, setMissing] = useState(false);
  const id = leave?._id;

  useEffect(() => {
    setText("");
    setMissing(false);
  }, [id]);

  const close = () => !busy && onClose();
  const submit = () => {
    const reason = text.trim();
    setMissing(!reason);
    if (reason) onSubmit(reason);
  };

  return (
    <Modal visible={!!leave} transparent animationType="slide" onRequestClose={close}>
      <KeyboardAvoidingView behavior={Platform.OS === "ios" ? "padding" : "height"} style={styles.wrap}>
        <Pressable style={styles.backdrop} onPress={close} accessibilityLabel="Đóng" />
        {leave && (
          <View style={styles.sheet} accessibilityViewIsModal>
            <ScrollView
              contentContainerStyle={[styles.content, { paddingBottom: insets.bottom + 20 }]}
              keyboardShouldPersistTaps="handled"
              bounces={false}
            >
              <Text style={styles.title} accessibilityRole="header">
                Từ chối đơn của {leave.student?.name ?? "học sinh"}?
              </Text>
              <Text style={styles.text}>Phụ huynh sẽ đọc được lý do này. Nếu em không đến lớp, buổi đó tính là vắng.</Text>
              <Input
                label="Lý do"
                value={text}
                onChangeText={setText}
                maxLength={LEAVE_NOTE_MAX}
                multiline
                editable={!busy}
                error={missing && !text.trim() ? "Hãy ghi lý do từ chối." : undefined}
                containerStyle={styles.input}
              />
              {error && (
                <Text style={styles.error} accessibilityRole="alert">
                  {error}
                </Text>
              )}
              <Button title="Từ chối đơn" variant="danger" onPress={submit} loading={busy} />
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
  sheet: { maxHeight: "85%", backgroundColor: colors.white, borderTopLeftRadius: 20, borderTopRightRadius: 20 },
  content: { padding: 18, gap: 10 },
  title: { fontSize: 18, fontWeight: "700", color: colors.ink },
  text: { fontSize: 15, lineHeight: 22, color: colors.ink },
  input: { marginBottom: 4 },
  error: { fontSize: 14, lineHeight: 20, color: colors.red, fontWeight: "600" },
  cancel: { borderWidth: 1, borderColor: colors.line },
  cancelText: { color: colors.ink },
});
