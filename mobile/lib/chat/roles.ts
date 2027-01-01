import { colors } from "@/lib/theme/colors";

export const getRoleLabel = (role: string) => {
  switch (role) {
    case "teacher":
      return "Giáo viên";
    case "student":
      return "Học sinh";
    case "parent":
      return "Phụ huynh";
    case "admin":
      return "Quản trị viên";
    default:
      return role;
  }
};

export const getRoleColor = (role: string): string => {
  switch (role) {
    case "teacher":
      return colors.green;
    case "student":
      return colors.brandDark;
    case "parent":
      return colors.amber;
    case "admin":
      return colors.violet;
    default:
      return colors.muted;
  }
};
