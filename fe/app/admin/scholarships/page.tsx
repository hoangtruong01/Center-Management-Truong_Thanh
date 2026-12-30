import ScholarshipsView from "@/components/admin/scholarships/scholarships-view";
import { pageTitle } from "@/lib/navigation";

export const metadata = { title: pageTitle("admin", "scholarships") };

export default function AdminScholarshipsPage() {
  return <ScholarshipsView />;
}
