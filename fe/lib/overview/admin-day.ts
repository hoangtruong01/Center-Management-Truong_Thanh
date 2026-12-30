/** Dải "Số lớp học theo ca" và thẻ "Lớp gần đầy" của quản trị. Cùng quy tắc với mobile/lib/home/admin.ts. */
import { Building2 } from "lucide-react";
import type { DayLesson, StripGroup } from "@/lib/overview/today";
import { givenName, MAX_ROWS, remaining, startText } from "@/lib/overview/today";
import type { Class } from "@/lib/stores/classes-store";

const BRANCH_COLORS = ["#0052d9", "#0f766e", "#6d28d9", "#b45309"];
const NEARLY_FULL = 0.8;
const MAX_CLASSES = 3;

/** API trả cơ sở của lớp khi thì mã, khi thì cả thông tin cơ sở. */
const branchIdOf = ({ branch, branchId }: Class): string | undefined =>
  branch?._id ?? (typeof branchId === "string" ? branchId : branchId?._id);

/** Gộp các lớp vào học cùng giờ thành một ca. Buổi nghỉ không tính. */
export function shiftsOf(lessons: readonly DayLesson[], look: DayLesson["look"]): DayLesson[] {
  const byStart = new Map<number, DayLesson[]>();
  for (const lesson of lessons) {
    if (!lesson.off) byStart.set(lesson.from, [...(byStart.get(lesson.from) ?? []), lesson]);
  }
  return [...byStart].map(([from, list]) => ({
    key: String(from),
    name: `${list.length} lớp`,
    subject: "",
    from,
    to: Math.max(...list.map(({ to }) => to)),
    room: "",
    off: false,
    look,
  }));
}

/** Mỗi cơ sở một nhóm. Nhiều cơ sở hơn số hàng thì bỏ cơ sở hôm nay không có lớp. */
export function branchShifts(
  lessons: readonly (DayLesson & { classId: string })[],
  classes: readonly Class[],
  branches: readonly { _id: string; name: string }[],
): StripGroup[] {
  const known = new Set(branches.map(({ _id }) => _id));
  const branchOfClass = new Map(classes.map((c) => [c._id, branchIdOf(c)]));
  const placeOf = (classId: string) => {
    const id = branchOfClass.get(classId);
    return id && known.has(id) ? id : "";
  };
  const used = new Set(classes.filter((c) => c.status === "active").map((c) => placeOf(c._id)));

  const all = [...branches, { _id: "", name: "Chưa gắn cơ sở" }]
    .map(({ _id, name }, index) => ({
      name,
      isUsed: used.has(_id),
      lessons: shiftsOf(
        lessons.filter(({ classId }) => placeOf(classId) === _id),
        { icon: Building2, color: BRANCH_COLORS[index % BRANCH_COLORS.length] },
      ),
    }))
    .filter((group) => group.isUsed || group.lessons.length > 0);
  const shown = all.length > MAX_ROWS ? all.filter((group) => group.lessons.length > 0) : all;
  return shown.map((group) => ({
    name: all.length > 1 ? group.name : undefined,
    lessons: group.lessons,
  }));
}

/** Dòng dưới tiêu đề dải: "4 lớp lúc 19:15". */
export function nextShiftLine(lessons: readonly DayLesson[], now: number): string {
  const left = remaining(lessons, now);
  const later = left.filter(({ from }) => from > now);
  if (later.length) {
    const from = Math.min(...later.map((lesson) => lesson.from));
    return `${later.filter((lesson) => lesson.from === from).length} lớp ${startText(from, now)}`;
  }
  return left.length ? `${left.length} lớp đang học` : "Đã hết lớp hôm nay";
}

/** `waiting` là null khi chưa tải xong hoặc tải lỗi. */
export function adminGreeting(fullName: string | undefined, waiting: number | null): string {
  if (waiting === null) {
    // Tài khoản đặt theo chức vụ ("Quản trị viên") thì không có tên để gọi
    const name = /^(quản trị|admin)/i.test(fullName ?? "") ? "" : givenName(fullName);
    return `Chào ${name || "bạn"}`;
  }
  return waiting ? `Còn ${waiting} việc cần xử lý` : "Không có việc nào đang chờ";
}

export interface FullClass {
  cls: Class;
  count: number;
}

/** Lớp đang mở đã có từ 80% sĩ số, đầy nhất trước. Lớp không đặt sĩ số tối đa thì bỏ qua. */
export const nearlyFull = (classes: readonly Class[]): FullClass[] =>
  classes
    .map((cls) => ({ cls, count: cls.studentIds?.length ?? 0 }))
    .filter(
      ({ cls, count }) =>
        cls.status === "active" && cls.maxStudents > 0 && count / cls.maxStudents >= NEARLY_FULL,
    )
    .sort((a, b) => b.count / b.cls.maxStudents - a.count / a.cls.maxStudents)
    .slice(0, MAX_CLASSES);
