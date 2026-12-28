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
import { useLocalSearchParams, router } from "expo-router";
import { LinearGradient } from "expo-linear-gradient";
import { useState, useEffect, useCallback, useMemo, useRef } from "react";
import { useAuthStore } from "@/lib/stores/auth-store";
import SavedCopyNote from "@/components/SavedCopyNote";
import { goBack } from "@/lib/navigation/go-back";
import { useChildrenStore } from "@/lib/stores/children-store";
import { formatDateVN } from "@/lib/format/date";
import { decimalText } from "@/lib/format/numbers";
import { gradeCategoryLabel, gradeCategoryOf } from "@/lib/grades/category";
import { averageText, classAverages, loadStudentGrades, type StudentGrades } from "@/lib/grades/summary";
import { gradeBand } from "@/lib/home/overview";
import type { StudentGradeRecord } from "@/lib/services/grading.service";
import { colors } from "@/lib/theme/colors";

const BAND_COLORS: Record<string, string> = {
  "Giỏi": colors.green,
  "Khá": colors.brandDark,
  "Trung bình": colors.amber,
  "Yếu": colors.red,
};

export default function GradeDetailScreen() {
  const { id, name } = useLocalSearchParams(); // id is classId
  const subjectName = typeof name === "string" ? name : "Chi tiết môn học";

  const { user } = useAuthStore();
  const { selectedChild } = useChildrenStore();
  // null until something could be loaded: the average is then "—", not "Chưa có điểm"
  const [data, setData] = useState<StudentGrades | null>(null);
  const [loading, setLoading] = useState(false);
  const [refreshing, setRefreshing] = useState(false);

  const targetStudentId =
    user?.role === "parent" ? selectedChild?._id : user?._id;

  // Filtered grades for this class
  const classGrades = useMemo(() => {
    // Filter by classId
    return (data?.grades ?? []).filter((g) => g.classId?._id === id);
  }, [data, id]);

  // Only the latest request may update the screen (parent switching child)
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
    fetchGrades();
  }, [targetStudentId]);

  const onRefresh = () => {
    setRefreshing(true);
    fetchGrades();
  };

  // Average sent by the server for this class; the band is read from that number
  const stats = useMemo(() => {
    const row = data && classAverages(data).find((c) => c.classId === id);
    const average = !data ? undefined : row ? row.average : null;
    const band = gradeBand(average);
    return { average, rank: band ?? "--", rankColor: band ? BAND_COLORS[band] : colors.muted };
  }, [data, id]);

  // Group by Category
  const groupedScores = useMemo(() => {
    const groups: Record<string, StudentGradeRecord[]> = {};
    classGrades.forEach((g) => {
      const cat = gradeCategoryOf(g);
      if (!groups[cat]) groups[cat] = [];
      groups[cat].push(g);
    });
    return groups;
  }, [classGrades]);

  // Get recent feedback
  const feedbackList = useMemo(() => {
    return classGrades
      .filter((g) => g.feedback)
      .sort(
        (a, b) =>
          new Date(b.gradedAt).getTime() - new Date(a.gradedAt).getTime(),
      );
  }, [classGrades]);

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
        <Text style={styles.headerTitle}>{subjectName}</Text>
        <View style={{ width: 40 }} />
      </View>
      <SavedCopyNote kind="grades" />

      <ScrollView
        style={styles.content}
        showsVerticalScrollIndicator={false}
        refreshControl={
          <RefreshControl refreshing={refreshing} onRefresh={onRefresh} />
        }
      >
        {loading && !refreshing ? (
          <ActivityIndicator
            size="large"
            color={colors.brand}
            style={{ marginTop: 20 }}
          />
        ) : (
          <>
            {/* Summary Card */}
            <LinearGradient
              colors={[colors.brand, colors.brandDark]}
              style={styles.summaryCard}
            >
              <View style={styles.summaryRow}>
                <View>
                  <Text style={styles.summaryLabel}>Trung bình môn</Text>
                  <Text style={[styles.summaryValue, stats.average === null && styles.summaryNoGrade]}>
                    {averageText(stats.average)}
                  </Text>
                </View>
                <View style={styles.rankContainer}>
                  <Text style={styles.rankLabel}>Xếp loại</Text>
                  <View style={styles.rankBadge}>
                    <Text style={[styles.rankText, { color: stats.rankColor }]}>{stats.rank}</Text>
                  </View>
                </View>
              </View>
            </LinearGradient>

            {/* Detailed Scores */}
            <Text style={styles.sectionTitle}>Bảng điểm chi tiết</Text>
            <View style={styles.detailCard}>
              {Object.keys(groupedScores).length > 0 ? (
                Object.keys(groupedScores).map((cat, idx) => (
                  <View key={cat}>
                    <View style={styles.scoreRow}>
                      <Text style={styles.scoreLabel}>
                        {gradeCategoryLabel(cat)}
                      </Text>
                      <View style={styles.multiScore}>
                        {groupedScores[cat].map((g, i) => (
                          <Text key={i} style={styles.scoreTag}>
                            {decimalText(g.score)}
                          </Text>
                        ))}
                      </View>
                    </View>
                    {idx < Object.keys(groupedScores).length - 1 && (
                      <View style={styles.divider} />
                    )}
                  </View>
                ))
              ) : (
                <Text
                  style={{ textAlign: "center", color: colors.muted, padding: 10 }}
                >
                  Chưa có điểm số
                </Text>
              )}
            </View>

            {/* Teacher Comments */}
            <Text style={styles.sectionTitle}>Nhận xét của giáo viên</Text>
            {feedbackList.length > 0 ? (
              feedbackList.map((f, i) => (
                <View key={i} style={styles.commentCard}>
                  <View style={styles.commentHeader}>
                    <View style={styles.teacherAvatar}>
                      <Text style={styles.avatarText}>G</Text>
                    </View>
                    <View>
                      <Text style={styles.commentTeacher}>
                        {f.gradedBy?.name || "Giáo viên"}
                      </Text>
                      <Text style={styles.commentDate}>
                        {formatDateVN(f.gradedAt)}
                      </Text>
                    </View>
                  </View>
                  <Text style={styles.commentContent}>{f.feedback}</Text>
                </View>
              ))
            ) : (
              <View style={styles.commentCard}>
                <Text style={{ color: colors.muted, textAlign: "center" }}>
                  Chưa có nhận xét nào.
                </Text>
              </View>
            )}
          </>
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
  summaryCard: {
    padding: 24,
    borderRadius: 20,
    marginBottom: 24,
    shadowColor: colors.brand,
    shadowOffset: { width: 0, height: 8 },
    shadowOpacity: 0.25,
    shadowRadius: 16,
    elevation: 6,
  },
  summaryRow: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
  },
  summaryLabel: {
    fontSize: 14,
    color: colors.white,
    marginBottom: 4,
  },
  summaryValue: {
    fontSize: 42,
    fontWeight: "bold",
    color: colors.white,
  },
  summaryNoGrade: {
    fontSize: 22,
    lineHeight: 50,
  },
  rankContainer: {
    alignItems: "flex-end",
  },
  rankLabel: {
    fontSize: 13,
    color: colors.white,
    marginBottom: 6,
  },
  rankBadge: {
    backgroundColor: colors.white,
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: colors.white,
  },
  rankText: {
    fontWeight: "bold",
  },
  sectionTitle: {
    fontSize: 18,
    fontWeight: "bold",
    color: colors.ink,
    marginBottom: 12,
  },
  detailCard: {
    backgroundColor: colors.white,
    borderRadius: 16,
    padding: 16,
    marginBottom: 24,
    shadowColor: "#000",
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.05,
    shadowRadius: 8,
    elevation: 2,
  },
  scoreRow: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    paddingVertical: 12,
  },
  scoreLabel: {
    fontSize: 15,
    color: colors.muted,
    flex: 1,
  },
  scoreNum: {
    fontSize: 16,
    fontWeight: "bold",
    color: colors.ink,
  },
  multiScore: {
    flexDirection: "row",
    gap: 8,
    flexWrap: "wrap",
    justifyContent: "flex-end",
    flex: 1,
    marginLeft: 10,
  },
  scoreTag: {
    fontSize: 14,
    fontWeight: "600",
    color: colors.ink,
    backgroundColor: colors.page,
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 6,
  },
  divider: {
    height: 1,
    backgroundColor: colors.line,
  },
  commentCard: {
    backgroundColor: colors.white,
    borderRadius: 16,
    padding: 16,
    marginBottom: 20,
    shadowColor: "#000",
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.05,
    shadowRadius: 8,
    elevation: 2,
  },
  commentHeader: {
    flexDirection: "row",
    alignItems: "center",
    marginBottom: 12,
  },
  teacherAvatar: {
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: colors.brandSoft,
    justifyContent: "center",
    alignItems: "center",
    marginRight: 12,
  },
  avatarText: {
    fontSize: 16,
    fontWeight: "bold",
    color: colors.brandDark,
  },
  commentTeacher: {
    fontSize: 15,
    fontWeight: "bold",
    color: colors.ink,
  },
  commentDate: {
    fontSize: 12,
    color: colors.muted,
  },
  commentContent: {
    fontSize: 15,
    color: colors.muted,
    lineHeight: 22,
  },
});
