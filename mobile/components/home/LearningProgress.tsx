import { ActivityIndicator, StyleSheet, Text, View } from "react-native";
import { LinearGradient } from "expo-linear-gradient";
import { IconText } from "@/components/ui/IconText";
import { averageBarWidth, averageOutOf10, NO_GRADE, rankText } from "@/lib/grades/summary";
import type { HomeGrades } from "@/lib/grades/use-student-grades";

const GREEN = ["#10B981", "#059669"] as const;
const BLUE = ["#3B82F6", "#2563EB"] as const;
const AMBER = ["#F59E0B", "#D97706"] as const;

/** Home, "Tiến độ học tập" of a student (or of the parent's selected child). */
export default function LearningProgress({ grades }: { grades: HomeGrades }) {
  const { loading, failed, average, best, classes } = grades;

  const bar = (value: number | null | undefined, colors: typeof GREEN | typeof BLUE | typeof AMBER) => (
    <>
      <View style={styles.bar}>
        <LinearGradient colors={colors} style={[styles.fill, { width: averageBarWidth(value) }]} />
      </View>
      <Text style={styles.value}>{averageOutOf10(value)}</Text>
    </>
  );

  const content = () => {
    if (loading) return <ActivityIndicator size="small" color="#6366F1" />;
    if (classes.length === 0) {
      return (
        <Text style={styles.empty}>
          {failed ? "Chưa tải được điểm. Kéo xuống để tải lại." : NO_GRADE}
        </Text>
      );
    }
    return (
      <>
        <View style={styles.item}>
          <Text style={styles.label}>Điểm trung bình</Text>
          {bar(average, GREEN)}
        </View>

        {best && (
          <View style={styles.item}>
            <IconText icon="trophy" style={[styles.label, styles.rank]}>
              Xếp hạng: {rankText(best)}
            </IconText>
          </View>
        )}

        {classes.map((c, index) => (
          <View key={c.classId} style={styles.item}>
            <View style={styles.classRow}>
              <Text style={styles.label}>
                {c.name} ({c.count} bài)
              </Text>
              {c.rank !== null && (
                <Text style={[styles.label, styles.rank, styles.classRank]}>{rankText(c)}</Text>
              )}
            </View>
            {bar(c.average, index % 2 === 0 ? BLUE : AMBER)}
          </View>
        ))}
      </>
    );
  };

  return <View style={styles.card}>{content()}</View>;
}

const styles = StyleSheet.create({
  card: {
    backgroundColor: "#FFFFFF",
    borderRadius: 16,
    padding: 20,
    shadowColor: "#000",
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.05,
    shadowRadius: 8,
    elevation: 2,
  },
  item: {
    marginBottom: 16,
  },
  classRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
  },
  label: {
    fontSize: 14,
    fontWeight: "500",
    color: "#374151",
    marginBottom: 8,
  },
  rank: {
    color: "#F59E0B",
  },
  classRank: {
    fontSize: 11,
  },
  bar: {
    height: 8,
    backgroundColor: "#E5E7EB",
    borderRadius: 4,
    overflow: "hidden",
    marginBottom: 4,
  },
  fill: {
    height: "100%",
    borderRadius: 4,
  },
  value: {
    fontSize: 13,
    fontWeight: "600",
    color: "#6B7280",
    textAlign: "right",
  },
  empty: {
    fontSize: 14,
    color: "#9CA3AF",
    textAlign: "center",
  },
});
