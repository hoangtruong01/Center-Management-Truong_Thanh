import MaintenanceView from "@/components/admin/maintenance/maintenance-view";
import { pageTitle } from "@/lib/navigation";

export const metadata = { title: pageTitle("admin", "maintenance") };

export default function AdminMaintenancePage() {
  return <MaintenanceView />;
}
