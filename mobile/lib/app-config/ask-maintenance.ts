import { Alert } from "react-native";
import { friendlyError } from "@/lib/errors";
import { formatDateVN, formatTimeVN } from "@/lib/format/date";
import { showDone } from "@/lib/stores/done-store";
import { startMaintenance, stopMaintenance, type MaintenanceBody } from "./admin-maintenance";

const run = async (busy: (on: boolean) => void, work: () => Promise<unknown>, done: string, failed: string) => {
  busy(true);
  try {
    await work();
    showDone(done);
  } catch (error) {
    Alert.alert(failed, friendlyError(error, "Vui lòng thử lại."));
  } finally {
    busy(false);
  }
};

export const askStopMaintenance = (busy: (on: boolean) => void) =>
  Alert.alert("Tắt bảo trì?", "Mọi người dùng lại được web và app ngay.", [
    { text: "Huỷ", style: "cancel" },
    { text: "Tắt bảo trì", onPress: () => void run(busy, stopMaintenance, "Đã tắt bảo trì", "Chưa tắt được bảo trì") },
  ]);

export const askStartMaintenance = (body: MaintenanceBody, busy: (on: boolean) => void) =>
  Alert.alert(
    "Bật bảo trì toàn hệ thống?",
    [
      "Giáo viên, học sinh và phụ huynh sẽ không dùng được web và app cho tới khi bạn tắt.",
      "Bài đang làm dở có thể không lưu được. Nên bật sau 22:00, khi không còn ca học và không ai đang làm bài.",
      body.expectedEndAt && `Dự kiến xong: ${formatTimeVN(body.expectedEndAt)} ngày ${formatDateVN(body.expectedEndAt)}.`,
    ]
      .filter(Boolean)
      .join("\n\n"),
    [
      { text: "Huỷ", style: "cancel" },
      { text: "Bật bảo trì", style: "destructive", onPress: () => void run(busy, () => startMaintenance(body), "Đã bật bảo trì", "Chưa bật được bảo trì") },
    ],
  );
