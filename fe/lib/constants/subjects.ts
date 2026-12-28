import {
  Atom,
  BookOpen,
  Feather,
  FlaskConical,
  Globe,
  Landmark,
  Languages,
  Leaf,
  Sigma,
  type LucideIcon,
} from "lucide-react";
import { plain } from "@/lib/text";

// Danh sách các môn học phổ biến
export const SUBJECTS = {
  // Môn chính
  Math: "Toán",
  Literature: "Ngữ văn",
  English: "Tiếng Anh",
  Physics: "Vật lý",
  Chemistry: "Hóa học",
  Biology: "Sinh học",
  History: "Lịch sử",
  Geography: "Địa lý",
  Civics: "Giáo dục công dân",

  // Ngoại ngữ khác
  French: "Tiếng Pháp",
  Chinese: "Tiếng Trung",
  Japanese: "Tiếng Nhật",
  Korean: "Tiếng Hàn",

  // Môn năng khiếu
  Music: "Âm nhạc",
  Art: "Mỹ thuật",
  PE: "Thể dục",

  // Tin học
  IT: "Tin học",
  Programming: "Lập trình",

  // Khác
  Science: "Khoa học tự nhiên",
  SocialScience: "Khoa học xã hội",
  Other: "Khác",
} as const;

// Danh sách môn học dạng array
export const SUBJECT_LIST = Object.values(SUBJECTS);

// Group môn học theo nhóm
export const SUBJECT_GROUPS = {
  "Môn chính": [SUBJECTS.Math, SUBJECTS.Literature, SUBJECTS.English],
  "Khoa học tự nhiên": [SUBJECTS.Physics, SUBJECTS.Chemistry, SUBJECTS.Biology],
  "Khoa học xã hội": [SUBJECTS.History, SUBJECTS.Geography, SUBJECTS.Civics],
  "Ngoại ngữ": [
    SUBJECTS.French,
    SUBJECTS.Chinese,
    SUBJECTS.Japanese,
    SUBJECTS.Korean,
  ],
  "Năng khiếu": [SUBJECTS.Music, SUBJECTS.Art, SUBJECTS.PE],
  "Công nghệ": [SUBJECTS.IT, SUBJECTS.Programming],
  Khác: [SUBJECTS.Science, SUBJECTS.SocialScience, SUBJECTS.Other],
};

interface SubjectLook {
  icon: LucideIcon;
  /** Icon chỉ có nét thì không tô mảng nhạt. */
  flat?: boolean;
  /** Chữ và icon; cũng dùng làm nền đậm với chữ trắng. */
  color: string;
  soft: string;
}

/**
 * Icon và màu từng môn, web và app giống nhau (docs/backlog/08-giao-dien-2027.md).
 * Tìm theo tên đã bỏ dấu nên nhận cả "Tiếng Anh", "Anh văn", "Lý 10". "Địa lý" phải đứng trước "Vật lý".
 */
const SUBJECT_LOOKS: [RegExp, SubjectLook][] = [
  [/\b(toan|math)/, { icon: Sigma, flat: true, color: "#1d4ed8", soft: "#e4ecff" }],
  [/\b(anh|english|ielts|toeic)\b/, { icon: Languages, flat: true, color: "#047857", soft: "#ddf6ec" }],
  [/\b(dia|geography)\b/, { icon: Globe, color: "#0f766e", soft: "#dbf5f1" }],
  [/\b(ly|physics)\b/, { icon: Atom, color: "#6d28d9", soft: "#f0e9ff" }],
  [/\b(hoa|chemistry)\b/, { icon: FlaskConical, color: "#b45309", soft: "#fff4e3" }],
  [/(?<!hoc )\b(sinh|biology)\b/, { icon: Leaf, color: "#be185d", soft: "#ffe6f0" }],
  [/\b(van|literature)\b/, { icon: Feather, color: "#4338ca", soft: "#e8e8ff" }],
  [/\b(su|history)\b/, { icon: Landmark, color: "#c2410c", soft: "#fff0e8" }],
];

const OTHER_SUBJECT: SubjectLook = { icon: BookOpen, color: "#454e62", soft: "#e9edf4" };

/** undefined khi không phải một trong tám môn có màu riêng. */
export const findSubjectLook = (name: string): SubjectLook | undefined => {
  const text = plain(name);
  return SUBJECT_LOOKS.find(([pattern]) => pattern.test(text))?.[1];
};

export const subjectLook = (name: string): SubjectLook => findSubjectLook(name) ?? OTHER_SUBJECT;

const CHART_COLORS = ["#ff9000", "#0090e4", "#64748b", "#a16207", "#9d174d", "#4d7c0f"];

/** Màu phần của môn trong biểu đồ; môn không có màu riêng thì lấy lần lượt theo thứ tự. */
export const subjectChartColor = (name: string, index: number): string =>
  findSubjectLook(name)?.color ?? CHART_COLORS[index % CHART_COLORS.length];
