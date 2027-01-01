import { useState } from "react";
import { ActivityIndicator, Alert, Modal, ScrollView, Text, TextInput, TouchableOpacity, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { feedbackErrorMessage } from "@/lib/feedback/ratings";
import {
  CRITERIA_LABELS,
  useFeedbackStore,
  type EvaluationCriteria,
  type PendingEvaluation,
} from "@/lib/stores/feedback-store";
import { colors, dark } from "@/lib/theme/colors";
import { useDark } from "@/lib/theme/use-dark";
import { StarRating } from "./StarRating";
import { styles } from "./rate-modal-styles";

const NO_STARS: EvaluationCriteria = {
  teachingQuality: 0,
  communication: 0,
  punctuality: 0,
  materialPreparation: 0,
  studentInteraction: 0,
};

interface Props {
  teacher: PendingEvaluation;
  visible: boolean;
  onClose: () => void;
}

export function RateTeacherModal({ teacher, visible, onClose }: Props) {
  const isDark = useDark();
  const { submitFeedback, fetchPendingEvaluations } = useFeedbackStore();
  const [criteria, setCriteria] = useState<EvaluationCriteria>(NO_STARS);
  const [comment, setComment] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const stars = Object.values(criteria);
  const isComplete = stars.every((n) => n > 0);
  const average = Math.round((stars.reduce((sum, n) => sum + n, 0) / stars.length) * 10) / 10;

  const handleSubmit = async () => {
    if (!isComplete) {
      Alert.alert("Lỗi", "Vui lòng đánh giá tất cả các tiêu chí");
      return;
    }

    setSubmitting(true);
    try {
      await submitFeedback({
        teacherId: teacher.teacher?._id,
        classId: teacher.classId,
        evaluationPeriodId: teacher.periodId,
        rating: average,
        criteria,
        comment: comment.trim() || undefined,
        anonymous: true,
        status: "submitted",
      });

      Alert.alert("Thành công", "Đánh giá đã được gửi thành công!");
      onClose();
    } catch (error: any) {
      const known = feedbackErrorMessage(error);
      Alert.alert("Chưa gửi được đánh giá", known.message);
      if (known.reload) {
        // Already rated, period closed, class left…: the list is out of date
        onClose();
        fetchPendingEvaluations();
      }
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Modal
      visible={visible}
      animationType="slide"
      transparent
      onRequestClose={() => onClose()}
    >
      <View style={styles.modalOverlay}>
        <View
          style={[styles.modalContent, isDark && styles.modalContentDark]}
        >
          <View style={styles.modalHeader}>
            <Text style={[styles.modalTitle, isDark && styles.textDark]}>
              Đánh giá giáo viên
            </Text>
            <TouchableOpacity onPress={() => onClose()} accessibilityRole="button" accessibilityLabel="Đóng">
              <Ionicons
                name="close"
                size={24}
                color={isDark ? dark.text : colors.ink}
              />
            </TouchableOpacity>
          </View>

          <ScrollView style={styles.modalBody}>
            <Text
              style={[styles.evaluatingTeacher, isDark && styles.textMuted]}
            >
              Đánh giá cho{" "}
              <Text style={[styles.bold, isDark && styles.textDark]}>
                {teacher.teacher?.name || "Giáo viên"}
              </Text>{" "}
              - {teacher.className}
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
                  emptyColor={isDark ? dark.muted : undefined}
                  value={criteria[key]}
                  onChange={(val) =>
                    setCriteria((prev) => ({ ...prev, [key]: val }))
                  }
                />
              </View>
            ))}

            {/* Average Display */}
            {isComplete && (
              <View style={styles.averageContainer}>
                <Text style={styles.averageLabel}>Điểm trung bình:</Text>
                <Text style={styles.averageValue}>
                  {average}/5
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
              placeholderTextColor={isDark ? dark.muted : colors.muted}
              multiline
              numberOfLines={4}
              maxLength={500}
              value={comment}
              onChangeText={setComment}
            />
            <Text style={[styles.charCount, isDark && styles.textMuted]}>{comment.length}/500</Text>

            {/* Submit Button */}
            <TouchableOpacity
              style={[
                styles.submitButton,
                (!isComplete || submitting) &&
                styles.submitButtonDisabled,
              ]}
              disabled={!isComplete || submitting}
              onPress={handleSubmit}
            >
              {submitting ? (
                <ActivityIndicator color={colors.white} />
              ) : (
                <Text style={styles.submitButtonText}>Gửi đánh giá</Text>
              )}
            </TouchableOpacity>
          </ScrollView>
        </View>
      </View>
    </Modal>
  );
}
