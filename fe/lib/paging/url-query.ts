/** Bộ lọc, ô tìm kiếm và số trang nằm trên đường dẫn: ?q=&role=&page=. Tải lại trang vẫn giữ. */
import { useEffect, useRef, useState } from "react";
import { useSearchParams } from "next/navigation";

const SEARCH_DELAY_MS = 300;
/** Giới hạn của BE (page-query.ts). */
const MAX_PAGE = 100_000;
export const MAX_SEARCH = 100;

function urlWith(changes: Record<string, string>): string {
  const params = new URLSearchParams(window.location.search);
  for (const [name, value] of Object.entries(changes)) {
    if (value) params.set(name, value);
    else params.delete(name);
  }
  const query = params.toString();
  return window.location.pathname + (query && `?${query}`);
}

/** Đổi bộ lọc thì về trang 1. Chuỗi rỗng là bỏ lọc. */
export const setUrlFilter = (changes: Record<string, string>) =>
  window.history.replaceState(null, "", urlWith({ page: "", ...changes }));

const urlOfPage = (page: number) => urlWith({ page: page > 1 ? String(page) : "" });

/** Sang trang khác và về đầu danh sách. Nút Back của trình duyệt về lại trang trước. */
export function goToPage(page: number) {
  window.history.pushState(null, "", urlOfPage(page));
  window.scrollTo(0, 0);
}

/** Sửa số trang trên đường dẫn mà không thêm bước cho nút Back. */
export const replacePage = (page: number) =>
  window.history.replaceState(null, "", urlOfPage(page));

export function useUrlPage(): number {
  const page = Math.trunc(Number(useSearchParams().get("page")));
  return Math.min(Math.max(1, page || 1), MAX_PAGE);
}

/** Giá trị bộ lọc trên đường dẫn; giá trị lạ (sửa tay) coi như không lọc, vì BE sẽ trả 400. */
export function useUrlFilter<T extends string>(name: string, isValid: (value: string) => value is T): T | "" {
  const value = useSearchParams().get(name) ?? "";
  return isValid(value) ? value : "";
}

export const isRecordId = (value: string): value is string => /^[0-9a-f]{24}$/i.test(value);

/** Ô tìm kiếm gắn với `q` trên đường dẫn: ngừng gõ 300 ms thì `q` mới đổi. */
export function useUrlSearch() {
  const q = (useSearchParams().get("q") ?? "").trim().slice(0, MAX_SEARCH);
  const [text, setText] = useState(q);
  const sent = useRef(q);

  // Đường dẫn đổi từ nơi khác (nút Back, bấm lại mục trên menu): ô tìm kiếm theo đường dẫn.
  useEffect(() => {
    if (q === sent.current) return;
    sent.current = q;
    setText(q);
  }, [q]);

  useEffect(() => {
    const next = text.trim();
    if (next === sent.current) return;
    const timer = setTimeout(() => {
      sent.current = next;
      setUrlFilter({ q: next });
    }, SEARCH_DELAY_MS);
    return () => clearTimeout(timer);
  }, [text]);

  return { q, text, setText };
}
