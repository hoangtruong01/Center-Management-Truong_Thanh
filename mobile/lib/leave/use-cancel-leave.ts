import { useState } from "react";
import { Alert } from "react-native";
import { cancelLeave, leaveError } from "./api";

/** Asks, cancels, then calls `onDone` either way: someone may have answered the request meanwhile. */
export function useCancelLeave(onDone: () => void) {
  const [busyId, setBusyId] = useState<string | null>(null);

  const cancel = async (id: string) => {
    setBusyId(id);
    try {
      await cancelLeave(id);
    } catch (e) {
      Alert.alert("Chưa huỷ được đơn", leaveError(e, "Vui lòng thử lại."));
    } finally {
      setBusyId(null);
      onDone();
    }
  };

  const ask = (id: string) =>
    Alert.alert("Huỷ đơn xin nghỉ?", "Giáo viên sẽ không xét đơn này nữa.", [
      { text: "Không", style: "cancel" },
      { text: "Huỷ đơn", style: "destructive", onPress: () => void cancel(id) },
    ]);

  return { busyId, ask };
}
