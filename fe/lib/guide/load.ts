import type { Guide, GuideTopic } from "@/lib/guide/types";
import type { NavRole } from "@/lib/navigation";

/** Mỗi quyền một tệp, chỉ tải khi mở hướng dẫn. */
const LOADERS: Record<NavRole, () => Promise<GuideTopic[]>> = {
  admin: () => import("@/lib/guide/content/admin").then((m) => m.default),
  teacher: () => import("@/lib/guide/content/teacher").then((m) => m.default),
  student: () => import("@/lib/guide/content/student").then((m) => m.default),
  parent: () => import("@/lib/guide/content/parent").then((m) => m.default),
};

/** Hàm cố định theo quyền, dùng được với useLoad. */
export const guideLoader = (role: NavRole) => LOADERS[role];

export const guidesOf = (topics: GuideTopic[]): Guide[] => topics.flatMap((topic) => topic.guides);
