/** Chế độ bảo trì phía quản trị (PLT-20). Trạng thái cho mọi người dùng nằm ở lib/maintenance.ts. */
import { create } from "zustand";
import api from "@/lib/api";
import { errorText } from "@/lib/approvals/requests";
import { formatDate } from "@/lib/date";
import { logWarn } from "@/lib/log";
import { setMaintenance } from "@/lib/maintenance";

interface Person {
  id: string;
  name: string;
}

export interface MaintenanceRun {
  id: string;
  startedAt: string;
  /** null = đang bảo trì. */
  endedAt: string | null;
  startedBy: Person | null;
  endedBy: Person | null;
}

export interface AdminMaintenance {
  enabled: boolean;
  /** null = chưa từng lưu. */
  message: string | null;
  expectedEndAt: string | null;
  startedAt: string | null;
  startedBy: Person | null;
  history: MaintenanceRun[];
}

export interface MaintenanceContent {
  message: string;
  expectedEndAt: string | null;
}

export const MESSAGE_MAX = 200;
export const DEFAULT_MESSAGE =
  "Trung tâm đang nâng cấp hệ thống. Lịch học tại lớp vẫn diễn ra bình thường.";

interface AdminMaintenanceState {
  data: AdminMaintenance | null;
  error: string | null;
}

/** Màn Bảo trì và dải nhắc đọc chung một chỗ: tắt ở dải nhắc thì màn đang mở đổi theo. */
export const useAdminMaintenance = create<AdminMaintenanceState>(() => ({ data: null, error: null }));

/** Câu trả lời của lần hỏi cũ về muộn thì bỏ, không đè lên kết quả vừa bật hoặc tắt. */
let latest = 0;

async function answerOf(request: Promise<{ data: AdminMaintenance }>) {
  const turn = ++latest;
  const { data } = await request;
  if (turn !== latest) return;
  useAdminMaintenance.setState({ data, error: null });
  setMaintenance({
    enabled: data.enabled,
    message: data.message ?? "",
    expectedEndAt: data.expectedEndAt,
  });
}

export async function loadMaintenance() {
  try {
    await answerOf(api.get<AdminMaintenance>("/admin/maintenance"));
  } catch (error) {
    logWarn("Không tải được trạng thái bảo trì:", error);
    useAdminMaintenance.setState({
      error: errorText(error, "Chưa tải được trạng thái bảo trì. Vui lòng thử lại."),
    });
  }
}

export const startMaintenance = (content: MaintenanceContent) =>
  answerOf(api.post("/admin/maintenance/start", content));
export const stopMaintenance = () => answerOf(api.post("/admin/maintenance/stop"));
export const saveMaintenance = (content: MaintenanceContent) =>
  answerOf(api.put("/admin/maintenance", content));

/* ---- giờ Việt Nam, kể cả khi máy đặt múi giờ khác ---- */

const VN_OFFSET = 7 * 3_600_000;

/** Ngày và giờ cho hai ô nhập. */
export function dateTimeFields(iso: string | null): { date: string; time: string } {
  if (!iso) return { date: "", time: "" };
  const local = new Date(new Date(iso).getTime() + VN_OFFSET).toISOString();
  return { date: local.slice(0, 10), time: local.slice(11, 16) };
}

export const dateTimeIso = (date: string, time: string) =>
  new Date(`${date}T${time}:00+07:00`).toISOString();

export const timeOf = (iso: string) => dateTimeFields(iso).time;
/** "22:05, 13/01/2027" */
export const momentOf = (iso: string) => `${timeOf(iso)}, ${formatDate(iso)}`;

export const today = () => formatDate(new Date());

/** Giờ bật cho dải nhắc: không phải hôm nay thì ghi cả ngày. */
export const sinceText = (iso: string) => (formatDate(iso) === today() ? timeOf(iso) : momentOf(iso));

/** "13/01/2027, 22:05 đến 22:40"; qua ngày khác thì ghi cả ngày kết thúc. */
export function rangeOf({ startedAt, endedAt }: MaintenanceRun): string {
  const start = `${formatDate(startedAt)}, ${timeOf(startedAt)}`;
  if (!endedAt) return start;
  const sameDay = formatDate(startedAt) === formatDate(endedAt);
  return `${start} đến ${sameDay ? timeOf(endedAt) : momentOf(endedAt)}`;
}
