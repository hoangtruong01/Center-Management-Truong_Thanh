import { create } from "zustand";
import { errorText } from "@/lib/approvals/requests";
import { fetchArchived, type ArchivedItem } from "@/lib/archived-items";
import type { ArchivableKind } from "@/lib/services/archive.service";

interface ArchivedState {
  /** Chưa có khoá: chưa tải xong lần nào. */
  items: Partial<Record<ArchivableKind, ArchivedItem[]>>;
  errors: Partial<Record<ArchivableKind, string>>;
  load: (kind: ArchivableKind) => Promise<void>;
  /** Vừa lưu trữ thêm: tải lại nếu danh sách này đang được dùng. */
  refresh: (kind: ArchivableKind) => void;
  /** Vừa khôi phục xong: bỏ khỏi danh sách ngay. */
  remove: (kind: ArchivableKind, id: string) => void;
}

/** Trả lời của lần tải cũ không được ghi đè lần mới, cũng không đưa mục vừa khôi phục trở lại. */
const tickets: Record<ArchivableKind, number> = { users: 0, classes: 0, sessions: 0 };

export const useArchivedStore = create<ArchivedState>((set, get) => ({
  items: {},
  errors: {},

  load: async (kind) => {
    const ticket = ++tickets[kind];
    set((s) => ({ errors: { ...s.errors, [kind]: undefined } }));
    try {
      const items = await fetchArchived(kind);
      if (ticket === tickets[kind]) set((s) => ({ items: { ...s.items, [kind]: items } }));
    } catch (error) {
      if (ticket !== tickets[kind]) return;
      const message = errorText(error, "Chưa tải được danh sách đã lưu trữ. Vui lòng thử lại.");
      set((s) => ({ errors: { ...s.errors, [kind]: message } }));
    }
  },

  refresh: (kind) => {
    if (get().items[kind]) void get().load(kind);
  },

  remove: (kind, id) => {
    tickets[kind]++;
    set((s) => ({
      items: { ...s.items, [kind]: s.items[kind]?.filter((item) => item._id !== id) },
    }));
  },
}));
