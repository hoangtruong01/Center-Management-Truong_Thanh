/** A student as GET /classes/:id and GET /users return it */
export interface ClassStudent {
  _id: string;
  fullName?: string;
  name?: string;
  /** Staff only: students and parents get the name only */
  email?: string;
}

/** Students in the answer of GET /classes/:id; null when it has none filled in. */
export function studentsOf(data: {
  studentIds?: unknown;
  students?: unknown;
}): ClassStudent[] | null {
  const { studentIds, students } = data;
  if (Array.isArray(studentIds) && studentIds.length > 0 && typeof studentIds[0] === "object") {
    return studentIds as ClassStudent[];
  }
  return Array.isArray(students) ? (students as ClassStudent[]) : null;
}

/** Search by name or email */
export function matchStudent(student: ClassStudent, search: string): boolean {
  if (!search.trim()) return true;
  const q = search.toLowerCase();
  return (
    (student.fullName || student.name || "").toLowerCase().includes(q) ||
    (student.email || "").toLowerCase().includes(q)
  );
}
