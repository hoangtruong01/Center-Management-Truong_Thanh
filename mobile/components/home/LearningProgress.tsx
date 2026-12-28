import { StyleSheet, Text, View } from "react-native";
import { IconText } from "@/components/ui/IconText";
import { averageOutOf10, NO_GRADE, rankText } from "@/lib/grades/summary";
import type { HomeGrades } from "@/lib/grades/use-student-grades";
import { colors } from "@/lib/theme/colors";
import { Bar, HomeCard } from "./HomeCard";

const Line = ({ label, value, color, extra }: { label: string; value: number | null | undefined; color: string; extra?: string }) => (
  <View >
    <View style={styles.head}>
      <Text style={styles.label}>{label}</Text>
      <Text style={styles.value}>{averageOutOf10(value)}</Text>
    </View>
    <Bar part={(value ?? 0) / 10} color={color} />
    {!!extra && <Text style={styles.extra}>{extra}</Text>}
  </View>
);

/** Home, "Tiến độ học tập" of a student (or of the parent's selected child). */
export default function LearningProgress({ grades }: { grades: HomeGrades }) {
  const { loading, failed, average, best, classes } = grades;
  return (
    <HomeCard
      title="Tiến độ học tập"
      loading={loading && classes.length === 0}
      empty={classes.length === 0 && (failed ? "Chưa tải được điểm. Kéo xuống để tải lại." : `${NO_GRADE}.`)}
    >
      <Line label="Điểm trung bình" value={average} color={colors.green} />
      {best && (
        <IconText icon="trophy" color={colors.amber} style={styles.best}>
          Xếp hạng: {rankText(best)}
        </IconText>
      )}
      {classes.map((c) => (
        <Line
          key={c.classId}
          label={`${c.name} (${c.count} bài)`}
          value={c.average}
          color={colors.brand}
          extra={c.rank !== null ? `Hạng ${rankText(c)}` : undefined}
        />
      ))}
    </HomeCard>
  );
}

const styles = StyleSheet.create({

  head: { flexDirection: "row", justifyContent: "space-between", alignItems: "baseline", gap: 12 },
  label: { flex: 1, fontSize: 14, fontWeight: "600", color: colors.ink },
  value: { fontSize: 14, fontWeight: "700", color: colors.ink },
  extra: { marginTop: 4, fontSize: 12, color: colors.muted },
  best: { fontSize: 14, fontWeight: "600", color: colors.ink },
});
