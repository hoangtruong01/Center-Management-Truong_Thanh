import type { Metadata } from "next";
import { ALL_ITEMS, HOME, itemsOf, pageTitle } from "@/lib/navigation";

type Props = { params: Promise<{ section?: string[] }> };

/** Hai mục có trang riêng trong thư mục này. */
const OWN_PAGE = ["requests", "payments"];

/** Đường dẫn ngoài danh sách này là trang 404. */
export const dynamicParams = false;

export function generateStaticParams() {
  return [...itemsOf("admin").map((item) => item.section), ALL_ITEMS]
    .filter((section) => !OWN_PAGE.includes(section))
    .map((section) => ({ section: section === HOME ? [] : [section] }));
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { section } = await params;
  return { title: pageTitle("admin", section?.[0] ?? HOME) };
}

/** Nội dung nằm ở layout.tsx: chuyển mục không phải tải lại dữ liệu chung. */
export default function AdminSectionPage() {
  return null;
}
