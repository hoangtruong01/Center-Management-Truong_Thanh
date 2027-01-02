/**
 * Menu và đường dẫn của từng vai trò (UXW-08). Mỗi mục là một đường dẫn riêng:
 * /admin, /admin/classes, /admin/schedule...
 */
import {
  ArrowLeftRight,
  Award,
  Banknote,
  BookOpen,
  Building2,
  CalendarDays,
  ChartColumn,
  CircleHelp,
  ClipboardCheck,
  ClipboardPen,
  FolderOpen,
  House,
  Inbox,
  Megaphone,
  MessageCircle,
  NotebookPen,
  Star,
  TrendingUp,
  TriangleAlert,
  Trophy,
  UserRound,
  Wrench,
  type LucideIcon,
} from "lucide-react";

export type NavRole = "admin" | "teacher" | "student" | "parent";

export interface NavItem {
  /** Đoạn cuối của đường dẫn; HOME là trang đầu của vai trò. */
  section: string;
  label: string;
  /** Tên ngắn trên thanh dưới của điện thoại. */
  shortLabel?: string;
  icon: LucideIcon;
}

export interface NavGroup {
  title?: string;
  /** Tên nhóm khi menu trái không ghi tên, dùng ở màn "Tất cả mục" và trình đọc màn hình. */
  name?: string;
  items: NavItem[];
}

interface RoleNav {
  groups: NavGroup[];
  /** Bốn mục trên thanh dưới của điện thoại, ô thứ năm luôn là "Thêm". */
  bottom: string[];
}

export const HOME = "overview";
/** Màn "Thêm" trên điện thoại: liệt kê mọi mục. */
export const ALL_ITEMS = "menu";
export const ALL_ITEMS_LABEL = "Tất cả mục";
/** Hướng dẫn sử dụng, cuối menu của mọi quyền. */
export const GUIDE = "guide";

const GUIDE_GROUP: NavGroup = {
  name: "Trợ giúp",
  items: [{ section: GUIDE, label: "Hướng dẫn", icon: CircleHelp }],
};

export const NAV: Record<NavRole, RoleNav> = {
  admin: {
    groups: [
      {
        items: [
          { section: HOME, label: "Tổng quan", icon: House },
          { section: "requests", label: "Yêu cầu cần xử lý", shortLabel: "Yêu cầu", icon: Inbox },
        ],
      },
      {
        title: "Đào tạo",
        items: [
          { section: "classes", label: "Lớp học", icon: BookOpen },
          { section: "schedule", label: "Lịch dạy học", shortLabel: "Lịch", icon: CalendarDays },
          { section: "attendance", label: "Điểm danh", icon: ClipboardCheck },
          { section: "transfers", label: "Chuyển lớp", icon: ArrowLeftRight },
          { section: "leaderboard", label: "Bảng xếp hạng", icon: Trophy },
        ],
      },
      {
        title: "Con người",
        items: [
          { section: "users", label: "Tài khoản", icon: UserRound },
          { section: "evaluations", label: "Đánh giá giáo viên", icon: Star },
        ],
      },
      {
        title: "Tài chính",
        items: [
          { section: "payments", label: "Thu học phí", shortLabel: "Học phí", icon: Banknote },
          { section: "scholarships", label: "Học bổng", icon: Award },
          { section: "finance", label: "Báo cáo tài chính", icon: ChartColumn },
        ],
      },
      {
        title: "Trung tâm",
        items: [
          { section: "branches", label: "Cơ sở", icon: Building2 },
          { section: "incidents", label: "Sự cố", icon: TriangleAlert },
          { section: "announcements", label: "Thông báo", icon: Megaphone },
          { section: "maintenance", label: "Bảo trì", icon: Wrench },
        ],
      },
      GUIDE_GROUP,
    ],
    bottom: [HOME, "requests", "schedule", "payments"],
  },
  teacher: {
    groups: [
      { items: [{ section: HOME, label: "Tổng quan", icon: House }] },
      {
        title: "Giảng dạy",
        items: [
          { section: "schedule", label: "Lịch dạy", icon: CalendarDays },
          { section: "classes", label: "Lớp học", icon: BookOpen },
          { section: "grading", label: "Chấm bài", icon: ClipboardPen },
          { section: "documents", label: "Tài liệu", icon: FolderOpen },
          { section: "leaderboard", label: "Xếp hạng", icon: Trophy },
        ],
      },
      {
        title: "Trao đổi",
        items: [
          { section: "contacts", label: "Liên hệ", icon: MessageCircle },
          { section: "ratings", label: "Đánh giá nhận được", icon: Star },
          { section: "incidents", label: "Báo sự cố", icon: TriangleAlert },
        ],
      },
      GUIDE_GROUP,
    ],
    bottom: [HOME, "schedule", "classes", "grading"],
  },
  student: {
    groups: [
      { items: [{ section: HOME, label: "Tổng quan", icon: House }] },
      {
        title: "Học tập",
        items: [
          { section: "schedule", label: "Lịch học", icon: CalendarDays },
          { section: "assignments", label: "Bài tập", icon: NotebookPen },
          { section: "grades", label: "Điểm số", icon: ClipboardCheck },
          { section: "progress", label: "Tiến độ", icon: TrendingUp },
          { section: "documents", label: "Tài liệu", icon: FolderOpen },
          { section: "leaderboard", label: "Bảng xếp hạng", icon: Trophy },
        ],
      },
      {
        title: "Khác",
        items: [
          { section: "payments", label: "Học phí", icon: Banknote },
          { section: "contacts", label: "Liên hệ", icon: MessageCircle },
          { section: "evaluations", label: "Đánh giá giáo viên", icon: Star },
          { section: "incidents", label: "Báo sự cố", icon: TriangleAlert },
        ],
      },
      GUIDE_GROUP,
    ],
    bottom: [HOME, "schedule", "assignments", "grades"],
  },
  parent: {
    groups: [
      { items: [{ section: HOME, label: "Tổng quan", icon: House }] },
      {
        title: "Việc học của con",
        items: [
          { section: "schedule", label: "Lịch học", icon: CalendarDays },
          { section: "progress", label: "Tiến độ", icon: TrendingUp },
        ],
      },
      {
        title: "Khác",
        items: [
          { section: "payments", label: "Học phí", icon: Banknote },
          { section: "contacts", label: "Liên hệ giáo viên", icon: MessageCircle },
          { section: "incidents", label: "Báo sự cố", icon: TriangleAlert },
        ],
      },
      GUIDE_GROUP,
    ],
    bottom: [HOME, "schedule", "progress", "payments"],
  },
};

export const itemsOf = (role: NavRole) => NAV[role].groups.flatMap((group) => group.items);

export const pathOf = (role: NavRole, section: string) =>
  section === HOME ? `/${role}` : `/${role}/${section}`;

export const labelOf = (role: NavRole, section: string) =>
  section === ALL_ITEMS
    ? ALL_ITEMS_LABEL
    : (itemsOf(role).find((item) => item.section === section)?.label ?? "");

/** Tiêu đề trên thẻ trình duyệt. */
export const pageTitle = (role: NavRole, section: string) =>
  `${labelOf(role, section)} · Trường Thành Education`;
