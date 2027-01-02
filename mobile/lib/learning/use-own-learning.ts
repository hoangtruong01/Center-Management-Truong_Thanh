import { useEffect } from "react";
import { useLoad } from "@/lib/home/use-load";
import { fetchLearning } from "./api";
import { learningNow, type LearningNow } from "./status";

/**
 * Status of the signed-in student. Asked for only when the student is in no
 * class: everybody in a class is learning. `version` changes on a pull down.
 */
export function useOwnLearning(userId: string | undefined, noClass: boolean, version: number): LearningNow {
  const { data, reload } = useLoad(noClass ? userId : undefined, () => fetchLearning(userId as string));
  useEffect(() => {
    if (version) void reload();
  }, [version, reload]);
  return learningNow(data);
}
