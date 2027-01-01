import { adminTopics } from "./content/admin";
import { parentTopics } from "./content/parent";
import { studentTopics } from "./content/student";
import { teacherTopics } from "./content/teacher";
import type { Guide, GuideRole, GuideTopic } from "./types";

// The guides live inside the app: nothing is asked from the server.
const TOPICS: Record<GuideRole, GuideTopic[]> = {
  admin: adminTopics,
  teacher: teacherTopics,
  student: studentTopics,
  parent: parentTopics,
};

export const ON_WEB = "Làm trên web";

export const topicsOf = (role: string | undefined): GuideTopic[] => TOPICS[role as GuideRole] ?? [];

/** Only among the guides of this role. */
export const guideOf = (role: string | undefined, id: string | undefined): Guide | undefined =>
  topicsOf(role)
    .flatMap((t) => t.guides)
    .find((g) => g.id === id);

/** "Học phí" → "hoc phi": typed without accents, still found. */
export const plain = (text: string): string =>
  text
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[đĐ]/g, "d")
    .toLowerCase();

const textOf = (g: Guide, topic: string) =>
  plain([g.title, topic, g.where, g.web, g.when, g.keywords, ...g.steps, ...(g.notes ?? [])].join(" ").replace(/\*\*/g, ""));

/** Guides holding every typed word; the ones with all of them in the title or keywords come first. */
export function searchGuides(topics: GuideTopic[], query: string): Guide[] {
  const words = plain(query).split(/\s+/).filter(Boolean);
  if (!words.length) return [];
  const has = (text: string) => words.every((w) => text.includes(w));
  const found = topics.flatMap((t) => t.guides.filter((g) => has(textOf(g, t.title))));
  const near = (g: Guide) => has(plain(`${g.title} ${g.keywords ?? ""}`));
  return [...found.filter(near), ...found.filter((g) => !near(g))];
}

/** "Bấm **Lưu**." → [{ text: "Bấm " }, { text: "Lưu", strong: true }, { text: "." }] */
export const parts = (line: string): { text: string; strong: boolean }[] =>
  line
    .split("**")
    .map((text, i) => ({ text, strong: i % 2 === 1 }))
    .filter((p) => p.text);
