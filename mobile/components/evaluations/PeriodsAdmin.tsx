/** Evaluation periods, for the admin. */
import { useCallback, useEffect, useState } from "react";
import { ActivityIndicator, Alert, RefreshControl, ScrollView, Text, TouchableOpacity, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { Ionicons } from "@expo/vector-icons";
import api from "@/lib/api";
import { friendlyError } from "@/lib/errors";
import { periodBranchLabel, periodStatusConfig } from "@/lib/feedback/periods";
import { formatDateVN } from "@/lib/format/date";
import { useBranchesStore } from "@/lib/stores/branches-store";
import { colors } from "@/lib/theme/colors";
import { styles } from "./admin-styles";
import type { EvaluationPeriod } from "./admin-types";
import { PeriodModal } from "./PeriodModal";
import { PeriodStats } from "./PeriodStats";

export function PeriodsAdmin() {
  const { branches, fetchBranches } = useBranchesStore();
  const [periods, setPeriods] = useState<EvaluationPeriod[]>([]);
  const [statsOf, setStatsOf] = useState<EvaluationPeriod | null>(null);
  const [loading, setLoading] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [showModal, setShowModal] = useState(false);
  const [editingPeriod, setEditingPeriod] = useState<EvaluationPeriod | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  const fetchPeriods = useCallback(async () => {
    try {
      if (!refreshing) setLoading(true);
      const response = await api.get("/feedback/periods");
      setPeriods(response.data);
    } catch (error) {
      console.error("Error fetching periods:", error);
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [refreshing]);

  useEffect(() => {
    fetchBranches();
    fetchPeriods();
  }, []);

  const onRefresh = () => {
    setRefreshing(true);
    fetchPeriods();
  };

  const handleCreatePeriod = () => {
    setEditingPeriod(null);
    setShowModal(true);
  };

  const handleEditPeriod = (period: EvaluationPeriod) => {
    setEditingPeriod(period);
    setShowModal(true);
  };

  const handleDeletePeriod = (period: EvaluationPeriod) => {
    Alert.alert(
      "Xác nhận xóa",
      `Bạn có chắc muốn xóa kỳ đánh giá "${period.name}"?\nTất cả đánh giá trong kỳ này cũng sẽ bị xóa.`,
      [
        { text: "Hủy", style: "cancel" },
        {
          text: "Xóa",
          style: "destructive",
          onPress: async () => {
            try {
              await api.delete(`/feedback/periods/${period._id}`);
              fetchPeriods();
              Alert.alert("Thành công", "Đã xóa kỳ đánh giá");
            } catch (error) {
              Alert.alert("Lỗi", friendlyError(error, "Không thể xóa kỳ đánh giá"));
            }
          },
        },
      ],
    );
  };

  const handleSavePeriod = async (data: Record<string, unknown>) => {
    try {
      setIsSubmitting(true);
      if (editingPeriod) {
        await api.patch(`/feedback/periods/${editingPeriod._id}`, data);
        Alert.alert("Thành công", "Đã cập nhật kỳ đánh giá");
      } else {
        await api.post("/feedback/periods", data);
        Alert.alert("Thành công", "Đã tạo kỳ đánh giá mới");
      }
      setShowModal(false);
      fetchPeriods();
    } catch (error) {
      Alert.alert(
        "Lỗi",
        friendlyError(error, "Không thể lưu kỳ đánh giá"),
      );
    } finally {
      setIsSubmitting(false);
    }
  };

  if (statsOf) return <PeriodStats period={statsOf} onBack={() => setStatsOf(null)} />;

  return (
    <SafeAreaView style={styles.container} edges={["bottom"]}>
      {/* Add Button */}
      <TouchableOpacity style={styles.fab} onPress={handleCreatePeriod} accessibilityRole="button" accessibilityLabel="Thêm mới">
        <Ionicons name="add" size={28} color={colors.white} />
      </TouchableOpacity>

      {loading && !refreshing ? (
        <View style={styles.loadingContainer}>
          <ActivityIndicator size="large" color={colors.brandDark} />
        </View>
      ) : periods.length === 0 ? (
        <View style={styles.emptyContainer}>
          <Ionicons name="calendar-outline" size={64} color={colors.line} />
          <Text style={styles.emptyTitle}>Chưa có kỳ đánh giá</Text>
          <Text style={styles.emptySubtitle}>
            Nhấn + để tạo kỳ đánh giá đầu tiên
          </Text>
        </View>
      ) : (
        <ScrollView
          style={{ flex: 1 }}
          showsVerticalScrollIndicator={false}
          refreshControl={
            <RefreshControl refreshing={refreshing} onRefresh={onRefresh} />
          }
        >
          <View style={styles.periodsList}>
            {periods.map((period) => {
              const statusConfig = periodStatusConfig(period.status);
              const branchName = periodBranchLabel(period.branchId, branches);

              return (
                <View key={period._id} style={styles.periodCard}>
                  <View style={styles.periodHeader}>
                    <View style={{ flex: 1 }}>
                      <Text style={styles.periodName}>{period.name}</Text>
                      <Text style={styles.periodBranch}>{branchName}</Text>
                    </View>
                    <View
                      style={[
                        styles.statusBadge,
                        { backgroundColor: statusConfig.bg },
                      ]}
                    >
                      <Text
                        style={[
                          styles.statusText,
                          { color: statusConfig.color },
                        ]}
                      >
                        {statusConfig.label}
                      </Text>
                    </View>
                  </View>

                  <View style={styles.periodDates}>
                    <Ionicons
                      name="calendar-outline"
                      size={16}
                      color={colors.muted}
                    />
                    <Text style={styles.periodDateText}>
                      {formatDateVN(period.startDate)} -{" "}
                      {formatDateVN(period.endDate)}
                    </Text>
                  </View>

                  {period.description && (
                    <Text style={styles.periodDescription} numberOfLines={2}>
                      {period.description}
                    </Text>
                  )}

                  <View style={styles.periodActions}>
                    <TouchableOpacity
                      style={styles.actionButton}
                      onPress={() => setStatsOf(period)}
                    >
                      <Ionicons name="stats-chart" size={18} color={colors.brandDark} />
                      <Text style={styles.actionButtonText}>Thống kê</Text>
                    </TouchableOpacity>
                    <TouchableOpacity
                      style={styles.actionButton}
                      onPress={() => handleEditPeriod(period)}
                    >
                      <Ionicons
                        name="create-outline"
                        size={18}
                        color={colors.muted}
                      />
                      <Text style={styles.actionButtonText}>Sửa</Text>
                    </TouchableOpacity>
                    <TouchableOpacity
                      style={styles.actionButton}
                      onPress={() => handleDeletePeriod(period)}
                    >
                      <Ionicons
                        name="trash-outline"
                        size={18}
                        color={colors.red}
                      />
                      <Text
                        style={[styles.actionButtonText, { color: colors.red }]}
                      >
                        Xóa
                      </Text>
                    </TouchableOpacity>
                  </View>
                </View>
              );
            })}
          </View>
        </ScrollView>
      )}

      {/* Period Modal */}
      <PeriodModal
        visible={showModal}
        onClose={() => setShowModal(false)}
        onSubmit={handleSavePeriod}
        period={editingPeriod}
        branches={branches}
        isLoading={isSubmitting}
      />
    </SafeAreaView>
  );
}
