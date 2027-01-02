/** Announcements the centre sends (NTF-20): what the admin writes, who gets it, how it is said. */
import api from "@/lib/api";
import { hasErrorCode } from "@/lib/errors";

export type Role = "teacher" | "student" | "parent";
export type Scope = "all" | "branch" | "class";

interface Named {
  id: string;
  name?: string | null;
}

export interface Announcement {
  id: string;
  title: string;
  body: string;
  roles: Role[];
  scope: Scope;
  branch: Named | null;
  class: Named | null;
  sentAt: string;
  sentBy: Named | null;
  recipientCount: number;
  readCount: number;
  recalledAt: string | null;
}

export interface Audience {
  total: number;
  teachers: number;
  students: number;
  parents: number;
}

export const TITLE_MAX = 100;
export const BODY_MAX = 1000;
export const PAGE = 20;

export const ROLES: { key: Role; label: string }[] = [
  { key: "teacher", label: "Giáo viên" },
  { key: "student", label: "Học sinh" },
  { key: "parent", label: "Phụ huynh" },
];
export const SCOPES: { key: Scope; label: string }[] = [
  { key: "all", label: "Toàn trung tâm" },
  { key: "branch", label: "Một cơ sở" },
  { key: "class", label: "Một lớp" },
];

export interface Draft {
  title: string;
  body: string;
  roles: Role[];
  scope: Scope;
  branchId: string;
  classId: string;
}
export const NEW_DRAFT: Draft = { title: "", body: "", roles: ["teacher", "student", "parent"], scope: "all", branchId: "", classId: "" };

/** Left for the admin to fill in: not sent while one is still there. */
const GAP = "__";
export const TEMPLATES: { key: string; label: string; title: string; body: string }[] = [
  {
    key: "holiday",
    label: "Nghỉ lễ",
    title: `Nghỉ học ngày ${GAP}/${GAP}`,
    body: `Trung tâm nghỉ ngày ${GAP}/${GAP}. Các lớp học lại từ ngày ${GAP}/${GAP}.\nLịch học bù sẽ được báo riêng cho từng lớp.`,
  },
  {
    key: "maintenance",
    label: "Báo trước bảo trì",
    title: `Hệ thống bảo trì tối ${GAP}/${GAP}`,
    body: `Web và app tạm dừng từ ${GAP}:${GAP} đến ${GAP}:${GAP} ngày ${GAP}/${GAP}. Lịch học tại lớp không thay đổi.`,
  },
  { key: "own", label: "Tự soạn", title: "", body: "" },
];

/** The template still as it is (or nothing written yet): may be replaced without asking. */
export const templateOf = ({ title, body }: Pick<Draft, "title" | "body">) =>
  TEMPLATES.find((t) => t.title === title.trim() && t.body === body.trim());

const MSG_GAP = `Điền ngày, giờ vào chỗ còn để trống "${GAP}"`;

export function wrongOf(d: Draft): { title?: string; body?: string; roles?: string; target?: string } {
  const wrong: ReturnType<typeof wrongOf> = {};
  if (!d.title.trim()) wrong.title = "Nhập tiêu đề";
  else if (d.title.includes(GAP)) wrong.title = MSG_GAP;
  if (!d.body.trim()) wrong.body = "Nhập nội dung";
  else if (d.body.includes(GAP)) wrong.body = MSG_GAP;
  if (!d.roles.length) wrong.roles = "Chọn ít nhất một nhóm người nhận";
  if (d.scope === "branch" && !d.branchId) wrong.target = "Chọn cơ sở";
  if (d.scope === "class" && !d.classId) wrong.target = "Chọn lớp";
  return wrong;
}

type Target = Pick<Draft, "roles" | "scope" | "branchId" | "classId">;

/** null: not chosen yet, nobody to count. */
export const targetOf = ({ roles, scope, branchId, classId }: Target) => {
  if (!roles.length || (scope === "branch" && !branchId) || (scope === "class" && !classId)) return null;
  return {
    roles: ROLES.map((r) => r.key).filter((r) => roles.includes(r)),
    scope,
    ...(scope === "branch" && { branchId }),
    ...(scope === "class" && { classId }),
  };
};

/** "6 giáo viên, 42 học sinh, 38 phụ huynh" */
export const audienceText = (a: Audience): string =>
  [
    [a.teachers, "giáo viên"],
    [a.students, "học sinh"],
    [a.parents, "phụ huynh"],
  ]
    .filter(([n]) => n)
    .map(([n, who]) => `${n} ${who}`)
    .join(", ");

/** "Tất cả · Toàn trung tâm", "Phụ huynh · Cơ sở 1" */
export function sentToText(a: Pick<Announcement, "roles" | "scope" | "branch" | "class">): string {
  const who = ROLES.every((r) => a.roles.includes(r.key))
    ? "Tất cả"
    : ROLES.filter((r) => a.roles.includes(r.key)).map((r) => r.label).join(", ");
  const where = a.scope === "branch" ? (a.branch?.name ?? "Một cơ sở") : a.scope === "class" ? (a.class?.name ?? "Một lớp") : "Toàn trung tâm";
  return `${who} · ${where}`;
}

export const readText = (a: Pick<Announcement, "readCount" | "recipientCount">) => `${a.readCount}/${a.recipientCount} đã đọc`;

const hex = (n: number) => Array.from({ length: n }, () => Math.floor(Math.random() * 16).toString(16)).join("");
/** uuid v4 */
const newId = () => `${hex(8)}-${hex(4)}-4${hex(3)}-${"89ab"[Math.floor(Math.random() * 4)]}${hex(3)}-${hex(12)}`;

const PATH = "/admin/announcements";
let attempt: { content: string; requestId: string } | null = null;

/**
 * The same text to the same people, sent again after a failure, has the same
 * id: the server completes the first sending and nobody gets it twice.
 */
export async function sendAnnouncement(d: Draft): Promise<{ id: string; recipientCount: number }> {
  const body = { title: d.title.trim(), body: d.body.trim(), ...targetOf(d) };
  const content = JSON.stringify(body);
  if (attempt?.content !== content) attempt = { content, requestId: newId() };
  try {
    const { data } = await api.post(PATH, { requestId: attempt.requestId, ...body });
    attempt = null;
    return data;
  } catch (error) {
    // This id belongs to another announcement: never accepted again for this text
    if (hasErrorCode(error, "REQUEST_ID_REUSED")) attempt = null;
    throw error;
  }
}

export const hasNobody = (error: unknown): boolean => hasErrorCode(error, "NO_RECIPIENTS");

export const countAudience = async (target: NonNullable<ReturnType<typeof targetOf>>): Promise<Audience> =>
  (await api.get(`${PATH}/audience`, { params: { ...target, roles: target.roles.join(",") } })).data;

export async function fetchAnnouncements(q: string, cursor?: string): Promise<{ items: Announcement[]; nextCursor: string | null }> {
  const { data } = await api.get(PATH, { params: { limit: PAGE, ...(q && { q }), ...(cursor && { cursor }) } });
  return { items: Array.isArray(data?.items) ? data.items : [], nextCursor: data?.nextCursor || null };
}
export const fetchAnnouncement = async (id: string): Promise<Announcement> => (await api.get(`${PATH}/${id}`)).data;
export const recallAnnouncement = async (id: string): Promise<Partial<Announcement>> => (await api.post(`${PATH}/${id}/recall`)).data ?? {};
