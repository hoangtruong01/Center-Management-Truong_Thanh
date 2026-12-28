import { useEffect } from "react";
import { router, useLocalSearchParams } from "expo-router";

/** A notification opens "/(tabs)/schedule?leaveRequestId=<id>": that request comes up over the timetable. */
export function useOpenLeave() {
  const { leaveRequestId: id } = useLocalSearchParams<{ leaveRequestId?: string }>();
  useEffect(() => {
    if (!id) return;
    // Cleared first: the same notification can be tapped again
    router.setParams({ leaveRequestId: undefined });
    if (/^[a-f0-9]{24}$/i.test(id)) router.push({ pathname: "/leave/[id]", params: { id } });
  }, [id]);
}
