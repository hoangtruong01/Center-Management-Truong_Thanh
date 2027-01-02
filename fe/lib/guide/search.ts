import { BookOpen } from "lucide-react";
import type { Guide, GuideTopic } from "@/lib/guide/types";
import { plain } from "@/lib/text";

const textOf = ({ title, section, when, steps, notes = [], keywords = [] }: Guide, label: string) =>
  [title, label, section, when, ...steps, ...notes, ...keywords].join(" ").replaceAll("**", "");

/** Giữ dấu: "bảo lưu" không khớp với bài chỉ có "báo" và "lưu". */
const accented = (text: string) => text.normalize("NFC").toLowerCase().replace(/\s+/g, " ").trim();

/**
 * Tìm không phân biệt dấu và hoa thường. Bài có đúng cụm từ đứng trước. Bài chỉ có đủ từng chữ nằm ở
 * nhóm "Bài liên quan" phía sau, khớp ở tên bài trước; gõ có dấu thì nhóm này so cả dấu.
 * `labelOf` cho tên mục trên menu, để gõ tên màn cũng ra.
 */
export function searchGuides(topics: GuideTopic[], query: string, labelOf: (section: string) => string) {
  const phrase = plain(query);
  if (!phrase) return topics;
  const has = (guide: Guide) => plain(textOf(guide, labelOf(guide.section))).includes(phrase);
  const keep = (matches: (guide: Guide) => boolean) =>
    topics
      .map((topic) => ({ ...topic, guides: topic.guides.filter(matches) }))
      .filter((topic) => topic.guides.length > 0);
  const allWords = (fold: (text: string) => string) => (text: string) =>
    fold(query)
      .split(" ")
      .every((word) => fold(text).includes(word));

  const exact = keep(has);
  if (exact.length === 0) return keep((guide) => allWords(plain)(textOf(guide, labelOf(guide.section))));

  const isClose = allWords(accented(query) === phrase ? plain : accented);
  const related = topics
    .flatMap((topic) => topic.guides)
    .filter((guide) => !has(guide) && isClose(textOf(guide, labelOf(guide.section))))
    .sort((a, b) => Number(isClose(b.title)) - Number(isClose(a.title)));
  return related.length > 0 ? [...exact, { title: "Bài liên quan", icon: BookOpen, guides: related }] : exact;
}
