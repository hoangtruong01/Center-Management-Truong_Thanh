import api from "@/lib/api";

/** Giới hạn do BE quyết định (ACC-01), web chỉ báo trước để admin khỏi thử. */
export const MAX_CHILDREN_PER_PARENT = 10;
export const MAX_PARENTS_PER_CHILD = 4;

export interface StudentBrief {
  _id: string;
  name: string;
  email?: string;
  studentCode?: string;
  avatarUrl?: string;
  archivedAt?: string | null;
}

export interface LinkedChild extends StudentBrief {
  /** admin: gán bằng tay; email: khớp ô "Email con" trong hồ sơ phụ huynh. */
  linkSource?: "admin" | "email";
}

export interface ParentBrief {
  _id: string;
  childEmail?: string;
  childrenIds?: string[];
}

interface ClassBrief {
  name: string;
  studentIds?: Array<string | { _id: string }>;
}

export async function fetchLinkedChildren(parentId: string): Promise<LinkedChild[]> {
  return (await api.get<LinkedChild[]>(`/users/parent/${parentId}/children`)).data;
}

/** Trả về danh sách con sau khi đổi. BE tự báo cho phụ huynh khi có con mới. */
export async function linkChild(parentId: string, childId: string): Promise<LinkedChild[]> {
  return (await api.post<LinkedChild[]>(`/users/${parentId}/children/${childId}`)).data;
}

export async function unlinkChild(parentId: string, childId: string): Promise<LinkedChild[]> {
  return (await api.delete<LinkedChild[]>(`/users/${parentId}/children/${childId}`)).data;
}

export async function fetchArchivedStudents(): Promise<StudentBrief[]> {
  const params = { role: "student", archivedOnly: "true" };
  return (await api.get<StudentBrief[]>("/users", { params })).data;
}

/** So không phân biệt hoa thường và dấu: gõ "nguyen an" ra "Nguyễn Ân". */
const plain = (text: string) =>
  text
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/đ/gi, "d")
    .toLowerCase()
    .replace(/\s+/g, " ")
    .trim();

export function searchStudents(students: StudentBrief[], q: string): StudentBrief[] {
  const text = plain(q);
  return students.filter((s) => plain(s.name).includes(text) || plain(s.studentCode ?? "").includes(text));
}

const sameEmail = (a?: string, b?: string) =>
  !!a && !!b && a.trim().toLowerCase() === b.trim().toLowerCase();

export const isLinkedByEmail = (parent: ParentBrief, student: StudentBrief) =>
  sameEmail(parent.childEmail, student.email);

/** Số phụ huynh khác đang liên kết với học sinh, tính cả liên kết theo email. */
export const countOtherParents = (parents: ParentBrief[], parentId: string, student: StudentBrief) =>
  parents.filter(
    (p) =>
      p._id !== parentId &&
      (p.childrenIds?.includes(student._id) || isLinkedByEmail(p, student)),
  ).length;

/** "Toán 9A, Văn 6B" hoặc "Chưa có lớp". */
export function classNamesOf(classes: ClassBrief[], studentId: string): string {
  const names = classes
    .filter((c) => c.studentIds?.some((s) => (typeof s === "string" ? s : s?._id) === studentId))
    .map((c) => c.name);
  return names.join(", ") || "Chưa có lớp";
}
