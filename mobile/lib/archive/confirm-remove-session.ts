import { Alert } from "react-native";
import { planRemoveSession, removeErrorText, removeSession } from "./remove-session";

interface Options {
  /** shown in the question, e.g. "Toán 9A · 18:00" */
  name: string;
  setBusy: (busy: boolean) => void;
  /** archived or deleted */
  onDone: () => void | Promise<void>;
}

/** Check, ask with the real action ("Lưu trữ" / "Xoá vĩnh viễn"), then do it. */
export async function confirmRemoveSession(id: string, { name, setBusy, onDone }: Options): Promise<void> {
  setBusy(true);
  const plan = await planRemoveSession(id);
  setBusy(false);
  if (plan.kind === "blocked") {
    Alert.alert(plan.title, plan.message, [{ text: "Đóng", style: "cancel" }]);
    return;
  }
  Alert.alert(plan.title, `${name}\n\n${plan.message}`, [
    { text: "Giữ lại", style: "cancel" },
    {
      text: plan.action,
      style: "destructive",
      onPress: async () => {
        setBusy(true);
        try {
          const done = await removeSession(id);
          Alert.alert(done);
          await onDone();
        } catch (error) {
          Alert.alert("Chưa thực hiện được", removeErrorText(error));
        } finally {
          setBusy(false);
        }
      },
    },
  ]);
}
