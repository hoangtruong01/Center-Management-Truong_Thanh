/**
 * Archived sessions the admin can look at and restore (DAT-03). Same wording
 * and same calls as the web (fe/lib/archived-items.ts, restore-dialog.tsx).
 * Users and classes are restored on the web only: the app cannot archive them.
 */
import { create } from "zustand";
import api from "@/lib/api";
import { errorCode, friendlyError } from "@/lib/errors";
import { formatDateVN, formatTimeRangeVN, formatWeekdayDateVN } from "@/lib/format/date";

export interface ArchivedSession {
  _id: string;
  /** "Toán 9A · Học bù" */
  name: string;
  /** "Thứ Bảy, 26/12/2026 · 18:00 – 19:30" */
  detail: string;
  /** "Lưu trữ ngày 27/12/2026 · Trùng lịch" */
  archivedText: string;
}

const TYPE_LABEL: Record<string, string> = {
  regular: "Buổi thường",
  makeup: "Học bù",
  exam: "Kiểm tra",
};

/** This route gives the class name with each session and needs a range: take one that covers everything. */
export const ARCHIVED_PARAMS = {
  startDate: "2000-01-01T00:00:00.000Z",
  endDate: "2100-01-01T00:00:00.000Z",
  archivedOnly: "true",
};

export const LOAD_ERROR = "Chưa tải được danh sách đã lưu trữ. Vui lòng thử lại.";
export const RESTORE_ERROR = "Không thực hiện được, vui lòng thử lại.";

function toItem(s: any): ArchivedSession {
  const kind = TYPE_LABEL[s.type];
  const reason = String(s.archiveReason ?? "").trim();
  return {
    _id: String(s._id),
    name: [s.classId?.name || s.title || "Buổi học", kind].filter(Boolean).join(" · "),
    detail: `${formatWeekdayDateVN(s.startTime)} · ${formatTimeRangeVN(s.startTime, s.endTime)}`,
    archivedText: [`Lưu trữ ngày ${formatDateVN(s.archivedAt)}`, reason].filter(Boolean).join(" · "),
  };
}

/** Last archived first. A server that does not know archivedOnly answers with normal sessions: left out. */
export function toArchivedSessions(data: unknown): ArchivedSession[] {
  return (Array.isArray(data) ? data : [])
    .filter((s) => s?.archivedAt)
    .sort((a, b) => String(b.archivedAt).localeCompare(String(a.archivedAt)))
    .map(toItem);
}

export type RestoreResult =
  /** back in the timetable (or someone else had just restored it) */
  | { ok: true; message: string }
  | { ok: false; message: string };

interface ArchivedSessionsState {
  /** null: never loaded, so no number is shown */
  items: ArchivedSession[] | null;
  error: string | null;
  loading: boolean;
  load: () => Promise<void>;
  restore: (item: ArchivedSession) => Promise<RestoreResult>;
}

/** The answer of an older load must not replace a newer one, nor bring back a restored session. */
let ticket = 0;

export const useArchivedSessionsStore = create<ArchivedSessionsState>((set) => ({
  items: null,
  error: null,
  loading: false,

  load: async () => {
    const mine = ++ticket;
    set({ loading: true, error: null });
    try {
      const { data } = await api.get("/sessions/schedule", { params: ARCHIVED_PARAMS });
      if (mine === ticket) set({ items: toArchivedSessions(data), loading: false });
    } catch (error) {
      if (mine === ticket) set({ error: friendlyError(error, LOAD_ERROR), loading: false });
    }
  },

  restore: async (item) => {
    let message = `Đã khôi phục ${item.name}.`;
    try {
      await api.post(`/sessions/${item._id}/restore`);
    } catch (error) {
      if (errorCode(error) !== "NOT_ARCHIVED") return { ok: false, message: friendlyError(error, RESTORE_ERROR) };
      message = `${item.name} đã được khôi phục trước đó.`;
    }
    ticket++;
    set((s) => ({ items: s.items?.filter((i) => i._id !== item._id) ?? null, loading: false }));
    return { ok: true, message };
  },
}));
