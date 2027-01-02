import { create } from "zustand";
import {
  fetchAnnouncement,
  fetchAnnouncements,
  NEW_DRAFT,
  recallAnnouncement,
  sendAnnouncement,
  type Announcement,
  type Draft,
} from "@/lib/announcements/announcements";

/** Admin: announcements sent, newest first, and the one being written. */
interface AnnouncementsState {
  q: string;
  items: Announcement[];
  /** null: nothing older. */
  nextCursor: string | null;
  loaded: boolean;
  loading: boolean;
  failed: boolean;
  loadingMore: boolean;
  /** Asked again only when the admin taps "Thử lại". */
  moreFailed: boolean;
  /** Kept when the admin leaves the form without sending. */
  draft: Draft;

  load: (q?: string) => Promise<void>;
  loadMore: () => Promise<void>;
  /** One of them, with fresh numbers. */
  refresh: (id: string) => Promise<void>;
  /** Returns how many people it was sent to. */
  send: () => Promise<number>;
  recall: (id: string) => Promise<void>;
  write: (part: Partial<Draft>) => void;
}

let latest = 0;

export const useAnnouncementsStore = create<AnnouncementsState>((set, get) => {
  const put = (a: Partial<Announcement> & { id: string }) =>
    set((s) => ({ items: s.items.map((x) => (x.id === a.id ? { ...x, ...a } : x)) }));

  return {
    q: "",
    items: [],
    nextCursor: null,
    loaded: false,
    loading: false,
    failed: false,
    loadingMore: false,
    moreFailed: false,
    draft: NEW_DRAFT,

    load: async (q = get().q) => {
      const turn = ++latest;
      set({ loading: true, failed: false, loadingMore: false, moreFailed: false, q });
      try {
        const page = await fetchAnnouncements(q);
        if (turn === latest) set({ ...page, loaded: true, loading: false });
      } catch {
        if (turn === latest) set({ failed: true, loading: false });
      }
    },

    loadMore: async () => {
      const { nextCursor, loading, loadingMore, q } = get();
      if (!nextCursor || loading || loadingMore) return;
      const turn = latest;
      set({ loadingMore: true, moreFailed: false });
      try {
        const page = await fetchAnnouncements(q, nextCursor);
        if (turn !== latest) return;
        const have = new Set(get().items.map((x) => x.id));
        set((s) => ({ items: [...s.items, ...page.items.filter((x) => !have.has(x.id))], nextCursor: page.nextCursor, loadingMore: false }));
      } catch {
        if (turn === latest) set({ loadingMore: false, moreFailed: true });
      }
    },

    refresh: async (id) => put({ ...(await fetchAnnouncement(id)), id }),

    send: async () => {
      const { recipientCount } = await sendAnnouncement(get().draft);
      set({ draft: NEW_DRAFT });
      void get().load("");
      return recipientCount;
    },

    recall: async (id) => {
      const { recalledAt } = await recallAnnouncement(id);
      put({ id, recalledAt: recalledAt ?? new Date().toISOString() });
    },

    write: (part) => set((s) => ({ draft: { ...s.draft, ...part } })),
  };
});
