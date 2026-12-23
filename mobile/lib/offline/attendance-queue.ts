import { create } from "zustand";
import AsyncStorage from "@react-native-async-storage/async-storage";
import api, { isMustChangePassword, isNetworkError } from "@/lib/api";
import { postWithCompat } from "@/lib/api-compat";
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
// several on the same day.
// TODO(remove after BE-08a is on production): use api.post directly.
const postAttendance = (item: SubmitAttendancePayload) =>
  postWithCompat(
    "/attendance/timetable",
    {
      classId: item.classId,
      date: item.date,
      startTime: item.startTime || undefined,
      records: item.records,
      note: item.note || undefined,
    },
    (url, body) => api.post(url, body),
  );

/** Always a string: ValidationPipe errors come as string[] (Alert needs a string). */
export const serverMessage = (error: any): string => {
  const m = error?.response?.data?.message;
  if (Array.isArray(m) && m.length) return m.map(String).join("\n");
  if (typeof m === "string" && m) return m;
  return error?.message || "Máy chủ từ chối lưu";
};

/**
 * Worth retrying later: network failures, 5xx, 408 (timeout at a proxy) and
 * 429 (rate limit — the centre shares one IP). Other 4xx mean the data itself
 * is rejected.
 */
const isRetryable = (error: any) => {
  const status = error?.response?.status ?? 0;
  return (
    isNetworkError(error) ||
    status >= 500 ||
    status === 408 ||
    status === 429 ||
    // account must change its default password first: the data is fine,
    // send it after the change
    isMustChangePassword(error)
  );
};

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
    const writeDisk = async (userId: string, items: PendingAttendance[]) => {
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

    const persist = async (items: PendingAttendance[]) => {
      const { userId } = get();
      set({ items });
      if (!userId) return;
      await writeDisk(userId, items);
    };

    /**
     * Apply `update` to the queue of `owner`, even if that user logged out
     * while a request was in flight (then only the copy on disk is updated).
     */
    const updateQueueOf = async (
      owner: string,
      update: (items: PendingAttendance[]) => PendingAttendance[],
    ) => {
      if (get().userId === owner) {
        await persist(update(get().items));
        return;
      }
      try {
        const raw = await AsyncStorage.getItem(storageKey(owner));
        await writeDisk(owner, update(raw ? JSON.parse(raw) : []));
      } catch (e) {
        console.error("[attendance-queue] update after logout failed", e);
      }
    };

    /** True when `item` is still the exact version waiting in the queue. */
    const isSameVersion = (i: PendingAttendance, item: PendingAttendance) =>
      i.key === item.key && i.createdAt === item.createdAt;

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
        if (!owner) return { sent: 0, remaining: 0 };
        set({ isSyncing: true });
        let sent = 0;
        try {
          for (const item of [...get().items]) {
            if (get().userId !== owner) break; // logged out mid-sync
            if (item.failedMessage) continue;
            // Every update below only touches this exact version: if the
            // teacher saved a newer version of the same session while this
            // request was in flight, that newer one stays queued untouched.
            try {
              await postAttendance(item);
              sent++;
              await updateQueueOf(owner, (items) =>
                items.filter((i) => !isSameVersion(i, item)),
              );
              if (get().userId === owner) sendNotifications(item);
            } catch (error) {
              if (isRetryable(error)) {
                await updateQueueOf(owner, (items) =>
                  items.map((i) =>
                    isSameVersion(i, item) ? { ...i, attempts: i.attempts + 1 } : i,
                  ),
                );
                break; // still offline: try again later
              }
              await updateQueueOf(owner, (items) =>
                items.map((i) =>
                  isSameVersion(i, item)
                    ? { ...i, failedMessage: serverMessage(error) }
                    : i,
                ),
              );
            }
          }
        } finally {
          // unload() may already have reset it for a new session
          if (get().userId === owner) set({ isSyncing: false });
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
