import { pageTitle } from "@/lib/navigation";

export const metadata = { title: pageTitle("admin", "payments") };

export default function AdminPaymentsLayout({ children }: { children: React.ReactNode }) {
  return children;
}
