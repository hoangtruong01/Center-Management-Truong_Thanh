import { MyIncidents } from "@/components/incidents/MyIncidents";
import { useMyIncidents } from "@/lib/incidents/use-my-incidents";
import { goBack } from "@/lib/navigation/go-back";

export default function IncidentsReportScreen() {
  const data = useMyIncidents(true);
  return <MyIncidents data={data} onBack={() => goBack()} isScreen />;
}
