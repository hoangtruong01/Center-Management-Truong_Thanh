/** Admin side of maintenance (PLT-20): turn on and off, and what everyone reads meanwhile. */
import { create } from "zustand";
import api from "@/lib/api";
import { formatDateVN, formatTimeVN, toDate } from "@/lib/format/date";
import { maintenanceOver, reportMaintenance } from "./gate-store";

interface Person {
  id: string;
  name?: string | null;
}

export interface MaintenanceTime {
  id: string;
  startedAt: string;
  endedAt: string | null;
  startedBy?: Person | null;
  endedBy?: Person | null;
}

export interface Maintenance {
  enabled: boolean;
  message: string | null;
  expectedEndAt: string | null;
  startedAt: string | null;
  startedBy: Person | null;
  history: MaintenanceTime[];
}

export const MESSAGE_MAX = 200;
export const FIRST_MESSAGE = "Trung tâm đang nâng cấp hệ thống. Lịch học tại lớp vẫn diễn ra bình thường.";

/** `timed` false: nobody knows yet when it ends. Day YYYY-MM-DD and time HH:mm, in Vietnam. */
export interface MaintenanceForm {
  message: string;
  timed: boolean;
  day: string;
  time: string;
}

export interface MaintenanceBody {
  message: string;
  expectedEndAt: string | null;
}

const dayKey = (at: Date) => formatDateVN(at).split("/").reverse().join("-");

/** An end that has passed is not proposed again. */
export function formOf(m: Pick<Maintenance, "message" | "expectedEndAt"> & { enabled?: boolean }, now = new Date()): MaintenanceForm {
  const end = toDate(m.expectedEndAt);
  const timed = !!end && (!!m.enabled || end > now);
  // One hour from now, on the next whole hour
  const at = timed ? (end as Date) : new Date(Math.ceil(now.getTime() / 3_600_000) * 3_600_000 + 3_600_000);
  return { message: m.message?.trim() || FIRST_MESSAGE, timed, day: dayKey(at), time: formatTimeVN(at) };
}

/** `saved`: the end the server holds; sent back unchanged it may be in the past. */
export function bodyOf(form: MaintenanceForm, saved: string | null, now = new Date()): { body: MaintenanceBody } | { wrong: string } {
  const message = form.message.trim();
  if (!message) return { wrong: "Vui lòng nhập lời nhắn để mọi người biết lý do." };
  if (!form.timed) return { body: { message, expectedEndAt: null } };
  const end = new Date(`${form.day}T${form.time}:00+07:00`);
  if (Number.isNaN(end.getTime())) return { wrong: "Vui lòng chọn ngày và giờ dự kiến xong." };
  const before = toDate(saved);
  if (before && formatTimeVN(before) === form.time && dayKey(before) === form.day) return { body: { message, expectedEndAt: before.toISOString() } };
  if (end <= now) return { wrong: "Giờ dự kiến xong phải sau giờ hiện tại." };
  return { body: { message, expectedEndAt: end.toISOString() } };
}

/** "22:05", and the day when it was not today. */
export function sinceText(startedAt: unknown, now = new Date()): string {
  if (!toDate(startedAt)) return "";
  const day = formatDateVN(startedAt);
  return day === formatDateVN(now) ? formatTimeVN(startedAt) : `${formatTimeVN(startedAt)} ngày ${day}`;
}

/** "13/01/2027, 22:05 đến 22:40" */
export function spanText({ startedAt, endedAt }: Pick<MaintenanceTime, "startedAt" | "endedAt">): string {
  const day = formatDateVN(startedAt);
  const from = `${day}, ${formatTimeVN(startedAt)}`;
  if (!toDate(endedAt)) return from;
  const lastDay = formatDateVN(endedAt);
  return `${from} đến ${lastDay === day ? "" : `${lastDay}, `}${formatTimeVN(endedAt)}`;
}

/** Shared by the admin's screen and the strip over every screen. */
export const useMaintenance = create<{ state: Maintenance | null }>(() => ({ state: null }));

let asked = 0;
const PATH = "/admin/maintenance";

async function answer(request: () => Promise<{ data: Maintenance }>): Promise<Maintenance> {
  const turn = ++asked;
  const { data } = await request();
  const state = { ...data, history: Array.isArray(data?.history) ? data.history : [] };
  // Only the last answer asked for counts
  if (turn === asked) {
    useMaintenance.setState({ state });
    if (state.enabled) reportMaintenance(state);
    else maintenanceOver();
  }
  return state;
}

export const loadMaintenance = () => answer(() => api.get(PATH));
export const saveMaintenance = (body: MaintenanceBody) => answer(() => api.put(PATH, body));
export const startMaintenance = (body: MaintenanceBody) => answer(() => api.post(`${PATH}/start`, body));
export const stopMaintenance = () => answer(() => api.post(`${PATH}/stop`));
