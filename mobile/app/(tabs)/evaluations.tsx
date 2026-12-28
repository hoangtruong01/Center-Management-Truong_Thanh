import { useEffect, useState, useCallback } from "react";
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  TouchableOpacity,
  RefreshControl,
  Modal,
  TextInput,
  ActivityIndicator,
  Appearance,
  Alert,
} from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { useUiStore } from "@/lib/stores/ui-store";
import { formatDateVN } from "@/lib/format/date";
import { decimalText } from "@/lib/format/numbers";
import { useAuthStore } from "@/lib/stores";
import {
  useFeedbackStore,
  PendingEvaluation,
  CRITERIA_LABELS,
  EvaluationCriteria,
} from "@/lib/stores/feedback-store";
import {
  countText,
  feedbackErrorMessage,
  groupTitle,
  hiddenText,
  highestCriteria,
  ratingText,
} from "@/lib/feedback/ratings";
import { colors, dark } from "@/lib/theme/colors";

export default function EvaluationsScreen() {
  const { theme } = useUiStore();
  const { user } = useAuthStore();
  const colorScheme = theme === "system" ? Appearance.getColorScheme() : theme;
  const isDark = colorScheme === "dark";

  const {
    pendingEvaluations,
    activePeriods,
    myRatings,
    loading,
    fetchPendingEvaluations,
    fetchMyRatings,
    submitFeedback,
  } = useFeedbackStore();

  const [refreshing, setRefreshing] = useState(false);
  const [modalVisible, setModalVisible] = useState(false);
  const [selectedTeacher, setSelectedTeacher] =
    useState<PendingEvaluation | null>(null);
  const [criteria, setCriteria] = useState<EvaluationCriteria>({
    teachingQuality: 0,
    communication: 0,
    punctuality: 0,
    materialPreparation: 0,
    studentInteraction: 0,
  });
  const [comment, setComment] = useState("");
  const [submitting, setSubmitting] = useState(false);

  const isTeacher = user?.role === "teacher";

  useEffect(() => {
    if (isTeacher) {
      fetchMyRatings();
    } else {
      fetchPendingEvaluations();
    }
  }, [isTeacher]);

  const onRefresh = useCallback(async () => {
    setRefreshing(true);
    if (isTeacher) {
      await fetchMyRatings();
    } else {
      await fetchPendingEvaluations();
    }
    setRefreshing(false);
  }, [isTeacher]);

  const openEvaluationModal = (teacher: PendingEvaluation) => {
    setSelectedTeacher(teacher);
    setCriteria({
      teachingQuality: 0,
      communication: 0,
      punctuality: 0,
      materialPreparation: 0,
      studentInteraction: 0,
    });
    setComment("");
    setModalVisible(true);
  };

  const calculateAverageRating = (): number => {
    const values = Object.values(criteria);
    const sum = values.reduce((acc, val) => acc + val, 0);
    return values.length > 0 ? Math.round((sum / values.length) * 10) / 10 : 0;
  };

  const isFormValid = (): boolean => {
    return Object.values(criteria).every((val) => val > 0);
  };

  const handleSubmit = async () => {
    if (!selectedTeacher || !isFormValid()) {
      Alert.alert("Lỗi", "Vui lòng đánh giá tất cả các tiêu chí");
      return;
    }

    setSubmitting(true);
    try {
      await submitFeedback({
        teacherId: selectedTeacher.teacher?._id,
        classId: selectedTeacher.classId,
        evaluationPeriodId: selectedTeacher.periodId,
        rating: calculateAverageRating(),
        criteria,
        comment: comment.trim() || undefined,
        anonymous: true,
        status: "submitted",
      });

      Alert.alert("Thành công", "Đánh giá đã được gửi thành công!");
      setModalVisible(false);
    } catch (error: any) {
      const known = feedbackErrorMessage(error);
      Alert.alert("Chưa gửi được đánh giá", known.message);
      if (known.reload) {
        // Already rated, period closed, class left…: the list is out of date
        setModalVisible(false);
        fetchPendingEvaluations();
      }
    } finally {
      setSubmitting(false);
    }
  };

  const StarRating = ({
    value,
    onChange,
    size = 28,
    disabled = false,
  }: {
    value: number;
    onChange?: (val: number) => void;
    size?: number;
    disabled?: boolean;
  }) => (
    <View style={styles.starContainer}>
      {[1, 2, 3, 4, 5].map((star) => (
        <TouchableOpacity
          key={star}
          disabled={disabled}
          onPress={() => onChange?.(star)}
        >
          <Ionicons
            name={star <= value ? "star" : "star-outline"}
            size={size}
            color={star <= value ? colors.sun : colors.line}
          />
        </TouchableOpacity>
      ))}
    </View>
  );

  // Helper functions for rating badge (like web)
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

  // Render for Teacher - show their ratings (like web)
  if (isTeacher) {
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
                      <Text style={styles.feedbackDate}>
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

  // Render for Student - show pending evaluations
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
        {activePeriods.length > 0 && (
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
              key={`${item.classId}-${item.teacher._id}`}
              style={[styles.teacherCard, isDark && styles.cardDark]}
              onPress={() => openEvaluationModal(item)}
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
                </View>
              </View>
              <Ionicons name="chevron-forward" size={20} color={colors.muted} />
            </TouchableOpacity>
          ))}
        </View>
      )}

      {/* Evaluation Modal */}
      <Modal
        visible={modalVisible}
        animationType="slide"
        transparent={true}
        onRequestClose={() => setModalVisible(false)}
      >
        <View style={styles.modalOverlay}>
          <View
            style={[styles.modalContent, isDark && styles.modalContentDark]}
          >
            <View style={styles.modalHeader}>
              <Text style={[styles.modalTitle, isDark && styles.textDark]}>
                Đánh giá giáo viên
              </Text>
              <TouchableOpacity onPress={() => setModalVisible(false)} accessibilityRole="button" accessibilityLabel="Đóng">
                <Ionicons
                  name="close"
                  size={24}
                  color={isDark ? dark.text : colors.ink}
                />
              </TouchableOpacity>
            </View>

            {selectedTeacher && (
              <ScrollView style={styles.modalBody}>
                <Text
                  style={[styles.evaluatingTeacher, isDark && styles.textMuted]}
                >
                  Đánh giá cho{" "}
                  <Text style={styles.bold}>
                    {selectedTeacher.teacher?.name || "Giáo viên"}
                  </Text>{" "}
                  - {selectedTeacher.className}
                </Text>

                {/* Privacy Notice */}
                <View style={styles.privacyNotice}>
                  <Ionicons name="shield-checkmark" size={20} color={colors.brandDark} />
                  <Text style={styles.privacyText}>
                    Đánh giá của bạn hoàn toàn ẩn danh
                  </Text>
                </View>

                {/* Criteria Ratings */}
                {(
                  Object.keys(CRITERIA_LABELS) as Array<
                    keyof EvaluationCriteria
                  >
                ).map((key) => (
                  <View key={key} style={styles.criteriaInput}>
                    <Text
                      style={[
                        styles.criteriaInputLabel,
                        isDark && styles.textDark,
                      ]}
                    >
                      {CRITERIA_LABELS[key]}
                    </Text>
                    <StarRating
                      value={criteria[key]}
                      onChange={(val) =>
                        setCriteria((prev) => ({ ...prev, [key]: val }))
                      }
                    />
                  </View>
                ))}

                {/* Average Display */}
                {isFormValid() && (
                  <View style={styles.averageContainer}>
                    <Text style={styles.averageLabel}>Điểm trung bình:</Text>
                    <Text style={styles.averageValue}>
                      {calculateAverageRating()}/5
                    </Text>
                  </View>
                )}

                {/* Comment */}
                <Text style={[styles.commentLabel, isDark && styles.textDark]}>
                  Nhận xét (không bắt buộc)
                </Text>
                <TextInput
                  style={[styles.commentInput, isDark && styles.inputDark]}
                  placeholder="Chia sẻ cảm nhận của bạn..."
                  placeholderTextColor={colors.muted}
                  multiline
                  numberOfLines={4}
                  maxLength={500}
                  value={comment}
                  onChangeText={setComment}
                />
                <Text style={styles.charCount}>{comment.length}/500</Text>

                {/* Submit Button */}
                <TouchableOpacity
                  style={[
                    styles.submitButton,
                    (!isFormValid() || submitting) &&
                    styles.submitButtonDisabled,
                  ]}
                  disabled={!isFormValid() || submitting}
                  onPress={handleSubmit}
                >
                  {submitting ? (
                    <ActivityIndicator color={colors.white} />
                  ) : (
                    <Text style={styles.submitButtonText}>Gửi đánh giá</Text>
                  )}
                </TouchableOpacity>
              </ScrollView>
            )}
          </View>
        </View>
      </Modal>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: colors.page,
  },
  containerDark: {
    backgroundColor: dark.page,
  },
  header: {
    padding: 24,
    paddingTop: 48,
    alignItems: "center",
  },
  headerTitle: {
    fontSize: 24,
    fontWeight: "bold",
    color: colors.white,
    marginTop: 12,
  },
  headerSubtitle: {
    fontSize: 14,
    color: "rgba(255,255,255,0.8)",
    marginTop: 4,
  },
  loader: {
    marginTop: 48,
  },
  emptyState: {
    alignItems: "center",
    padding: 48,
  },
  emptyText: {
    fontSize: 18,
    fontWeight: "600",
    color: colors.ink,
    marginTop: 16,
  },
  emptySubtext: {
    fontSize: 14,
    color: colors.muted,
    textAlign: "center",
    marginTop: 8,
  },
  listContainer: {
    padding: 16,
  },
  pendingCount: {
    fontSize: 14,
    color: colors.muted,
    marginBottom: 16,
  },
  teacherCard: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    backgroundColor: colors.white,
    padding: 16,
    borderRadius: 12,
    marginBottom: 12,
    shadowColor: "#000",
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.05,
    shadowRadius: 4,
    elevation: 2,
  },
  cardDark: {
    backgroundColor: dark.card,
  },
  teacherInfo: {
    flexDirection: "row",
    alignItems: "center",
  },
  avatar: {
    width: 48,
    height: 48,
    borderRadius: 24,
    backgroundColor: colors.brandSoft,
    alignItems: "center",
    justifyContent: "center",
  },
  teacherDetails: {
    marginLeft: 12,
  },
  teacherName: {
    fontSize: 16,
    fontWeight: "600",
    color: colors.ink,
  },
  className: {
    fontSize: 14,
    color: colors.muted,
    marginTop: 2,
  },
  textDark: {
    color: dark.text,
  },
  textMuted: {
    color: colors.muted,
  },
  starContainer: {
    flexDirection: "row",
    gap: 4,
  },
  statsCard: {
    backgroundColor: colors.white,
    margin: 16,
    padding: 20,
    borderRadius: 16,
    alignItems: "center",
  },
  statsRow: {
    flexDirection: "row",
    alignItems: "center",
    marginBottom: 16,
  },
  statItem: {
    alignItems: "center",
    paddingHorizontal: 32,
  },
  statValue: {
    fontSize: 32,
    fontWeight: "bold",
    color: colors.green,
  },
  statLabel: {
    fontSize: 14,
    color: colors.muted,
    marginTop: 4,
  },
  statDivider: {
    width: 1,
    height: 48,
    backgroundColor: colors.graySoft,
  },
  criteriaCard: {
    backgroundColor: colors.white,
    margin: 16,
    marginTop: 0,
    padding: 16,
    borderRadius: 16,
  },
  sectionTitle: {
    fontSize: 16,
    fontWeight: "600",
    color: colors.ink,
    marginBottom: 12,
  },
  criteriaRow: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    paddingVertical: 8,
    borderBottomWidth: 1,
    borderBottomColor: colors.line,
  },
  criteriaLabel: {
    fontSize: 14,
    color: colors.muted,
    flex: 1,
  },
  criteriaValue: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
  },
  criteriaScore: {
    fontSize: 14,
    fontWeight: "600",
    color: colors.ink,
    width: 32,
    textAlign: "right",
  },
  feedbacksSection: {
    backgroundColor: colors.white,
    margin: 16,
    marginTop: 0,
    padding: 16,
    borderRadius: 16,
  },
  feedbackCard: {
    padding: 12,
    backgroundColor: colors.page,
    borderRadius: 8,
    marginBottom: 8,
  },
  feedbackCardDark: {
    backgroundColor: dark.card,
  },
  feedbackHeader: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    marginBottom: 4,
  },
  feedbackDate: {
    fontSize: 12,
    color: colors.muted,
  },
  feedbackClass: {
    fontSize: 12,
    color: colors.muted,
    marginBottom: 4,
  },
  feedbackComment: {
    fontSize: 14,
    color: colors.muted,
    fontStyle: "italic",
  },
  modalOverlay: {
    flex: 1,
    backgroundColor: "rgba(0,0,0,0.5)",
    justifyContent: "flex-end",
  },
  modalContent: {
    backgroundColor: colors.white,
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    maxHeight: "90%",
  },
  modalContentDark: {
    backgroundColor: dark.card,
  },
  modalHeader: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    padding: 16,
    borderBottomWidth: 1,
    borderBottomColor: colors.line,
  },
  modalTitle: {
    fontSize: 18,
    fontWeight: "600",
    color: colors.ink,
  },
  modalBody: {
    padding: 16,
  },
  evaluatingTeacher: {
    fontSize: 14,
    color: colors.muted,
    marginBottom: 16,
  },
  bold: {
    fontWeight: "600",
    color: colors.ink,
  },
  privacyNotice: {
    flexDirection: "row",
    alignItems: "center",
    backgroundColor: colors.brandSoft,
    padding: 12,
    borderRadius: 8,
    marginBottom: 20,
    gap: 8,
  },
  privacyText: {
    fontSize: 14,
    color: colors.brandDark,
  },
  criteriaInput: {
    marginBottom: 16,
  },
  criteriaInputLabel: {
    fontSize: 14,
    fontWeight: "500",
    color: colors.ink,
    marginBottom: 8,
  },
  averageContainer: {
    flexDirection: "row",
    justifyContent: "center",
    alignItems: "center",
    backgroundColor: colors.amberSoft,
    padding: 12,
    borderRadius: 8,
    marginBottom: 16,
    gap: 8,
  },
  averageLabel: {
    fontSize: 14,
    color: colors.amber,
  },
  averageValue: {
    fontSize: 18,
    fontWeight: "bold",
    color: colors.amber,
  },
  commentLabel: {
    fontSize: 14,
    fontWeight: "500",
    color: colors.ink,
    marginBottom: 8,
  },
  commentInput: {
    borderWidth: 1,
    borderColor: colors.line,
    borderRadius: 8,
    padding: 12,
    fontSize: 14,
    minHeight: 100,
    textAlignVertical: "top",
    color: colors.ink,
  },
  inputDark: {
    borderColor: colors.gray,
    backgroundColor: dark.card,
    color: dark.text,
  },
  charCount: {
    fontSize: 12,
    color: colors.muted,
    textAlign: "right",
    marginTop: 4,
    marginBottom: 16,
  },
  submitButton: {
    backgroundColor: colors.brand,
    padding: 16,
    borderRadius: 12,
    alignItems: "center",
    marginBottom: 32,
  },
  submitButtonDisabled: {
    backgroundColor: colors.muted,
  },
  submitButtonText: {
    color: colors.white,
    fontSize: 16,
    fontWeight: "600",
  },

  // ===== New teacher evaluation styles (like web) =====
  overviewCard: {
    backgroundColor: colors.white,
    margin: 16,
    borderRadius: 16,
    padding: 20,
    shadowColor: "#000",
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.05,
    shadowRadius: 8,
    elevation: 2,
  },
  overviewRatingSection: {
    alignItems: "center",
    marginBottom: 24,
  },
  bigRating: {
    fontSize: 56,
    fontWeight: "bold",
  },
  ratingBadge: {
    marginTop: 10,
    paddingHorizontal: 16,
    paddingVertical: 6,
    borderRadius: 16,
  },
  ratingBadgeText: {
    fontSize: 14,
    fontWeight: "600",
  },
  totalFeedbackText: {
    fontSize: 13,
    color: colors.muted,
    marginTop: 8,
  },
  criteriaProgressSection: {
    borderTopWidth: 1,
    borderTopColor: colors.line,
    paddingTop: 16,
  },
  criteriaProgressHeader: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    marginBottom: 16,
  },
  criteriaProgressTitle: {
    fontSize: 15,
    fontWeight: "600",
    color: colors.ink,
  },
  criteriaProgressRow: {
    marginBottom: 14,
  },
  criteriaProgressLabelRow: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    marginBottom: 6,
  },
  criteriaProgressLabel: {
    fontSize: 13,
    color: colors.muted,
  },
  criteriaProgressValue: {
    fontSize: 13,
    fontWeight: "600",
    color: colors.ink,
  },
  progressBarBg: {
    height: 8,
    backgroundColor: colors.page,
    borderRadius: 4,
    overflow: "hidden",
  },
  progressBarFill: {
    height: 8,
    borderRadius: 4,
  },
  quickStatsGrid: {
    flexDirection: "row",
    flexWrap: "wrap",
    paddingHorizontal: 12,
    gap: 8,
    marginBottom: 8,
  },
  quickStatCard: {
    backgroundColor: colors.white,
    borderRadius: 14,
    padding: 16,
    alignItems: "center",
    width: "48%",
    flexGrow: 1,
    shadowColor: "#000",
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.04,
    shadowRadius: 4,
    elevation: 1,
  },
  quickStatValue: {
    fontSize: 24,
    fontWeight: "bold",
    color: colors.ink,
    marginTop: 8,
  },
  quickStatLabel: {
    fontSize: 12,
    color: colors.muted,
    marginTop: 4,
    textAlign: "center",
  },
  feedbacksSectionHeader: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    marginBottom: 16,
  },
  noCommentsState: {
    alignItems: "center",
    paddingVertical: 32,
  },
  noCommentsText: {
    fontSize: 14,
    color: colors.muted,
    marginTop: 8,
  },
  classNameBadge: {
    backgroundColor: colors.page,
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: 6,
    borderWidth: 1,
    borderColor: colors.line,
  },
  classNameBadgeText: {
    fontSize: 11,
    color: colors.muted,
  },
  feedbackHeaderLeft: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
  },
});
