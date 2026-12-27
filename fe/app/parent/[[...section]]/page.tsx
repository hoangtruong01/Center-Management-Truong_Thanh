import { sectionMetadata, sectionParams } from "@/lib/section-page";

/** Đường dẫn ngoài danh sách này là trang 404. */
export const dynamicParams = false;
export const generateStaticParams = () => sectionParams("parent");
export const generateMetadata = sectionMetadata("parent");

/** Nội dung nằm ở layout.tsx: chuyển mục không phải tải lại dữ liệu chung. */
export default function ParentSectionPage() {
  return null;
}
