/** The teacher's own ratings, by class and period. */
import { useCallback, useEffect, useState } from "react";
import { ActivityIndicator, RefreshControl, ScrollView, Text, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { countText, groupTitle, hiddenText, highestCriteria, ratingText } from "@/lib/feedback/ratings";
import { decimalText } from "@/lib/format/numbers";
import { CRITERIA_LABELS, useFeedbackStore, type EvaluationCriteria } from "@/lib/stores/feedback-store";
import { colors } from "@/lib/theme/colors";
import { useDark } from "@/lib/theme/use-dark";
import { StarRating } from "./StarRating";
import { styles } from "./styles";

const getRatingBadge = (
  rating: number,
): { label: string; bgColor: string; textColor: string } => {
  if (rating >= 4.5)
    return {
      label: "Xuất sắc",
      bgColor: colors.greenSoft,
      textColor: colors.green,
    };
  if (rating >= 4)
    return { label: "Tốt", bgColor: colors.brandSoft, textColor: colors.brandDark };
  if (rating >= 3)
    return { label: "Khá", bgColor: colors.amberSoft, textColor: colors.amber };
  if (rating >= 2)
    return {
      label: "Trung bình",
      bgColor: colors.amberSoft,
      textColor: colors.amber,
    };
  return {
    label: "Cần cải thiện",
    bgColor: colors.redSoft,
    textColor: colors.red,
  };
};

const getRatingColor = (rating: number): string => {
  if (rating >= 4.5) return colors.green;
  if (rating >= 4) return colors.brandDark;
  if (rating >= 3) return colors.amber;
  return colors.red;
};

export function TeacherRatings() {
  const isDark = useDark();
  const { myRatings, loading, fetchMyRatings } = useFeedbackStore();
  const [refreshing, setRefreshing] = useState(false);

  useEffect(() => {
    void fetchMyRatings();
  }, [fetchMyRatings]);

  const onRefresh = useCallback(async () => {
    setRefreshing(true);
    await fetchMyRatings();
    setRefreshing(false);
  }, [fetchMyRatings]);

  // Below the threshold (3 ratings) the server hides averages: null → "—"
  const avgRating = myRatings?.averageRating ?? null;
  const badge = avgRating !== null ? getRatingBadge(avgRating) : null;
  const minFeedbacks = myRatings?.minFeedbacks ?? 3;
  const best = highestCriteria(myRatings?.averageCriteria ?? null);

  return (
    <ScrollView
      style={[styles.container, isDark && styles.containerDark]}
      refreshControl={
        <RefreshControl refreshing={refreshing} onRefresh={onRefresh} />
      }
      showsVerticalScrollIndicator={false}
    >
      <View style={[styles.header, { backgroundColor: colors.brand }]}>
        <Ionicons name="star" size={32} color={colors.white} />
        <Text style={styles.headerTitle}>Đánh giá của tôi</Text>
        <Text style={styles.headerSubtitle}>Xem đánh giá từ học sinh</Text>
      </View>

      {loading ? (
        <ActivityIndicator
          size="large"
          color={colors.violet}
          style={styles.loader}
        />
      ) : myRatings?.totalFeedbacks === 0 ? (
        <View style={styles.emptyState}>
          <Ionicons name="document-text-outline" size={64} color={colors.muted} />
          <Text style={[styles.emptyText, isDark && styles.textDark]}>
            Chưa có đánh giá
          </Text>
          <Text style={[styles.emptySubtext, isDark && styles.textMuted]}>
            Bạn sẽ nhận được đánh giá từ học sinh sau khi kết thúc đợt đánh
            giá.
          </Text>
        </View>
      ) : (
        <>
          {/* Overview Card - like web */}
          <View style={[styles.overviewCard, isDark && styles.cardDark]}>
            <View style={styles.overviewRatingSection}>
              <Text
                style={[
                  styles.bigRating,
                  { color: avgRating !== null ? getRatingColor(avgRating) : colors.muted },
                  isDark && styles.textDark,
                ]}
              >
                {ratingText(avgRating)}
              </Text>
              {avgRating !== null && badge && (
                <>
                  <StarRating value={Math.round(avgRating)} disabled size={22} />
                  <View
                    style={[
                      styles.ratingBadge,
                      { backgroundColor: badge.bgColor },
                    ]}
                  >
                    <Text
                      style={[styles.ratingBadgeText, { color: badge.textColor }]}
                    >
                      {badge.label}
                    </Text>
                  </View>
                </>
              )}
              <Text style={[styles.totalFeedbackText, isDark && styles.textMuted]}>
                Dựa trên {myRatings?.totalFeedbacks || 0} đánh giá
              </Text>
              {myRatings?.statsHidden && (
                <Text style={[styles.totalFeedbackText, isDark && styles.textMuted]}>
                  {hiddenText(minFeedbacks)}
                </Text>
              )}
            </View>

            {/* Criteria Progress Bars - like web */}
            {myRatings?.averageCriteria && (
              <View style={styles.criteriaProgressSection}>
                <View style={styles.criteriaProgressHeader}>
                  <Ionicons
                    name="trending-up"
                    size={16}
                    color={colors.muted}
                  />
                  <Text
                    style={[
                      styles.criteriaProgressTitle,
                      isDark && styles.textDark,
                    ]}
                  >
                    Chi tiết đánh giá
                  </Text>
                </View>
                {(
                  Object.keys(CRITERIA_LABELS) as Array<
                    keyof EvaluationCriteria
                  >
                ).map((key) => {
                  const value =
                    myRatings.averageCriteria![key] || 0;
                  const percentage = (value / 5) * 100;
                  return (
                    <View key={key} style={styles.criteriaProgressRow}>
                      <View style={styles.criteriaProgressLabelRow}>
                        <Text
                          style={[
                            styles.criteriaProgressLabel,
                            isDark && styles.textMuted,
                          ]}
                        >
                          {CRITERIA_LABELS[key]}
                        </Text>
                        <Text
                          style={[
                            styles.criteriaProgressValue,
                            isDark && styles.textDark,
                          ]}
                        >
                          {decimalText(value, 1)}
                        </Text>
                      </View>
                      <View style={styles.progressBarBg}>
                        <View
                          style={[
                            styles.progressBarFill,
                            {
                              width: `${percentage}%`,
                              backgroundColor:
                                value >= 4
                                  ? colors.green
                                  : value >= 3
                                    ? colors.amber
                                    : colors.red,
                            },
                          ]}
                        />
                      </View>
                    </View>
                  );
                })}
              </View>
            )}
          </View>

          {/* Quick Stats Grid - like web */}
          <View style={styles.quickStatsGrid}>
            <View style={[styles.quickStatCard, isDark && styles.cardDark]}>
              <Ionicons name="ribbon" size={28} color={colors.amber} />
              <Text style={[styles.quickStatValue, isDark && styles.textDark]}>
                {myRatings?.totalFeedbacks || 0}
              </Text>
              <Text style={[styles.quickStatLabel, isDark && styles.textMuted]}>
                Tổng đánh giá
              </Text>
            </View>
            <View style={[styles.quickStatCard, isDark && styles.cardDark]}>
              <Ionicons name="star" size={28} color={colors.amber} />
              <Text style={[styles.quickStatValue, isDark && styles.textDark]}>
                {countText(myRatings?.goodRatings)}
              </Text>
              <Text style={[styles.quickStatLabel, isDark && styles.textMuted]}>
                Đánh giá tốt
              </Text>
            </View>
            <View style={[styles.quickStatCard, isDark && styles.cardDark]}>
              <Ionicons name="chatbubble" size={28} color={colors.brandDark} />
              <Text style={[styles.quickStatValue, isDark && styles.textDark]}>
                {myRatings?.commentCount ?? 0}
              </Text>
              <Text style={[styles.quickStatLabel, isDark && styles.textMuted]}>
                Có nhận xét
              </Text>
            </View>
            <View style={[styles.quickStatCard, isDark && styles.cardDark]}>
              <Ionicons name="trending-up" size={28} color={colors.green} />
              <Text style={[styles.quickStatValue, isDark && styles.textDark]}>
                {ratingText(best)}
              </Text>
              <Text style={[styles.quickStatLabel, isDark && styles.textMuted]}>
                Điểm cao nhất
              </Text>
            </View>
          </View>

          {/* Feedback Comments - like web */}
          <View style={[styles.feedbacksSection, isDark && styles.cardDark]}>
            <View style={styles.feedbacksSectionHeader}>
              <Ionicons name="chatbubbles" size={20} color={colors.brandDark} />
              <Text style={[styles.sectionTitle, isDark && styles.textDark]}>
                Theo lớp và đợt đánh giá
              </Text>
            </View>
            {(myRatings?.groups.length ?? 0) === 0 ? (
              <View style={styles.noCommentsState}>
                <Ionicons name="happy-outline" size={40} color={colors.line} />
                <Text style={styles.noCommentsText}>
                  Chưa có nhận xét nào
                </Text>
              </View>
            ) : (
              myRatings?.groups.map((g) => (
                <View
                  key={g.key}
                  style={[
                    styles.feedbackCard,
                    isDark && styles.feedbackCardDark,
                  ]}
                >
                  <View style={styles.feedbackHeader}>
                    <View style={styles.feedbackHeaderLeft}>
                      <View style={styles.classNameBadge}>
                        <Text style={styles.classNameBadgeText}>
                          {groupTitle(g)}
                        </Text>
                      </View>
                    </View>
                    <Text style={[styles.feedbackDate, isDark && styles.textMuted]}>
                      {g.totalFeedbacks} đánh giá · {ratingText(g.averageRating)}
                      {g.averageRating !== null ? "★" : ""}
                    </Text>
                  </View>
                  {g.statsHidden || g.commentsHidden ? (
                    <Text style={[styles.feedbackComment, isDark && styles.textMuted]}>
                      {hiddenText(minFeedbacks)}
                    </Text>
                  ) : g.comments.length === 0 ? (
                    <Text style={[styles.feedbackComment, isDark && styles.textMuted]}>
                      Chưa có nhận xét bằng lời.
                    </Text>
                  ) : (
                    g.comments.map((comment, i) => (
                      <Text
                        key={`${g.key}-${i}`}
                        style={[styles.feedbackComment, isDark && styles.textMuted]}
                      >
                        "{comment}"
                      </Text>
                    ))
                  )}
                </View>
              ))
            )}
          </View>
        </>
      )}

      <View style={{ height: 40 }} />
    </ScrollView>
  );
}
