import type { Guide, GuideTopic } from "@/lib/guide/types";
import { plain } from "@/lib/text";

const textOf = ({ title, section, when, steps, notes = [], keywords = [] }: Guide, label: string) =>
  plain([title, label, section, when, ...steps, ...notes, ...keywords].join(" ").replaceAll("**", ""));

/**
 * Tìm không phân biệt dấu và hoa thường. Ưu tiên bài có đúng cụm từ; không có thì lấy bài có đủ
 * từng chữ. `labelOf` cho tên mục trên menu, để gõ tên màn cũng ra.
 */
export function searchGuides(topics: GuideTopic[], query: string, labelOf: (section: string) => string) {
  const phrase = plain(query);
  if (!phrase) return topics;
  const keep = (matches: (text: string) => boolean) =>
    topics
      .map((topic) => ({ ...topic, guides: topic.guides.filter((g) => matches(textOf(g, labelOf(g.section)))) }))
      .filter((topic) => topic.guides.length > 0);

  const exact = keep((text) => text.includes(phrase));
  if (exact.length > 0) return exact;
  const words = phrase.split(" ");
  return keep((text) => words.every((word) => text.includes(word)));
}
