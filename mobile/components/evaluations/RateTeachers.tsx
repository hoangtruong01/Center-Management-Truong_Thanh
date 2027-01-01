/** Teachers the student has not rated yet in the open periods. */
import { useCallback, useEffect, useState } from "react";
import { ActivityIndicator, RefreshControl, ScrollView, Text, TouchableOpacity, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { periodLine } from "@/lib/evaluations/period-line";
import { formatDateVN } from "@/lib/format/date";
import { useFeedbackStore, type PendingEvaluation } from "@/lib/stores/feedback-store";
import { colors, dark } from "@/lib/theme/colors";
import { useDark } from "@/lib/theme/use-dark";
import { RateTeacherModal } from "./RateTeacherModal";
import { styles } from "./styles";

export function RateTeachers() {
  const isDark = useDark();
  const { pendingEvaluations, activePeriods, loading, fetchPendingEvaluations } = useFeedbackStore();
  const [refreshing, setRefreshing] = useState(false);
  const [rated, setRated] = useState<{ teacher: PendingEvaluation; time: number } | null>(null);
  const [isOpen, setIsOpen] = useState(false);

  useEffect(() => {
    void fetchPendingEvaluations();
  }, [fetchPendingEvaluations]);

  const onRefresh = useCallback(async () => {
    setRefreshing(true);
    await fetchPendingEvaluations();
    setRefreshing(false);
  }, [fetchPendingEvaluations]);

  const open = (teacher: PendingEvaluation) => {
    setRated({ teacher, time: Date.now() });
    setIsOpen(true);
  };

  return (
    <ScrollView
      style={[styles.container, isDark && styles.containerDark]}
      refreshControl={
        <RefreshControl refreshing={refreshing} onRefresh={onRefresh} />
      }
    >
      <View style={[styles.header, { backgroundColor: colors.brand }]}>
        <Ionicons name="star" size={32} color={colors.white} />
        <Text style={styles.headerTitle}>Đánh giá giáo viên</Text>
        {/* With several periods each row has its own last day */}
        {activePeriods.length === 1 && (
          <Text style={styles.headerSubtitle}>
            Hạn:{" "}
            {formatDateVN(activePeriods[0].endDate)}
          </Text>
        )}
      </View>

      {loading ? (
        <ActivityIndicator size="large" color={colors.brandDark} style={styles.loader} />
      ) : pendingEvaluations.length === 0 ? (
        <View style={styles.emptyState}>
          <Ionicons name="checkmark-circle" size={64} color={colors.green} />
          <Text style={[styles.emptyText, isDark && styles.textDark]}>
            Hoàn thành!
          </Text>
          <Text style={[styles.emptySubtext, isDark && styles.textMuted]}>
            Bạn đã hoàn thành tất cả đánh giá!
          </Text>
        </View>
      ) : (
        <View style={styles.listContainer}>
          <Text style={[styles.pendingCount, isDark && styles.textMuted]}>
            Bạn có {pendingEvaluations.length} giáo viên cần đánh giá
          </Text>
          {pendingEvaluations.map((item) => (
            <TouchableOpacity
              key={`${item.periodId}-${item.classId}-${item.teacher._id}`}
              style={[styles.teacherCard, isDark && styles.cardDark]}
              onPress={() => open(item)}
            >
              <View style={styles.teacherInfo}>
                <View style={styles.avatar}>
                  <Ionicons name="person" size={24} color={colors.brandDark} />
                </View>
                <View style={styles.teacherDetails}>
                  <Text style={[styles.teacherName, isDark && styles.textDark]}>
                    {item.teacher?.name || "Chưa cập nhật"}
                  </Text>
                  <Text style={[styles.className, isDark && styles.textMuted]}>
                    {item.className}
                  </Text>
                  {periodLine(item, activePeriods) && (
                    <Text style={[styles.className, isDark && styles.textMuted]}>
                      {periodLine(item, activePeriods)}
                    </Text>
                  )}
                </View>
              </View>
              <Ionicons name="chevron-forward" size={20} color={isDark ? dark.muted : colors.muted} />
            </TouchableOpacity>
          ))}
        </View>
      )}

      {/* A new key each time it opens: the stars and the comment start empty */}
      {rated && (
        <RateTeacherModal key={rated.time} teacher={rated.teacher} visible={isOpen} onClose={() => setIsOpen(false)} />
      )}
    </ScrollView>
  );
}
