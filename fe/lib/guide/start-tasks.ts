import api from "@/lib/api";

/** 6 việc để trung tâm bắt đầu chạy, đúng thứ tự cần làm. */
export const START_TASKS = [
  { title: "Thêm cơ sở", section: "branches" },
  { title: "Tạo tài khoản giáo viên", section: "users" },
  { title: "Tạo lớp và lịch học", section: "classes" },
  { title: "Thêm học sinh, liên kết phụ huynh", section: "users" },
  { title: "Xếp học sinh vào lớp", section: "classes" },
  { title: "Tạo khoản thu đầu tiên", section: "payments" },
];

interface Page<T> {
  items: T[];
  total: number;
}

/** Đủ để biết đã có dữ liệu hay chưa; giới hạn của BE cho một trang. */
const SAMPLE = 200;

const page = <T>(path: string, query: Record<string, string | number>) =>
  api.get<Page<T>>(path, { params: { page: 1, limit: 1, ...query } }).then(({ data }) => data);

/** Việc nào đã có dữ liệu thật, theo thứ tự của START_TASKS. Một lượt tải hỏng thì hỏng cả. */
export async function loadStartProgress(): Promise<boolean[]> {
  const [branches, teachers, parents, classes, charges] = await Promise.all([
    api.get<unknown[]>("/branches").then(({ data }) => data),
    page("/users", { role: "teacher" }),
    page<{ childrenIds?: string[]; childEmail?: string }>("/users", { role: "parent", limit: SAMPLE }),
    page<{ schedule?: unknown[]; studentCount: number }>("/classes", { limit: SAMPLE }),
    page("/payment-requests/class", { includeCancelled: "true" }),
  ]);
  return [
    branches.length > 0,
    teachers.total > 0,
    classes.items.some((c) => !!c.schedule?.length),
    parents.items.some((p) => !!p.childrenIds?.length || !!p.childEmail),
    classes.items.some((c) => c.studentCount > 0),
    charges.total > 0,
  ];
}
