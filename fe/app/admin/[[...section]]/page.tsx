import { sectionMetadata, sectionParams } from "@/lib/section-page";

/** Đường dẫn ngoài danh sách này là trang 404. */
export const dynamicParams = false;
export const generateStaticParams = () =>
  sectionParams("admin", ["requests", "payments", "scholarships", "announcements", "maintenance"]);
export const generateMetadata = sectionMetadata("admin");

/** Nội dung nằm ở layout.tsx: chuyển mục không phải tải lại dữ liệu chung. */
export default function AdminSectionPage() {
  return null;
}
