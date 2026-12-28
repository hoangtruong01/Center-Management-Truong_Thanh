import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  TouchableOpacity,
  ActivityIndicator,
  RefreshControl,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { Ionicons } from "@expo/vector-icons";
import { router } from "expo-router";
import { useState, useEffect, useMemo, useCallback, useRef } from "react";
import { useAuthStore } from "@/lib/stores/auth-store";
import { goBack } from "@/lib/navigation/go-back";
import { useChildrenStore } from "@/lib/stores/children-store";
import { averageText, classAverages, loadStudentGrades, type StudentGrades } from "@/lib/grades/summary";
import type { StudentGradeRecord } from "@/lib/services/grading.service";
import ChildSelector from "@/components/ChildSelector";
import SavedCopyNote from "@/components/SavedCopyNote";
import { useEnsureChildren } from "@/lib/children/use-ensure-children";
import { colors } from "@/lib/theme/colors";

const EMPTY: StudentGrades = { grades: [], summary: null };

export default function GradesListScreen() {
  const { user } = useAuthStore();
  const { selectedChild } = useChildrenStore();
  const waitingForChild = useEnsureChildren();
  const [data, setData] = useState<StudentGrades>(EMPTY);
  const [loading, setLoading] = useState(false);
  const [refreshing, setRefreshing] = useState(false);

  const targetStudentId =
    user?.role === "parent" ? selectedChild?._id : user?._id;

  // Guards against a slow response for the previously selected child
  // overwriting the grades of the child the parent just switched to.
  const requestSeq = useRef(0);

  const fetchGrades = useCallback(async () => {
    if (!targetStudentId) return;
    const requestId = ++requestSeq.current;
    try {
      if (!refreshing) setLoading(true);
      const next = await loadStudentGrades(targetStudentId);
      if (requestId !== requestSeq.current) return;
      setData(next);
    } catch (e) {
      console.error("Failed to fetch grades:", e);
    } finally {
      if (requestId === requestSeq.current) {
        setLoading(false);
        setRefreshing(false);
      }
    }
  }, [targetStudentId, refreshing]);

  useEffect(() => {
    // Don't keep showing the previous child's grades while the new ones load
    setData(EMPTY);
    fetchGrades();
  }, [targetStudentId]); // Re-fetch when target changes

  const onRefresh = () => {
    setRefreshing(true);
    fetchGrades();
  };

  const processedSubjects = useMemo(() => {
    const groups: Record<string, StudentGradeRecord[]> = {};
    data.grades.forEach((g) => {
      const key = g.classId?._id || "unknown";
      if (!groups[key]) groups[key] = [];
      groups[key].push(g);
    });

    return classAverages(data).map(({ classId, average }) => {
      const list = groups[classId];
      // Sort by date desc
      list.sort(
        (a, b) =>
          new Date(b.gradedAt).getTime() - new Date(a.gradedAt).getTime(),
      );

      const subjectName = list[0]?.classId?.name || "Môn học";
      const teacherName = list[0]?.gradedBy?.name || "Giáo viên";

      // Trend
      let trend: "up" | "down" | "same" = "same";
      if (list.length >= 2) {
        const latest = (list[0].score / list[0].maxScore) * 10;
        const previous = (list[1].score / list[1].maxScore) * 10;
        if (latest > previous) trend = "up";
        else if (latest < previous) trend = "down";
      } else if (list.length === 1) {
        trend = "same";
      }

      return {
        id: classId,
        name: subjectName,
        teacher: teacherName,
        average,
        trend,
      };
    });
  }, [data]);

  return (
    <SafeAreaView style={styles.container} edges={["top", "left", "right"]}>
      <View style={styles.header}>
        <TouchableOpacity
          onPress={() => goBack()}
          style={styles.backButton}
          accessibilityRole="button"
          accessibilityLabel="Quay lại"
        >
          <Ionicons name="arrow-back" size={24} color={colors.ink} />
        </TouchableOpacity>
        <Text style={styles.headerTitle}>Kết quả học tập</Text>
        <View style={{ width: 40 }} />
      </View>

      {/* Child Selector for Parent */}
      {user?.role === "parent" && <ChildSelector />}
      <SavedCopyNote kind="grades" />

      <ScrollView
        style={styles.content}
        showsVerticalScrollIndicator={false}
        refreshControl={
          <RefreshControl refreshing={refreshing} onRefresh={onRefresh} />
        }
      >
        <Text style={styles.sectionTitle}>Danh sách môn học</Text>
        <Text style={styles.sectionSubtitle}>
          Chọn môn học để xem chi tiết điểm số và nhận xét
        </Text>

        {(loading || waitingForChild) && !refreshing ? (
          <ActivityIndicator
            size="large"
            color={colors.brand}
            style={{ marginTop: 20 }}
          />
        ) : processedSubjects.length > 0 ? (
          processedSubjects.map((sub) => (
            <TouchableOpacity
              key={sub.id}
              style={styles.subjectCard}
              onPress={() =>
                router.push(
                  `/grades/${sub.id}?name=${encodeURIComponent(sub.name)}`,
                )
              }
              activeOpacity={0.7}
            >
              <View style={styles.subjectIcon}>
                <Text style={styles.subjectIconText}>{sub.name.charAt(0)}</Text>
              </View>
              <View style={styles.subjectInfo}>
                <Text style={styles.subjectName}>{sub.name}</Text>
                <Text style={styles.teacherName}>{sub.teacher}</Text>
              </View>
              <View style={styles.scoreContainer}>
                <Text
                  style={[
                    styles.scoreValue,
                    typeof sub.average !== "number"
                      ? styles.noScore
                      : sub.average >= 8
                        ? { color: colors.green }
                        : sub.average >= 6.5
                          ? { color: colors.brandDark }
                          : { color: colors.amber },
                  ]}
                >
                  {averageText(sub.average)}
                </Text>
                {sub.trend === "up" && (
                  <Ionicons name="trending-up" size={16} color={colors.green} />
                )}
                {sub.trend === "down" && (
                  <Ionicons name="trending-down" size={16} color={colors.red} />
                )}
              </View>
              <Ionicons name="chevron-forward" size={20} color={colors.muted} />
            </TouchableOpacity>
          ))
        ) : (
          <Text
            style={{ textAlign: "center", color: colors.muted, marginTop: 20 }}
          >
            Không có dữ liệu điểm số nào.
          </Text>
        )}
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: colors.page,
  },
  header: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: 16,
    paddingVertical: 12,
    backgroundColor: colors.white,
    borderBottomWidth: 1,
    borderBottomColor: colors.line,
  },
  backButton: {
    padding: 8,
    borderRadius: 8,
    backgroundColor: colors.page,
  },
  headerTitle: {
    fontSize: 18,
    fontWeight: "bold",
    color: colors.ink,
  },
  content: {
    padding: 16,
  },
  sectionTitle: {
    fontSize: 20,
    fontWeight: "bold",
    color: colors.ink,
    marginBottom: 4,
  },
  sectionSubtitle: {
    fontSize: 14,
    color: colors.muted,
    marginBottom: 20,
  },
  subjectCard: {
    flexDirection: "row",
    alignItems: "center",
    backgroundColor: colors.white,
    padding: 16,
    borderRadius: 16,
    marginBottom: 12,
    shadowColor: "#000",
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.05,
    shadowRadius: 8,
    elevation: 2,
  },
  subjectIcon: {
    width: 48,
    height: 48,
    borderRadius: 24,
    backgroundColor: colors.brandSoft,
    justifyContent: "center",
    alignItems: "center",
    marginRight: 16,
  },
  subjectIconText: {
    fontSize: 20,
    fontWeight: "bold",
    color: colors.brandDark,
  },
  subjectInfo: {
    flex: 1,
  },
  subjectName: {
    fontSize: 16,
    fontWeight: "bold",
    color: colors.ink,
    marginBottom: 2,
  },
  teacherName: {
    fontSize: 13,
    color: colors.muted,
  },
  scoreContainer: {
    alignItems: "flex-end",
    marginLeft: 12,
    marginRight: 12,
  },
  scoreValue: {
    fontSize: 18,
    fontWeight: "bold",
    marginBottom: 2,
  },
  noScore: {
    fontSize: 13,
    color: colors.muted,
  },
});
