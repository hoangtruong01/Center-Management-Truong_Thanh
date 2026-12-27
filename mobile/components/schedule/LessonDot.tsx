import { View } from "react-native";
import { styles } from "@/components/schedule/styles";
import { colors } from "@/lib/theme/colors";

/** Dot under a day of the week strip that has lessons (the selected cell is light blue). */
export default function LessonDot({ selected, today }: { selected: boolean; today: boolean }) {
  return (
    <View
      style={[styles.sessionDot, { backgroundColor: selected || today ? colors.brand : colors.muted }]}
    />
  );
}
