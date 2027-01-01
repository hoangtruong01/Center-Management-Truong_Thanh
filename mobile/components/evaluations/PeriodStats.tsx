/** Ratings of one period, class by class. */
import { useEffect, useState } from "react";
import { ActivityIndicator, FlatList, Text, TouchableOpacity, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { Ionicons } from "@expo/vector-icons";
import api from "@/lib/api";
import { classRating, NO_CLASS_RATING, NO_CLASS_TEACHER } from "@/lib/feedback/periods";
import { formatDateVN } from "@/lib/format/date";
import { decimalText } from "@/lib/format/numbers";
import { colors } from "@/lib/theme/colors";
import { styles } from "./admin-styles";
import type { ClassStatistic, EvaluationPeriod } from "./admin-types";

const renderStars = (rating: number) => {
  const stars = [];
  const fullStars = Math.floor(rating);
  const hasHalf = rating - fullStars >= 0.5;

  for (let i = 0; i < 5; i++) {
    if (i < fullStars) {
      stars.push(<Ionicons key={i} name="star" size={14} color={colors.amber} />);
    } else if (i === fullStars && hasHalf) {
      stars.push(
        <Ionicons key={i} name="star-half" size={14} color={colors.amber} />,
      );
    } else {
      stars.push(
        <Ionicons key={i} name="star-outline" size={14} color={colors.muted} />,
      );
    }
  }
  return <View style={styles.starsRow}>{stars}</View>;
};

export function PeriodStats({ period, onBack }: { period: EvaluationPeriod; onBack: () => void }) {
  const [classStats, setClassStats] = useState<ClassStatistic[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let open = true;
    api
      .get("/feedback/statistics/by-class", { params: { periodId: period._id } })
      .then(({ data }) => open && setClassStats(data.byClass || data || []))
      .catch((error) => console.error("Error fetching stats:", error))
      .finally(() => open && setLoading(false));
    return () => {
      open = false;
    };
  }, [period._id]);

  return (
    <SafeAreaView style={styles.container} edges={["bottom"]}>
      <View style={styles.statsHeader}>
        <TouchableOpacity
          style={styles.backButton}
          onPress={onBack}
          accessibilityRole="button"
          accessibilityLabel="Quay lại"
        >
          <Ionicons name="arrow-back" size={24} color={colors.ink} />
        </TouchableOpacity>
        <View style={{ flex: 1 }}>
          <Text style={styles.statsTitle}>{period.name}</Text>
          <Text style={styles.statsSubtitle}>
            {formatDateVN(period.startDate)} -{" "}
            {formatDateVN(period.endDate)}
          </Text>
        </View>
      </View>

      {loading ? (
        <View style={styles.loadingContainer}>
          <ActivityIndicator size="large" color={colors.brandDark} />
        </View>
      ) : classStats.length === 0 ? (
        <View style={styles.emptyContainer}>
          <Ionicons name="analytics-outline" size={64} color={colors.line} />
          <Text style={styles.emptyTitle}>Chưa có đánh giá</Text>
          <Text style={styles.emptySubtitle}>
            Chưa có học sinh nào gửi đánh giá trong kỳ này
          </Text>
        </View>
      ) : (
        <FlatList
          data={classStats}
          keyExtractor={(item) => item.classId}
          contentContainerStyle={styles.statsList}
          renderItem={({ item }) => {
            const rating = classRating(item);
            return (
            <View style={styles.classStatCard}>
              <View style={styles.classStatHeader}>
                <View style={[styles.classStatIcon, { backgroundColor: colors.brand }]}>
                  <Text style={styles.classStatIconText}>
                    {item.className.charAt(0)}
                  </Text>
                </View>
                <View style={{ flex: 1 }}>
                  <Text style={styles.classStatName}>{item.className}</Text>
                  <Text style={styles.classStatInfo}>
                    {item.totalEvaluated} đánh giá • {item.evaluationRate}%
                    hoàn thành
                  </Text>
                </View>
              </View>

              <View style={styles.teachersList}>
                <View style={styles.teacherStatRow}>
                  <Text style={styles.teacherName}>{item.teacherName || NO_CLASS_TEACHER}</Text>
                  {rating === null ? (
                    <Text style={styles.noRatingText}>{NO_CLASS_RATING}</Text>
                  ) : (
                    <View style={styles.teacherRating}>
                      {renderStars(rating)}
                      <Text style={styles.ratingText}>{decimalText(rating, 1)}</Text>
                    </View>
                  )}
                </View>
              </View>
            </View>
            );
          }}
        />
      )}
    </SafeAreaView>
  );
}
