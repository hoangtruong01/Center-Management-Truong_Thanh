import type { MaterialCommunityIcons } from "@expo/vector-icons";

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

export interface SubjectStyle {
  /** White text on it, and it on `soft`, are both easy to read. */
  color: string;
  soft: string;
  icon: keyof typeof MaterialCommunityIcons.glyphMap;
}

/** One colour and one icon per subject, the same on the web. */
const STYLES: Record<string, SubjectStyle> = {
  "Toán": { color: "#1D4ED8", soft: "#E4ECFF", icon: "sigma" },
  "Tiếng Anh": { color: "#047857", soft: "#DDF6EC", icon: "translate" },
  "Vật lý": { color: "#6D28D9", soft: "#F0E9FF", icon: "atom" },
  "Hóa học": { color: "#B45309", soft: "#FFF4E3", icon: "flask" },
  "Sinh học": { color: "#BE185D", soft: "#FFE6F0", icon: "leaf" },
  "Ngữ văn": { color: "#4338CA", soft: "#E8E8FF", icon: "feather" },
  "Lịch sử": { color: "#C2410C", soft: "#FFF0E8", icon: "bank" },
  "Địa lý": { color: "#0F766E", soft: "#DBF5F1", icon: "earth" },
};

const OTHER: SubjectStyle = { color: "#454E62", soft: "#E9EDF4", icon: "book-open-variant" };

export const getSubjectStyle = (value: string): SubjectStyle =>
  STYLES[getSubjectLabel(value)] ?? OTHER;

const MAX_SUBJECT_ROWS = 5;

/**
 * Rows of the "students by subject" chart, the same rule as the server's chart
 * (BE admin-stats): up to 5 subjects are all named; with more, the 4 largest
 * keep their name and the rest (and "Khác" itself) make one row "Khác".
 * A student in two classes counts twice: these are enrolments.
 */
export function studentsBySubject(classes: { subject?: string; studentIds?: unknown[] }[]) {
  const rows = mergeSubjects(
    classes.map((c) => ({ subject: c.subject || "Khác", amount: c.studentIds?.length ?? 0 })),
  ).map(({ subject, amount }) => ({ subject, count: amount }));
  if (rows.length <= MAX_SUBJECT_ROWS) return rows;
  const top = rows.filter((r) => r.subject !== "Khác").slice(0, MAX_SUBJECT_ROWS - 1);
  const rest = rows.filter((r) => !top.includes(r)).reduce((sum, r) => sum + r.count, 0);
  return [...top, { subject: "Khác", count: rest }];
}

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
