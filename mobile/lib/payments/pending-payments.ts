import { create } from "zustand";
import AsyncStorage from "@react-native-async-storage/async-storage";
import api, { isMustChangePassword, isNetworkError } from "@/lib/api";
import { receiptNoOf } from "@/lib/payments/receipts";

/**
 * PayOS payments opened in the browser and not yet confirmed.
 *
 * The payment modal only lives while it is on screen: if the app is killed
 * while the parent is in the banking app, nothing remembered the payment and
 * the fee kept showing as unpaid. These ids are stored per user and checked
 * again when the app opens / returns to the foreground.
 *
 * The server is the only source of truth: the `success` flag in the return
 * deep link is never trusted, we always read GET /payments/:id.
 */

export interface PendingPayment {
  paymentId: string;
  /** short description for messages, e.g. the fee title */
  label?: string;
  /** fee (payment request) this payment is for */
  requestId?: string;
  createdAt: string;
}

export type PaymentCheck =
  | { kind: "success"; amount?: number; /** Missing with an older server. */ receiptNo?: string }
  | { kind: "cancelled" } // cancelled or failed
  | { kind: "pending" }
  | { kind: "not_found" } // not ours / removed: stop tracking
  | { kind: "error"; message: string };

const storageKey = (userId: string) => `pending-payments:${userId}`;
// Payment links expire; stop asking about very old ones.
const MAX_AGE_MS = 24 * 60 * 60 * 1000;

export async function fetchPaymentStatus(paymentId: string): Promise<PaymentCheck> {
  try {
    const res = await api.get(`/payments/${paymentId}`);
    const status = String(res.data?.status || "").toLowerCase();
    if (status === "success") {
      return { kind: "success", amount: Number(res.data?.amount) || undefined, receiptNo: receiptNoOf({ status, receiptNo: res.data?.receiptNo }) || undefined };
    }
    if (status === "cancelled" || status === "failed") return { kind: "cancelled" };
    return { kind: "pending" };
  } catch (error: any) {
    const code = error?.response?.status;
    // Not "not ours": the account must change its password first. Keep
    // tracking the payment and check it again afterwards.
    if (isMustChangePassword(error)) {
      return {
        kind: "error",
        message: "Vui lòng đặt mật khẩu mới để xem kết quả giao dịch.",
      };
    }
    if (code === 404 || code === 403) return { kind: "not_found" };
    if (isNetworkError(error)) {
      return {
        kind: "error",
        message: "Không kết nối được máy chủ. Vui lòng kiểm tra mạng rồi thử lại.",
      };
    }
    return {
      kind: "error",
      message:
        code >= 500
          ? "Máy chủ đang gặp sự cố, chưa xác nhận được giao dịch. Vui lòng thử lại sau ít phút."
          : error?.response?.data?.message || "Không kiểm tra được trạng thái giao dịch.",
    };
  }
}

interface PendingPaymentsState {
  userId: string | null;
  items: PendingPayment[];
  /** ids whose final result was already shown to the user (avoid 2 popups) */
  announced: Record<string, true>;
  /**
   * ids currently shown by the payment-result screen: the global checker
   * skips them so the result is not shown twice, without marking them as
   * announced (a pending/error result must still be reported later).
   */
  ownedByScreen: Record<string, true>;

  load: (userId: string) => Promise<void>;
  unload: () => void;
  /**
   * Remember a payment. When `requestId` is given, older payments for the
   * same fee are dropped: the server cancels them when a new link is created
   * (supersede), so checking them would report a false "failed" payment.
   */
  track: (paymentId: string, label?: string, requestId?: string) => Promise<void>;
  untrack: (paymentId: string) => Promise<void>;
  /** Check one payment and stop tracking it once it is final. */
  check: (paymentId: string) => Promise<PaymentCheck>;
  /** Check all tracked payments; returns those that became final. */
  checkAll: () => Promise<{ payment: PendingPayment; result: PaymentCheck }[]>;
  /** Returns true only the first time it is called for an id. */
  claimAnnouncement: (paymentId: string) => boolean;
  ownByScreen: (paymentId: string) => void;
  releaseScreen: (paymentId: string) => void;
}

export const usePendingPaymentsStore = create<PendingPaymentsState>((set, get) => {
  const persist = async (items: PendingPayment[]) => {
    set({ items });
    const { userId } = get();
    if (!userId) return;
    try {
      if (items.length) {
        await AsyncStorage.setItem(storageKey(userId), JSON.stringify(items));
      } else {
        await AsyncStorage.removeItem(storageKey(userId));
      }
    } catch (e) {
      console.error("[pending-payments] persist failed", e);
    }
  };

  return {
    userId: null,
    items: [],
    announced: {},
    ownedByScreen: {},

    load: async (userId) => {
      if (get().userId === userId) return;
      try {
        const raw = await AsyncStorage.getItem(storageKey(userId));
        const all: PendingPayment[] = raw ? JSON.parse(raw) : [];
        const fresh = all.filter(
          (p) => Date.now() - new Date(p.createdAt).getTime() < MAX_AGE_MS,
        );
        set({ userId });
        await persist(fresh);
      } catch {
        set({ userId, items: [] });
      }
    },

    unload: () =>
      set({ userId: null, items: [], announced: {}, ownedByScreen: {} }),

    track: async (paymentId, label, requestId) => {
      const items = get().items.filter(
        (p) =>
          p.paymentId !== paymentId &&
          !(requestId && p.requestId === requestId),
      );
      await persist([
        ...items,
        { paymentId, label, requestId, createdAt: new Date().toISOString() },
      ]);
    },

    untrack: async (paymentId) => {
      if (!get().items.some((p) => p.paymentId === paymentId)) return;
      await persist(get().items.filter((p) => p.paymentId !== paymentId));
    },

    check: async (paymentId) => {
      const result = await fetchPaymentStatus(paymentId);
      if (
        result.kind === "success" ||
        result.kind === "cancelled" ||
        result.kind === "not_found"
      ) {
        await get().untrack(paymentId);
      }
      return result;
    },

    checkAll: async () => {
      const finals: { payment: PendingPayment; result: PaymentCheck }[] = [];
      for (const payment of [...get().items]) {
        // The payment-result screen is checking it and will show the result.
        if (get().ownedByScreen[payment.paymentId]) continue;
        const result = await get().check(payment.paymentId);
        if (result.kind === "success" || result.kind === "cancelled") {
          finals.push({ payment, result });
        }
        if (result.kind === "error") break; // offline / server down: retry later
      }
      return finals;
    },

    claimAnnouncement: (paymentId) => {
      if (get().announced[paymentId]) return false;
      set({ announced: { ...get().announced, [paymentId]: true } });
      return true;
    },

    ownByScreen: (paymentId) =>
      set({ ownedByScreen: { ...get().ownedByScreen, [paymentId]: true } }),

    releaseScreen: (paymentId) => {
      if (!get().ownedByScreen[paymentId]) return;
      const { [paymentId]: _, ...rest } = get().ownedByScreen;
      set({ ownedByScreen: rest });
    },
  };
});
