import { View } from "react-native";
import { styles } from "@/components/schedule/styles";

/** Dot under a day of the week strip that has lessons (the selected cell is light blue). */
export default function LessonDot({ selected, today }: { selected: boolean; today: boolean }) {
  return (
    <View
      style={[styles.sessionDot, { backgroundColor: selected || today ? "#3B82F6" : "#10B981" }]}
    />
  );
}
