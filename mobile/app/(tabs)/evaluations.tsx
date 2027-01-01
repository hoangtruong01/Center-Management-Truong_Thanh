import { Evaluations } from "@/components/evaluations/Evaluations";
import { useAuthStore } from "@/lib/stores/auth-store";

export default function EvaluationsScreen() {
  const role = useAuthStore((s) => s.user?.role);
  return <Evaluations view={role === "teacher" ? "teacher" : "student"} />;
}
