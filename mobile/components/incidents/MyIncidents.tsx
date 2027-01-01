import {
  View,
  Text,
  ScrollView,
  TouchableOpacity,
  RefreshControl,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { Ionicons } from "@expo/vector-icons";
import type { useMyIncidents } from "@/lib/incidents/use-my-incidents";
import { colors } from "@/lib/theme/colors";
import { IncidentCard } from "./IncidentCard";
import { IncidentDetailModal } from "./IncidentDetailModal";
import { ReportIncidentModal } from "./ReportIncidentModal";
import { styles } from "./list-styles";

interface Props {
  data: ReturnType<typeof useMyIncidents>;
  onBack: () => void;
  /** true: a screen with a back arrow and a floating button; false: a sheet */
  isScreen: boolean;
}

export function MyIncidents({ data, onBack, isScreen }: Props) {
  const {
    filteredIncidents,
    selectedIncident,
    isLoading,
    stats,
    filters,
    activeFilter,
    setActiveFilter,
    refresh,
    showReportModal,
    setShowReportModal,
    handleReportSubmit,
    showDetailModal,
    handleIncidentPress,
    closeDetail,
  } = data;

  return (
    <SafeAreaView style={styles.modalContainer}>
      {/* Header */}
      <View style={styles.modalHeader}>
        <TouchableOpacity
          onPress={onBack}
          style={styles.closeBtn}
          accessibilityRole="button"
          accessibilityLabel={isScreen ? "Quay lại" : "Đóng"}
        >
          <Ionicons
            name={isScreen ? "arrow-back" : "close"}
            size={24}
            color={isScreen ? colors.ink : colors.muted}
          />
        </TouchableOpacity>
        <Text style={styles.modalTitle}>Báo cáo sự cố</Text>
        <TouchableOpacity
          onPress={() => setShowReportModal(true)}
          style={styles.addBtn}
          accessibilityRole="button"
          accessibilityLabel="Thêm mới"
        >
          <Ionicons name="add-circle" size={28} color={colors.brandDark} />
        </TouchableOpacity>
      </View>

      <ScrollView
        style={{ flex: 1 }}
        contentContainerStyle={{ paddingBottom: 40 }}
        refreshControl={
          <RefreshControl
            refreshing={isLoading}
            onRefresh={refresh}
          />
        }
        showsVerticalScrollIndicator={false}
      >
        {/* Summary */}
        <View style={[styles.summaryCard, { backgroundColor: colors.brand }]}>
          <View style={styles.summaryContent}>
            <View style={styles.summaryMain}>
              <Text style={styles.summaryLabel}>Sự cố của tôi</Text>
              <Text style={styles.summaryTitle}>
                {stats.pending > 0
                  ? `${stats.pending} sự cố đang chờ xử lý`
                  : "Không có sự cố nào chờ xử lý"}
              </Text>
            </View>
          </View>
          <View style={styles.statsRow}>
            <View style={styles.statItem}>
              <Text style={styles.statValue}>{stats.total}</Text>
              <Text style={styles.statLabel}>Tổng số</Text>
            </View>
            <View style={styles.statDivider} />
            <View style={styles.statItem}>
              <Text style={styles.statValue}>{stats.inProgress}</Text>
              <Text style={styles.statLabel}>Đang xử lý</Text>
            </View>
            <View style={styles.statDivider} />
            <View style={styles.statItem}>
              <Text style={styles.statValue}>{stats.resolved}</Text>
              <Text style={styles.statLabel}>Đã xong</Text>
            </View>
          </View>
        </View>

        {/* Filter Tabs */}
        <View style={styles.filterContainer}>
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            contentContainerStyle={styles.filterScroll}
          >
            {filters.map((filter) => (
              <TouchableOpacity
                key={filter.key}
                style={[
                  styles.filterTab,
                  activeFilter === filter.key && styles.filterTabActive,
                ]}
                onPress={() => setActiveFilter(filter.key)}
              >
                <Text
                  style={[
                    styles.filterText,
                    activeFilter === filter.key && styles.filterTextActive,
                  ]}
                >
                  {filter.label}
                </Text>
                <View
                  style={[
                    styles.filterBadge,
                    activeFilter === filter.key &&
                    styles.filterBadgeActive,
                  ]}
                >
                  <Text
                    style={[
                      styles.filterBadgeText,
                      activeFilter === filter.key &&
                      styles.filterBadgeTextActive,
                    ]}
                  >
                    {filter.count}
                  </Text>
                </View>
              </TouchableOpacity>
            ))}
          </ScrollView>
        </View>

        {/* List */}
        <View style={styles.listContent}>
          {filteredIncidents.length === 0 ? (
            <View style={styles.emptyState}>
              <View style={[styles.emptyIcon, { backgroundColor: colors.graySoft }]}>
                <Ionicons
                  name="checkmark-circle"
                  size={48}
                  color={colors.green}
                />
              </View>
              <Text style={styles.emptyStateTitle}>
                {activeFilter === "all"
                  ? "Chưa có báo cáo sự cố nào"
                  : `Không có sự cố ${filters
                    .find((f) => f.key === activeFilter)
                    ?.label.toLowerCase()}`}
              </Text>
              <Text style={styles.emptyStateSubtitle}>
                Nếu gặp vấn đề, hãy nhấn nút + để báo cáo
              </Text>
            </View>
          ) : (
            filteredIncidents.map((incident) => (
              <IncidentCard
                key={incident._id}
                incident={incident}
                onPress={() => handleIncidentPress(incident)}
              />
            ))
          )}
        </View>
      </ScrollView>

      {isScreen && (
        <TouchableOpacity
          style={styles.fab}
          onPress={() => setShowReportModal(true)}
          activeOpacity={0.8}
          accessibilityRole="button"
          accessibilityLabel="Thêm mới"
        >
          <View style={[styles.fabGradient, { backgroundColor: colors.brand }]}>
            <Ionicons name="add" size={28} color={colors.white} />
          </View>
        </TouchableOpacity>
      )}

      {/* Report Modal */}
      <ReportIncidentModal
        visible={showReportModal}
        onClose={() => setShowReportModal(false)}
        onSubmit={handleReportSubmit}
        isLoading={isLoading}
      />

      {/* Detail Modal */}
      <IncidentDetailModal
        incident={selectedIncident}
        visible={showDetailModal}
        onClose={closeDetail}
      />
    </SafeAreaView>
  );
}
