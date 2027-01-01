import type { DuoName } from "@/components/ui/icons";

export type GuideRole = "admin" | "teacher" | "student" | "parent";

/**
 * One task, told in the words of the app. Names of buttons, tabs and menu items
 * stand between two `**` and are written exactly as on the screen:
 * tests/guide.test.js looks each of them up in the source.
 */
export interface Guide {
  id: string;
  title: string;
  /** Where the person finds it in the app: "Quản lý › Tài khoản". */
  where?: string;
  when: string;
  steps: string[];
  notes?: string[];
  /** Other words people search with. */
  keywords?: string;
  /** Button under the article. */
  open?: { label: string; to: string };
  /** The app cannot do it: item of the web menu. Then no `where` and no `open`. */
  web?: string;
}

export interface GuideTopic {
  title: string;
  icon: DuoName;
  guides: Guide[];
}
