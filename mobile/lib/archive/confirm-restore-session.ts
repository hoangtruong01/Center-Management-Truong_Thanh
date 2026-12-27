import { Alert } from "react-native";
import type { ArchivedSession, RestoreResult } from "./archived-sessions";

export const RESTORE_EFFECT =
  "Buổi học trở lại trạng thái trước khi lưu trữ. Điểm danh của buổi được tính lại.";

interface Options {
  restore: (item: ArchivedSession) => Promise<RestoreResult>;
  setBusy: (busy: boolean) => void;
  /** restored, by this admin or by someone else just before */
  onDone: (message: string) => void;
}

/** Ask, restore; a refusal shows the server's reason with "Đóng" only. */
export function confirmRestoreSession(item: ArchivedSession, { restore, setBusy, onDone }: Options): void {
  const about = `${item.name}\n${item.detail}`;
  Alert.alert("Khôi phục buổi học?", `${about}\n\n${RESTORE_EFFECT}`, [
    { text: "Để sau", style: "cancel" },
    {
      text: "Khôi phục",
      onPress: async () => {
        setBusy(true);
        const result = await restore(item);
        setBusy(false);
        if (result.ok) onDone(result.message);
        else Alert.alert("Chưa khôi phục được", `${about}\n\n${result.message}`, [{ text: "Đóng", style: "cancel" }]);
      },
    },
  ]);
}
