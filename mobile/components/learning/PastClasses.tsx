import { useEffect } from "react";
import { router } from "expo-router";
import { Ionicons } from "@expo/vector-icons";
import { HomeCard, HomeRow } from "@/components/home/HomeCard";
import { SubjectTile } from "@/components/ui/icons";
import { useLoad } from "@/lib/home/use-load";
import { fetchPastClasses } from "@/lib/learning/api";
import { periodText } from "@/lib/learning/status";
import { colors } from "@/lib/theme/colors";

/** "Lớp đã học": classes the student has left. Nothing when there are none, or the server cannot say. */
export function PastClasses({ studentId, version = 0 }: { studentId?: string; version?: number }) {
  const { data, failed, reload } = useLoad(studentId, () => fetchPastClasses(studentId as string));
  useEffect(() => {
    if (version) void reload();
  }, [version, reload]);
  if (!studentId || (!failed && !data?.length)) return null;
  return (
    <HomeCard title="Lớp đã học" failed={failed && !data} onRetry={reload}>
      {data?.map((c) => (
        <HomeRow
          key={c.enrollmentId}
          lead={<SubjectTile subject={c.subject ?? ""} />}
          title={c.className}
          detail={periodText(c)}
          end={<Ionicons name="chevron-forward" size={20} color={colors.muted} />}
          onPress={() => router.push({ pathname: "/learning/[id]", params: { id: c.enrollmentId, student: studentId } })}
        />
      ))}
    </HomeCard>
  );
}
