import AnnouncementsView from "@/components/admin/announcements/announcements-view";
import { pageTitle } from "@/lib/navigation";

export const metadata = { title: pageTitle("admin", "announcements") };

export default function AdminAnnouncementsPage() {
  return <AnnouncementsView />;
}
