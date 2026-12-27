import RequestsView from "@/components/admin/requests/requests-view";
import { pageTitle } from "@/lib/navigation";

export const metadata = { title: pageTitle("admin", "requests") };

export default function AdminRequestsPage() {
  return <RequestsView />;
}
