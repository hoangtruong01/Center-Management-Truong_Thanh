import { Redirect } from "expo-router";
import { ParentHome } from "@/components/home/ParentHome";
import { StudentHome } from "@/components/home/StudentHome";
import { TeacherHome } from "@/components/home/TeacherHome";
import { useAuthStore } from "@/lib/stores";

/** Home, one screen for each role. The admin's is the "Quản lý" tab. */
export default function HomeScreen() {
  const role = useAuthStore((s) => s.user?.role);
  if (role === "admin") return <Redirect href="/(tabs)/admin" />;
  if (role === "teacher") return <TeacherHome />;
  return role === "parent" ? <ParentHome /> : <StudentHome />;
}
