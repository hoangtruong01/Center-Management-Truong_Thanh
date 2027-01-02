import { create } from "zustand";
import AsyncStorage from "@react-native-async-storage/async-storage";
import api, { isMustChangePassword, isNetworkError } from "@/lib/api";
import { postWithCompat } from "@/lib/api-compat";
import { errorCode, firstServerText } from "@/lib/errors";
import { toDate } from "@/lib/format/date";

/**
 * Offline queue for teacher attendance (POST /attendance/timetable).
 *
 * Notifications (BE f8ebcff): every save, direct or resent from the queue,
 * carries ?notify=1 and the server warns the student and parents of an
 * absence or a late arrival (once per session, deduplicated, so resending is
 * safe). The app no longer sends notifications itself. A query param, not a
 * header: CORS only allows Content-Type and Authorization.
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
  /** Session on screen when saved: looked up before a resend, it may have been moved. */
  sessionId?: string;
  records: { studentId: string; status: AttendanceStatus }[];
  note?: string;
  createdAt: string;
  attempts: number;
  /** ISO time the lesson can be marked again: kept until then, sent by itself. */
  opensAt?: string;
  /** set when the server rejected it (4xx): kept for the teacher, not retried */
  failedMessage?: string;
  /**
   * Sent, but some students were not recorded (no longer in the class):
   * kept only so the teacher sees the warning, never resent.
   */
  sentNotice?: string;
}

export type SubmitAttendancePayload = Omit<
  PendingAttendance,
  "key" | "createdAt" | "attempts" | "opensAt" | "failedMessage" | "sentNotice"
>;

export type SubmitAttendanceResult =
  | {
      result: "sent";
      skippedStudentIds: string[];
      /** Sent as something else, recorded as excused: their leave request is approved. */
      excusedIds: string[];
    }
  | {
      result: "queued";
      /** Not a matter of network: the lesson can be marked again at that time. */
      opensAt?: string;
    };

/** Backend limits of POST /attendance/timetable. */
export const ATTENDANCE_RECORDS_MAX = 500;
export const ATTENDANCE_NOTE_MAX = 2000;

/** Still waiting to be sent (not rejected, not already sent with a warning). */
export const isWaiting = (i: PendingAttendance) => !i.failedMessage && !i.sentNotice;

/** Waiting for its lesson to be open again, not for the network. */
export const opensLater = (i: PendingAttendance, now = Date.now()) => !!i.opensAt && Date.parse(i.opensAt) > now;

export const skippedMessage = (count: number) =>
  `${count} học sinh không thuộc lớp nên không được ghi điểm danh.`;

/** The teacher's time to change the lesson is over. 403 */
export const ATTENDANCE_LOCKED = "ATTENDANCE_LOCKED";
/** Saved outside the time to mark the lesson. 409 { state, nextOpenAt } */
export const ATTENDANCE_CLOSED = "ATTENDANCE_CLOSED";

/** ISO time to send it again when the lesson is only closed for now, else null. */
const reopensAt = (error: any): string | null => {
  const { state, nextOpenAt } = error?.response?.data ?? {};
  return errorCode(error) === ATTENDANCE_CLOSED && state === "paused" ? (toDate(nextOpenAt)?.toISOString() ?? null) : null;
};

const isNotOpenYet = (error: any): boolean =>
  errorCode(error) === ATTENDANCE_CLOSED && error?.response?.data?.state === "not_open";

/** The teacher can no longer save this lesson, now or later. */
export const isLockedRefusal = (error: any): boolean =>
  errorCode(error) === ATTENDANCE_LOCKED || (errorCode(error) === ATTENDANCE_CLOSED && !reopensAt(error) && !isNotOpenYet(error));

/** "Có phép" for a student without an approved request. 400 */
export const EXCUSED_BY_LEAVE_ONLY = "ATTENDANCE_EXCUSED_BY_LEAVE_ONLY";

/** Shown beside a save kept on the phone: opening the lesson shows its choices again. */
const LOCKED_MESSAGE =
  "Buổi này đã khoá sửa nên chưa lưu được. Mở lại buổi học để xem lựa chọn của bạn, rồi báo admin sửa.";
const KEPT_MESSAGES: Record<string, string> = {
  [EXCUSED_BY_LEAVE_ONLY]:
    'Có em được chọn "Có phép" nhưng không có đơn đã duyệt, nên cả buổi chưa lưu được. Mở lại buổi học, chọn lại cho em đó rồi lưu.',
};
const keptMessage = (error: any): string =>
  isLockedRefusal(error) ? LOCKED_MESSAGE : KEPT_MESSAGES[errorCode(error) ?? ""] ?? attendanceErrorMessage(error);

/** Message for an attendance save the server refused. */
export const attendanceErrorMessage = (error: any): string => {
  if (error?.response?.status === 404)
    return "Bạn không có quyền điểm danh buổi này, hoặc ngày này không có buổi học nào được gán cho bạn.";
  // Never sent by itself later: the lesson may have been moved, and has not taken place
  if (isNotOpenYet(error))
    return "Buổi này chưa đến giờ điểm danh, hoặc đã dời sang giờ khác. Kéo xuống để tải lại lịch, đến giờ thì mở buổi học rồi lưu lại.";
  return serverMessage(error);
};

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

/** Asks the server to warn students/parents of absences and late arrivals. Only "1" counts. */
export const NOTIFY_PARAMS = { notify: "1" } as const;

// startTime (BE-08a) lets the server pick the right session when a class has
// several on the same day.
// TODO(remove after BE-08a is on production): use api.post directly.
/** Sends one save; returns the students the server skipped (not in the class) and those it recorded as excused. */
const postAttendance = async (item: SubmitAttendancePayload) => {
  const res: any = await postWithCompat(
    "/attendance/timetable",
    {
      classId: item.classId,
      date: item.date,
      startTime: item.startTime || undefined,
      records: item.records,
      note: item.note || undefined,
    },
    (url, body) => api.post(url, body, { params: NOTIFY_PARAMS }),
  );
  const skipped = res?.data?.skippedStudentIds;
  const sent = new Map(item.records.map((r) => [r.studentId, r.status]));
  const saved: any[] = Array.isArray(res?.data?.attendanceRecords) ? res.data.attendanceRecords : [];
  return {
    skippedStudentIds: Array.isArray(skipped) ? skipped.map(String) : ([] as string[]),
    excusedIds: saved
      .filter((r) => r?.status === "excused")
      .map((r) => String(r.studentId?._id ?? r.studentId))
      .filter((id) => sent.has(id) && sent.get(id) !== "excused"),
  };
};

export const SESSION_GONE_MESSAGE =
  "Buổi này đã bị huỷ hoặc không còn. Hãy báo admin để ghi điểm danh vào đúng buổi.";

/**
 * Same save with the day and time its session has now. The server finds the
 * session by class + day + start time, so a session moved while the save was
 * waiting would otherwise go to another lesson. null: cancelled or deleted.
 * Throws when the session cannot be read (offline…): try again later.
 */
async function atCurrentTime<T extends SubmitAttendancePayload>(item: T): Promise<T | null> {
  if (!item.sessionId) return item;
  let session: any;
  try {
    session = (await api.get(`/sessions/${item.sessionId}`)).data;
  } catch (error: any) {
    if (error?.response?.status === 404) return null;
    throw error;
  }
  if (session?.status === "cancelled") return null;
  const start = new Date(session?.startTime);
  if (Number.isNaN(start.getTime())) return item;
  // Vietnam wall clock, whatever the phone's time zone
  const vn = new Date(start.getTime() + 7 * 3600000).toISOString();
  return {
    ...item,
    date: new Date(`${vn.slice(0, 10)}T12:00:00+07:00`).toISOString(),
    startTime: vn.slice(11, 16),
  };
}

/**
 * Always a Vietnamese string: the server's first message when written in
 * Vietnamese (ValidationPipe sends string[]), else `fallback`. Never the
 * English axios text "Request failed with status code …".
 */
export const serverMessage = (error: any, fallback = "Máy chủ từ chối lưu điểm danh."): string =>
  firstServerText(error) ?? fallback;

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
  submit: (payload: SubmitAttendancePayload) => Promise<SubmitAttendanceResult>;
  /**
   * Send every pending item. Stops at the first network failure.
   * `dueOnly`: not those whose lesson is still closed.
   */
  flush: (dueOnly?: boolean) => Promise<{ sent: number; remaining: number }>;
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
          const saved = await postAttendance(payload);
          // A fresh successful save supersedes anything still queued for that day.
          if (get().items.some((i) => i.key === key)) {
            await persist(get().items.filter((i) => i.key !== key));
          }
          return { result: "sent", ...saved };
        } catch (error) {
          const opensAt = reopensAt(error);
          if (!opensAt && !isRetryable(error)) throw error;
          if (!get().userId) throw error; // no owner to store it under
          const item: PendingAttendance = {
            ...payload,
            key,
            createdAt: new Date().toISOString(),
            attempts: 1,
            ...(opensAt && { opensAt }),
          };
          await persist([...get().items.filter((i) => i.key !== key), item]);
          return { result: "queued", ...(opensAt && { opensAt }) };
        }
      },

      flush: async (dueOnly = false) => {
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
            if (!isWaiting(item)) continue;
            if (dueOnly && opensLater(item)) continue;
            // Every update below only touches this exact version: if the
            // teacher saved a newer version of the same session while this
            // request was in flight, that newer one stays queued untouched.
            try {
              const current = await atCurrentTime(item);
              if (!current) {
                // Never written to another lesson: kept for the teacher to see
                await updateQueueOf(owner, (items) =>
                  items.map((i) =>
                    isSameVersion(i, item) ? { ...i, failedMessage: SESSION_GONE_MESSAGE } : i,
                  ),
                );
                continue;
              }
              const { skippedStudentIds: skipped } = await postAttendance(current);
              sent++;
              // Skipped students are not resent: the item stays only to show
              // the warning until the teacher dismisses it.
              await updateQueueOf(owner, (items) =>
                skipped.length
                  ? items.map((i) =>
                      isSameVersion(i, item)
                        ? { ...i, sentNotice: `Đã gửi. ${skippedMessage(skipped.length)}` }
                        : i,
                    )
                  : items.filter((i) => !isSameVersion(i, item)),
              );
            } catch (error) {
              const opensAt = reopensAt(error);
              if (opensAt) {
                await updateQueueOf(owner, (items) =>
                  items.map((i) => (isSameVersion(i, item) ? { ...i, opensAt } : i)),
                );
                continue;
              }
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
                    ? { ...i, failedMessage: keptMessage(error) }
                    : i,
                ),
              );
            }
          }
        } finally {
          // unload() may already have reset it for a new session
          if (get().userId === owner) set({ isSyncing: false });
        }
        return { sent, remaining: get().items.filter(isWaiting).length };
      },

      remove: async (key) => {
        await persist(get().items.filter((i) => i.key !== key));
      },

      findPending: (classId, date, startTime) => {
        const key = attendanceKey(classId, date, startTime);
        return get().items.find((i) => i.key === key && !i.sentNotice);
      },
    };
  },
);
