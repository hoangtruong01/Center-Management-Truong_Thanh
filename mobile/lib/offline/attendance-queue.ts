import { create } from "zustand";
import AsyncStorage from "@react-native-async-storage/async-storage";
import api, { isNetworkError } from "@/lib/api";
import { sendWithOptionalFields } from "@/lib/api-compat";
import { notificationService } from "@/lib/services/notification.service";

/**
 * Offline queue for teacher attendance (POST /attendance/timetable).
 *
 * Why it is safe to resend: the backend upserts attendance per
 * (class, day, student), so sending the same payload twice updates the same
 * records instead of creating duplicates.
 *
 * Storage: AsyncStorage, one key per user, so a pending queue is never sent
 * with another account's token and survives logout / app restarts.
 */

export type AttendanceStatus = "present" | "absent" | "late" | "excused";

export interface PendingAttendance {
  /**
   * classId + local day + start time: a newer save for the same session
   * replaces the old one, while two sessions of one class on the same day
   * stay separate.
   */
  key: string;
  classId: string;
  className: string;
  /** ISO date sent to the API */
  date: string;
  /** Session start "HH:mm" (timetable, Vietnam time); sent as `startTime`. */
  startTime?: string;
  records: { studentId: string; status: AttendanceStatus }[];
  /** used to send parent notifications once the save reaches the server */
  studentNames: Record<string, string>;
  note?: string;
  createdAt: string;
  attempts: number;
  /** set when the server rejected it (4xx): kept for the teacher, not retried */
  failedMessage?: string;
}

export type SubmitAttendancePayload = Omit<
  PendingAttendance,
  "key" | "createdAt" | "attempts" | "failedMessage"
>;

const storageKey = (userId: string) => `offline-attendance:${userId}`;

export const attendanceKey = (
  classId: string,
  date: Date | string,
  startTime?: string,
) => {
  const d = new Date(date);
  const day = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
  return `${classId}|${day}|${startTime || ""}`;
};

const sendNotifications = (item: PendingAttendance) => {
  const dateStr = new Date(item.date).toLocaleDateString("vi-VN");
  item.records.forEach((r) => {
    notificationService
      .notifyAttendance({
        studentId: r.studentId,
        studentName: item.studentNames[r.studentId] || "Học sinh",
        status: r.status,
        className: item.className,
        date: dateStr,
      })
      .catch((err) =>
        console.error("[attendance] notify failed", r.studentId, err),
      );
  });
};

// startTime (BE-08a) lets the server pick the right session when a class has
// several on the same day. Servers without BE-08a reject the unknown field,
// so it is retried without it (instead of being marked "rejected").
const postAttendance = (item: SubmitAttendancePayload) =>
  sendWithOptionalFields(
    {
      classId: item.classId,
      date: item.date,
      startTime: item.startTime || undefined,
      records: item.records,
      note: item.note || undefined,
    },
    ["startTime"],
    (body) => api.post("/attendance/timetable", body),
  );

const serverMessage = (error: any) =>
  error?.response?.data?.message || error?.message || "Máy chủ từ chối lưu";

/** 5xx and network failures are worth retrying; 4xx means the data itself is rejected. */
const isRetryable = (error: any) =>
  isNetworkError(error) || (error?.response?.status ?? 0) >= 500;

interface OfflineAttendanceState {
  userId: string | null;
  items: PendingAttendance[];
  isSyncing: boolean;

  load: (userId: string) => Promise<void>;
  unload: () => void;
  /**
   * Try to save now. Returns "sent" when the server accepted it, "queued" when
   * the device is offline / server unavailable (saved on the phone instead).
   * Throws for validation/permission errors so the screen can show them.
   */
  submit: (payload: SubmitAttendancePayload) => Promise<"sent" | "queued">;
  /** Send every pending item. Stops at the first network failure. */
  flush: () => Promise<{ sent: number; remaining: number }>;
  remove: (key: string) => Promise<void>;
  findPending: (
    classId: string,
    date: Date | string,
    startTime?: string,
  ) => PendingAttendance | undefined;
}

export const useOfflineAttendanceStore = create<OfflineAttendanceState>(
  (set, get) => {
    const persist = async (items: PendingAttendance[]) => {
      const { userId } = get();
      set({ items });
      if (!userId) return;
      try {
        if (items.length) {
          await AsyncStorage.setItem(storageKey(userId), JSON.stringify(items));
        } else {
          await AsyncStorage.removeItem(storageKey(userId));
        }
      } catch (e) {
        console.error("[attendance-queue] persist failed", e);
      }
    };

    return {
      userId: null,
      items: [],
      isSyncing: false,

      load: async (userId) => {
        if (get().userId === userId) return;
        try {
          const raw = await AsyncStorage.getItem(storageKey(userId));
          set({ userId, items: raw ? JSON.parse(raw) : [] });
        } catch (e) {
          console.error("[attendance-queue] load failed", e);
          set({ userId, items: [] });
        }
      },

      unload: () => set({ userId: null, items: [], isSyncing: false }),

      submit: async (payload) => {
        const key = attendanceKey(
          payload.classId,
          payload.date,
          payload.startTime,
        );
        try {
          await postAttendance(payload);
          // A fresh successful save supersedes anything still queued for that day.
          if (get().items.some((i) => i.key === key)) {
            await persist(get().items.filter((i) => i.key !== key));
          }
          sendNotifications({
            ...payload,
            key,
            createdAt: new Date().toISOString(),
            attempts: 0,
          });
          return "sent";
        } catch (error) {
          if (!isRetryable(error)) throw error;
          if (!get().userId) throw error; // no owner to store it under
          const item: PendingAttendance = {
            ...payload,
            key,
            createdAt: new Date().toISOString(),
            attempts: 1,
          };
          await persist([...get().items.filter((i) => i.key !== key), item]);
          return "queued";
        }
      },

      flush: async () => {
        if (get().isSyncing) {
          return { sent: 0, remaining: get().items.length };
        }
        const owner = get().userId;
        set({ isSyncing: true });
        let sent = 0;
        try {
          for (const item of [...get().items]) {
            if (get().userId !== owner) break; // logged out mid-sync
            if (item.failedMessage) continue;
            try {
              await postAttendance(item);
              sent++;
              await persist(get().items.filter((i) => i.key !== item.key));
              sendNotifications(item);
            } catch (error) {
              if (isRetryable(error)) {
                await persist(
                  get().items.map((i) =>
                    i.key === item.key ? { ...i, attempts: i.attempts + 1 } : i,
                  ),
                );
                break; // still offline: try again later
              }
              await persist(
                get().items.map((i) =>
                  i.key === item.key
                    ? { ...i, failedMessage: serverMessage(error) }
                    : i,
                ),
              );
            }
          }
        } finally {
          set({ isSyncing: false });
        }
        return { sent, remaining: get().items.length };
      },

      remove: async (key) => {
        await persist(get().items.filter((i) => i.key !== key));
      },

      findPending: (classId, date, startTime) => {
        const key = attendanceKey(classId, date, startTime);
        return get().items.find((i) => i.key === key);
      },
    };
  },
);
