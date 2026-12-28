import { StyleSheet, Text, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { MARK_TEXT, type DayMark, type weekMarks } from "@/lib/home/today";
import { colors, tones, type Tone } from "@/lib/theme/colors";

const LOOK: Record<DayMark, { tone: Tone; icon?: keyof typeof Ionicons.glyphMap }> = {
  present: { tone: "green", icon: "checkmark" },
  late: { tone: "amber", icon: "time-outline" },
  absent: { tone: "red", icon: "close" },
  excused: { tone: "violet", icon: "document-text-outline" },
  today: { tone: "brand", icon: "time-outline" },
  none: { tone: "gray" },
};

/** Monday to Sunday, with one line that says it in words. */
export const WeekDays = ({ days, text }: ReturnType<typeof weekMarks>) => (
  <View>
    <View style={styles.week}>
      {days.map(({ name, mark }) => {
        const { tone, icon } = LOOK[mark];
        return (
          <View key={name} style={styles.day} accessible accessibilityLabel={`${name}: ${MARK_TEXT[mark]}`}>
            <View style={[styles.mark, { backgroundColor: tones[tone].soft }]}>
              {icon && <Ionicons name={icon} size={18} color={tones[tone].color} />}
            </View>
            <Text style={styles.name}>{name}</Text>
          </View>
        );
      })}
    </View>
    <Text style={styles.text}>{text}</Text>
  </View>
);

const styles = StyleSheet.create({
  week: { flexDirection: "row", justifyContent: "space-between" },
  day: { alignItems: "center", gap: 4 },
  mark: { width: 36, height: 36, borderRadius: 12, alignItems: "center", justifyContent: "center" },
  name: { fontSize: 12, fontWeight: "600", color: colors.muted },
  text: { marginTop: 10, fontSize: 13, lineHeight: 19, color: colors.muted },
});
