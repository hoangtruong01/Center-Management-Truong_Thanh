import { StyleSheet, Text, View } from "react-native";
import { router } from "expo-router";
import { PressScale } from "@/components/ui/PressScale";
import type { LeaveLesson } from "@/lib/leave/api";
import { lessonText } from "@/lib/leave/text";
import { colors } from "@/lib/theme/colors";

/** "Xin nghỉ" and "Xem đơn" under a lesson of the learner's timetable. */
export function LessonLeave({ lesson, studentId }: { lesson: LeaveLesson | undefined; studentId?: string }) {
  if (!lesson || (!lesson.canRequest && !lesson.leave)) return null;
  const { leave } = lesson;
  const about = `${lesson.className}, ${lessonText(lesson.startTime)}`;
  return (
    <View style={styles.row}>
      {leave && (
        <LeaveButton
          text="Xem đơn"
          label={`Xem đơn xin nghỉ ${about}`}
          onPress={() => router.push({ pathname: "/leave/[id]", params: { id: leave.requestId } })}
        />
      )}
      {lesson.canRequest && (
        <LeaveButton
          text={leave ? "Xin nghỉ lại" : "Xin nghỉ"}
          label={`Xin nghỉ ${about}`}
          onPress={() =>
            router.push({
              pathname: "/leave/form",
              params: { studentId: studentId ?? "", classId: lesson.classId, start: lesson.startTime },
            })
          }
        />
      )}
    </View>
  );
}

const LeaveButton = ({ text, label, onPress }: { text: string; label: string; onPress: () => void }) => (
  <PressScale onPress={onPress} style={styles.button} accessibilityLabel={label}>
    <Text style={styles.text}>{text}</Text>
  </PressScale>
);

const styles = StyleSheet.create({
  row: { flexDirection: "row", gap: 8, marginTop: 10 },
  button: {
    flex: 1,
    minHeight: 44,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: colors.line,
    backgroundColor: colors.white,
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: 12,
  },
  text: { fontSize: 14, fontWeight: "700", color: colors.ink },
});
