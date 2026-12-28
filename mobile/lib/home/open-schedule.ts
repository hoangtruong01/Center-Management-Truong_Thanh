import { router } from "expo-router";
import { localDateKey } from "@/lib/schedule/cancelled-slots";

/** The schedule on that day. `at` makes the same day open again after the user has moved away. */
export const openSchedule = (day: Date) =>
  router.push({ pathname: "/(tabs)/schedule", params: { date: localDateKey(day), at: String(Date.now()) } });
