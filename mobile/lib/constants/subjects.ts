/**
 * A subject is saved under its Vietnamese name, the same list as the server
 * (BE common/enums/subject.enum.ts) and the web. Older versions of the app
 * saved a code ("math"): it is still read, never sent.
 */
export const SUBJECTS = [
  "Toán",
  "Ngữ văn",
  "Tiếng Anh",
  "Vật lý",
  "Hóa học",
  "Sinh học",
  "Lịch sử",
  "Địa lý",
  "Tin học",
  "Khác",
];

const OLD_CODES: Record<string, string> = {
  math: "Toán",
  literature: "Ngữ văn",
  english: "Tiếng Anh",
  physics: "Vật lý",
  chemistry: "Hóa học",
  biology: "Sinh học",
  history: "Lịch sử",
  geography: "Địa lý",
  informatics: "Tin học",
  other: "Khác",
};

/** Name of a saved subject, whether it was saved as a name or as an old code. */
export const getSubjectLabel = (value: string): string => OLD_CODES[value] ?? value;

const COLORS: Record<string, [string, string]> = {
  "Toán": ["#3B82F6", "#2563EB"],
  "Tiếng Anh": ["#10B981", "#059669"],
  "Vật lý": ["#8B5CF6", "#7C3AED"],
  "Hóa học": ["#F59E0B", "#D97706"],
  "Sinh học": ["#EC4899", "#DB2777"],
  "Ngữ văn": ["#6366F1", "#4F46E5"],
  "Lịch sử": ["#F97316", "#EA580C"],
  "Địa lý": ["#14B8A6", "#0D9488"],
};

export const getSubjectColors = (value: string): [string, string] =>
  COLORS[getSubjectLabel(value)] ?? ["#6B7280", "#4B5563"];

/** Money by subject, with an old code and its name in one row; largest first. */
export function mergeSubjects(rows: { subject: string; amount: number }[]) {
  const amounts = new Map<string, number>();
  for (const { subject, amount } of rows) {
    const name = getSubjectLabel(subject);
    amounts.set(name, (amounts.get(name) ?? 0) + amount);
  }
  return [...amounts]
    .map(([subject, amount]) => ({ subject, amount }))
    .sort((a, b) => b.amount - a.amount);
}
