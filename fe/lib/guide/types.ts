import type { LucideIcon } from "lucide-react";

/** Một bài hướng dẫn: làm một việc, vài bước. */
export interface Guide {
  /** Duy nhất trong một quyền, nằm trên địa chỉ: `?bai=<id>`. */
  id: string;
  title: string;
  /** Mục trong `lib/navigation.ts`; nút ? ở màn đó hiện bài này. */
  section: string;
  /** Khi nào cần làm việc này. */
  when: string;
  /** Tên nút đặt giữa `**`. */
  steps: string[];
  notes?: string[];
  /** Từ người dùng hay gõ mà bài không nhắc tới. */
  keywords?: string[];
}

export interface GuideTopic {
  title: string;
  icon: LucideIcon;
  guides: Guide[];
}
