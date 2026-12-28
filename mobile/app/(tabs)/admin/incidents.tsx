import { useEffect, useState } from "react";
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  TouchableOpacity,
  RefreshControl,
  FlatList,
  ActivityIndicator,
  Alert,
  Modal,
  TextInput,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { Ionicons } from "@expo/vector-icons";
import {
  useIncidentsStore,
  type Incident as StoreIncident,
  type IncidentStatus,
} from "@/lib/stores";
import { colors } from "@/lib/theme/colors";

type IncidentType =
  | "bug_error"
  | "ui_issue"
  | "feature_request"
  | "data_issue"
  | "other";

const statusConfig: Record<
  string,
  { label: string; color: string; bg: string; icon: string }
> = {
  pending: {
    label: "Chờ xử lý",
    color: colors.amber,
    bg: colors.amberSoft,
    icon: "time",
  },
  in_progress: {
    label: "Đang xử lý",
    color: colors.brandDark,
    bg: colors.brandSoft,
    icon: "construct",
  },
  resolved: {
    label: "Đã giải quyết",
    color: colors.green,
    bg: colors.greenSoft,
    icon: "checkmark-circle",
  },
  rejected: {
    label: "Đã từ chối",
    color: colors.muted,
    bg: colors.page,
    icon: "close-circle",
  },
};

const typeConfig: Record<
  string,
  { label: string; icon: string; color: string }
> = {
  bug_error: { label: "Lỗi hệ thống", icon: "bug", color: colors.red },
  ui_issue: { label: "Lỗi giao diện", icon: "desktop", color: colors.violet },
  feature_request: {
    label: "Yêu cầu tính năng",
    icon: "bulb",
    color: colors.green,
  },
  data_issue: { label: "Lỗi dữ liệu", icon: "server", color: colors.amber },
  performance_issue: {
    label: "Hiệu suất chậm",
    icon: "speedometer",
    color: colors.brandDark,
  },
  login_issue: { label: "Lỗi đăng nhập", icon: "log-in", color: colors.violet },
  payment_issue: { label: "Vấn đề thanh toán", icon: "card", color: colors.green },
  other: { label: "Khác", icon: "help-circle", color: colors.muted },
};

const priorityConfig: Record<
  string,
  { label: string; color: string; bg: string }
> = {
  low: { label: "Thấp", color: colors.green, bg: colors.greenSoft },
  medium: { label: "Trung bình", color: colors.amber, bg: colors.amberSoft },
  high: { label: "Cao", color: colors.red, bg: colors.redSoft },
  critical: { label: "Nghiêm trọng", color: colors.red, bg: colors.redSoft },
};

const statusTabs = [
  { key: "all", label: "Tất cả" },
  { key: "pending", label: "Chờ xử lý" },
  { key: "in_progress", label: "Đang xử lý" },
  { key: "resolved", label: "Đã xử lý" },
];

export default function AdminIncidentsScreen() {
  const { incidents, fetchIncidents, updateIncident, isLoading } =
    useIncidentsStore();
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [selectedStatus, setSelectedStatus] = useState("all");
  const [selectedIncident, setSelectedIncident] =
    useState<StoreIncident | null>(null);
  const [isDetailVisible, setIsDetailVisible] = useState(false);
  const [resolution, setResolution] = useState("");

  useEffect(() => {
    fetchIncidents();
  }, []);

  const onRefresh = async () => {
    setIsRefreshing(true);
    await fetchIncidents();
    setIsRefreshing(false);
  };

  const filteredIncidents = incidents.filter((incident) =>
    selectedStatus === "all" ? true : incident.status === selectedStatus,
  );

  // Calculate stats
  const stats = {
    total: incidents.length,
    pending: incidents.filter((i) => i.status === "pending").length,
    inProgress: incidents.filter((i) => i.status === "in_progress").length,
    resolved: incidents.filter(
      (i) => i.status === "resolved" || i.status === "rejected",
    ).length,
  };

  const handleUpdateStatus = async (
    incident: StoreIncident,
    newStatus: IncidentStatus,
  ) => {
    try {
      // "Từ chối": send the note the admin just typed (the box is prefilled
      // with the old note), so the BE tells the reporter the current reason.
      const note = resolution.trim();
      await updateIncident(incident._id, {
        status: newStatus,
        ...(newStatus === "rejected" && note ? { adminNote: note } : {}),
      });

      // BE (21fa44d) notifies the reporter itself on a status change, with a
      // generic lock-screen text; the app must not send its own.
      Alert.alert("Thành công", "Đã cập nhật trạng thái sự cố");
      setIsDetailVisible(false);
    } catch (error) {
      Alert.alert("Lỗi", "Không thể cập nhật trạng thái");
    }
  };

  const handleResolve = async () => {
    if (!selectedIncident) return;

    if (!resolution.trim()) {
      Alert.alert("Lỗi", "Vui lòng nhập nội dung giải quyết");
      return;
    }

    try {
      await updateIncident(selectedIncident._id, {
        status: "resolved",
        adminNote: resolution,
      });

      // BE (21fa44d) notifies the reporter itself on a status change, with a
      // generic lock-screen text; the app must not send its own.
      Alert.alert("Thành công", "Đã giải quyết sự cố");
      setIsDetailVisible(false);
      setResolution("");
    } catch (error) {
      Alert.alert("Lỗi", "Không thể cập nhật sự cố");
    }
  };

  const openDetail = (incident: StoreIncident) => {
    setSelectedIncident(incident);
    setResolution(incident.adminNote || "");
    setIsDetailVisible(true);
  };

  // Helper to get reporter info
  const getReporterName = (incident: StoreIncident): string => {
    if (typeof incident.reporterId === "object" && incident.reporterId?.name) {
      return incident.reporterId.name;
    }
    return incident.reporterName || "Không xác định";
  };

  const getReporterRole = (incident: StoreIncident): string => {
    if (typeof incident.reporterId === "object" && incident.reporterId?.role) {
      return incident.reporterId.role;
    }
    return incident.reporterRole || "user";
  };

  const renderIncidentCard = ({ item: incident }: { item: StoreIncident }) => {
    const status = statusConfig[incident.status] || statusConfig.pending;
    const type = typeConfig[incident.type] || typeConfig.other;
    
    return (
      <TouchableOpacity
        style={styles.incidentCard}
        onPress={() => openDetail(incident)}
        activeOpacity={0.7}
      >
        <View style={styles.cardHeader}>
          <View
            style={[styles.typeIcon, { backgroundColor: `${type.color}20` }]}
          >
            <Ionicons name={type.icon as any} size={20} color={type.color} />
          </View>
          <View style={styles.cardHeaderInfo}>
            <Text style={styles.incidentTitle} numberOfLines={1}>
              {type.label}
            </Text>
            <Text style={styles.incidentType}>{incident.platform}</Text>
          </View>
          <View style={[styles.statusBadge, { backgroundColor: status.bg }]}>
            <Ionicons
              name={status.icon as any}
              size={12}
              color={status.color}
            />
            <Text style={[styles.statusText, { color: status.color }]}>
              {status.label}
            </Text>
          </View>
        </View>

        {incident.description && (
          <Text style={styles.incidentDescription} numberOfLines={2}>
            {incident.description}
          </Text>
        )}

        <View style={styles.cardFooter}>
          <View style={styles.footerLeft}>
            <View style={styles.reporterInfo}>
              <Ionicons name="person-outline" size={14} color={colors.muted} />
              <Text style={styles.reporterText}>
                {getReporterName(incident)} ({getReporterRole(incident)})
              </Text>
            </View>
            {incident.createdAt && (
              <Text style={styles.dateText}>
                {new Date(incident.createdAt).toLocaleDateString("vi-VN")}
              </Text>
            )}
          </View>
        </View>
      </TouchableOpacity>
    );
  };

  return (
    <SafeAreaView style={styles.container} edges={["left", "right"]}>
      {/* Header */}
      <View style={[styles.header, { backgroundColor: colors.brand }]}>
        <View style={styles.headerContent}>
          <Ionicons name="bug" size={28} color={colors.white} />
          <View style={styles.headerInfo}>
            <Text style={styles.headerValue}>{stats.total}</Text>
            <Text style={styles.headerSubtitle}>
              Sự cố • {stats.pending} chờ xử lý
            </Text>
          </View>
        </View>
      </View>

      <View style={{ backgroundColor: colors.page }}>
        {/* Stats Cards */}
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          style={styles.statsScrollView}
          contentContainerStyle={[
            styles.statsContainer,
            { alignItems: "center" } 
          ]}
        >
          <View style={[styles.statCard, { borderColor: colors.brand }]}>
            <Text style={[styles.statValue, { color: colors.brandDark }]}>
              {stats.total}
            </Text>
            <Text style={styles.statLabel}>Tổng số</Text>
          </View>
          <View style={[styles.statCard, { borderColor: colors.amber }]}>
            <Text style={[styles.statValue, { color: colors.amber }]}>
              {stats.pending}
            </Text>
            <Text numberOfLines={1} style={styles.statLabel}>Chờ xử lý</Text>
          </View>
          <View style={[styles.statCard, { borderColor: colors.brand }]}>
            <Text style={[styles.statValue, { color: colors.brandDark }]}>
              {stats.inProgress}
            </Text>
            <Text numberOfLines={1} style={styles.statLabel}>Đang xử lý</Text>
          </View>
          <View style={[styles.statCard, { borderColor: colors.green }]}>
            <Text style={[styles.statValue, { color: colors.green }]}>
              {stats.resolved}
            </Text>
            <Text numberOfLines={1} style={styles.statLabel}>Đã xử lý</Text>
          </View>
        </ScrollView>

        {/* Status Tabs */}
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          style={styles.tabsScrollView}
          contentContainerStyle={[
            styles.statsContainer,
            { alignItems: "center" }
          ]}
        >
          {statusTabs.map((tab) => (
            <TouchableOpacity
              key={tab.key}
              style={[
                styles.statusTab,
                selectedStatus === tab.key && styles.statusTabActive,
              ]}
              onPress={() => setSelectedStatus(tab.key)}
            >
              <Text
                style={[
                  styles.statusTabText,
                  selectedStatus === tab.key && styles.statusTabTextActive,
                ]}
              >
                {tab.label}
              </Text>
            </TouchableOpacity>
          ))}
        </ScrollView>
      </View>

      {/* Incidents List */}
      {isLoading && !isRefreshing ? (
        <View style={styles.loadingContainer}>
          <ActivityIndicator size="large" color={colors.brandDark} />
          <Text style={styles.loadingText}>Đang tải...</Text>
        </View>
      ) : (
        <FlatList
          data={filteredIncidents}
          renderItem={renderIncidentCard}
          keyExtractor={(item) => item._id}
          contentContainerStyle={styles.listContent}
          showsVerticalScrollIndicator={false}
          refreshControl={
            <RefreshControl refreshing={isRefreshing} onRefresh={onRefresh} />
          }
          ListEmptyComponent={() => (
            <View style={styles.emptyContainer}>
              <Ionicons
                name="checkmark-circle-outline"
                size={48}
                color={colors.green}
              />
              <Text style={styles.emptyText}>Không có sự cố nào cần xử lý</Text>
            </View>
          )}
        />
      )}

      {/* Detail Modal */}
      <Modal
        visible={isDetailVisible}
        animationType="slide"
        presentationStyle="pageSheet"
        onRequestClose={() => setIsDetailVisible(false)}
      >
        <SafeAreaView style={styles.modalContainer}>
          <View style={styles.modalHeader}>
            <TouchableOpacity onPress={() => setIsDetailVisible(false)} accessibilityRole="button" accessibilityLabel="Đóng">
              <Ionicons name="close" size={24} color={colors.ink} />
            </TouchableOpacity>
            <Text style={styles.modalTitle}>Chi tiết sự cố</Text>
            <View style={{ width: 24 }} />
          </View>

          {selectedIncident && (
            <ScrollView style={styles.modalContent}>
              {/* Incident Info */}
              <View style={styles.incidentHeader}>
                <View
                  style={[
                    styles.typeIconLarge,
                    {
                      backgroundColor: `${
                        typeConfig[selectedIncident.type]?.color || colors.muted
                      }20`,
                    },
                  ]}
                >
                  <Ionicons
                    name={
                      (typeConfig[selectedIncident.type]?.icon as any) ||
                      "help-circle"
                    }
                    size={32}
                    color={
                      typeConfig[selectedIncident.type]?.color || colors.muted
                    }
                  />
                </View>
                <Text style={styles.modalIncidentTitle}>
                  {typeConfig[selectedIncident.type]?.label || "Sự cố"}
                </Text>
                <View
                  style={[
                    styles.statusBadgeLarge,
                    {
                      backgroundColor:
                        statusConfig[selectedIncident.status]?.bg || colors.page,
                    },
                  ]}
                >
                  <Text
                    style={[
                      styles.statusTextLarge,
                      {
                        color:
                          statusConfig[selectedIncident.status]?.color ||
                          colors.muted,
                      },
                    ]}
                  >
                    {statusConfig[selectedIncident.status]?.label ||
                      "Không xác định"}
                  </Text>
                </View>
              </View>

              {/* Description */}
              <View style={styles.section}>
                <Text style={styles.sectionTitle}>Mô tả</Text>
                <Text style={styles.descriptionText}>
                  {selectedIncident.description || "Không có mô tả"}
                </Text>
              </View>

              {/* Reporter Info */}
              <View style={styles.section}>
                <Text style={styles.sectionTitle}>Người báo cáo</Text>
                <View style={styles.reporterCard}>
                  <View style={styles.reporterAvatar}>
                    <Text style={styles.reporterAvatarText}>
                      {getReporterName(selectedIncident).charAt(0) || "?"}
                    </Text>
                  </View>
                  <View style={styles.reporterDetails}>
                    <Text style={styles.reporterName}>
                      {getReporterName(selectedIncident)}
                    </Text>
                    <Text style={styles.reporterEmail}>
                      {selectedIncident.reporterEmail || ""}
                    </Text>
                    <Text style={styles.reporterRole}>
                      {getReporterRole(selectedIncident)}
                    </Text>
                  </View>
                </View>
              </View>

              {/* Resolution Input */}
              {selectedIncident.status !== "resolved" &&
                selectedIncident.status !== "rejected" && (
                  <View style={styles.section}>
                    <Text style={styles.sectionTitle}>Ghi chú xử lý</Text>
                    <TextInput
                      style={styles.resolutionInput}
                      value={resolution}
                      onChangeText={setResolution}
                      placeholder="Nhập nội dung giải quyết..."
                      placeholderTextColor={colors.muted}
                      multiline
                      numberOfLines={4}
                    />
                  </View>
                )}

              {/* Show resolution if exists */}
              {selectedIncident.adminNote && (
                <View style={styles.section}>
                  <Text style={styles.sectionTitle}>Ghi chú admin</Text>
                  <View style={styles.resolutionCard}>
                    <Ionicons
                      name="checkmark-circle"
                      size={20}
                      color={colors.green}
                    />
                    <Text style={styles.resolutionText}>
                      {selectedIncident.adminNote}
                    </Text>
                  </View>
                </View>
              )}

              {/* Action Buttons */}
              <View style={styles.actionButtons}>
                {selectedIncident.status === "pending" && (
                  <TouchableOpacity
                    style={[
                      styles.actionButton,
                      { backgroundColor: colors.brandSoft },
                    ]}
                    onPress={() =>
                      handleUpdateStatus(selectedIncident, "in_progress")
                    }
                  >
                    <Ionicons name="construct" size={20} color={colors.brandDark} />
                    <Text
                      style={[styles.actionButtonText, { color: colors.brandDark }]}
                    >
                      Bắt đầu xử lý
                    </Text>
                  </TouchableOpacity>
                )}

                {selectedIncident.status === "in_progress" && (
                  <TouchableOpacity
                    style={[
                      styles.actionButton,
                      { backgroundColor: colors.greenSoft },
                    ]}
                    onPress={handleResolve}
                  >
                    <Ionicons
                      name="checkmark-circle"
                      size={20}
                      color={colors.green}
                    />
                    <Text
                      style={[styles.actionButtonText, { color: colors.green }]}
                    >
                      Đánh dấu đã xử lý
                    </Text>
                  </TouchableOpacity>
                )}

                {selectedIncident.status === "in_progress" && (
                  <TouchableOpacity
                    style={[
                      styles.actionButton,
                      { backgroundColor: colors.redSoft },
                    ]}
                    onPress={() =>
                      handleUpdateStatus(selectedIncident, "rejected")
                    }
                  >
                    <Ionicons name="close-circle" size={20} color={colors.red} />
                    <Text
                      style={[styles.actionButtonText, { color: colors.red }]}
                    >
                      Từ chối
                    </Text>
                  </TouchableOpacity>
                )}
              </View>
            </ScrollView>
          )}
        </SafeAreaView>
      </Modal>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: colors.page,
  },
  // Header
  header: {
    paddingTop: 16,
    paddingBottom: 20,
    paddingHorizontal: 20,
    borderBottomLeftRadius: 24,
    borderBottomRightRadius: 24,
  },
  headerContent: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
  },
  headerInfo: {
    flex: 1,
  },
  headerValue: {
    fontSize: 28,
    fontWeight: "700",
    color: colors.white,
  },
  headerTitle: {
    fontSize: 22,
    fontWeight: "700",
    color: colors.white,
  },
  headerSubtitle: {
    fontSize: 14,
    color: "rgba(255,255,255,0.8)",
    marginTop: 4,
  },
  // Stats
  statsScrollView: {
    marginTop: 16,
  },
  statsContainer: {
    paddingHorizontal: 16,
    gap: 12,
  },
  // statCard: {
  //   backgroundColor: "#FFFFFF",
  //   borderRadius: 14,
  //   padding: 14,
  //   minWidth: 75,
  //   alignItems: "center",
  //   borderWidth: 2,
  //   shadowColor: "#000",
  //   shadowOffset: { width: 0, height: 1 },
  //   shadowOpacity: 0.05,
  //   shadowRadius: 4,
  //   elevation: 2,
  // },
  statCard: {
  height: 40,            
  flexDirection: "row",
  alignItems: "center",
  gap: 6,
  paddingHorizontal: 12,
  borderRadius: 14,
  backgroundColor: colors.white,
  borderWidth: 2,
},
  statValue: {
    fontSize: 18,
    fontWeight: "700",
    lineHeight: 20,
  },
  statLabel: {
    fontSize: 12,
    color: colors.muted,
    // marginTop: 4,
    // textAlign: "center",
  },
  // Tabs
  tabsScrollView: {
    marginVertical: 12,
  },
  tabsContainer: {
    paddingHorizontal: 16,
    gap: 8,
  },
  // statusTab: {
  //   paddingHorizontal: 16,
  //   paddingVertical: 8,
  //   borderRadius: 20,
  //   backgroundColor: "#FFFFFF",
  //   marginRight: 8,
  // },
  statusTab: {
  height: 42  ,              
  paddingHorizontal: 16,
  justifyContent: "center",
  borderRadius: 14,
  backgroundColor: colors.white,
},
  statusTabActive: {
    backgroundColor: colors.brand,
  },
  statusTabText: {
    fontSize: 13,
    fontWeight: "600",
    color: colors.muted,
  },
  statusTabTextActive: {
    color: colors.white,
  },
  // List
  listContent: {
    paddingHorizontal: 16,
    paddingBottom: 32,
  },
  incidentCard: {
    backgroundColor: colors.white,
    borderRadius: 16,
    padding: 16,
    marginBottom: 12,
    shadowColor: "#000",
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.05,
    shadowRadius: 8,
    elevation: 2,
  },
  cardHeader: {
    flexDirection: "row",
    alignItems: "center",
  },
  typeIcon: {
    width: 40,
    height: 40,
    borderRadius: 10,
    justifyContent: "center",
    alignItems: "center",
    marginRight: 12,
  },
  cardHeaderInfo: {
    flex: 1,
  },
  incidentTitle: {
    fontSize: 15,
    fontWeight: "600",
    color: colors.ink,
  },
  incidentType: {
    fontSize: 12,
    color: colors.muted,
    marginTop: 2,
  },
  statusBadge: {
    flexDirection: "row",
    alignItems: "center",
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 12,
    gap: 4,
  },
  statusText: {
    fontSize: 11,
    fontWeight: "600",
  },
  incidentDescription: {
    fontSize: 13,
    color: colors.muted,
    marginTop: 12,
    lineHeight: 20,
  },
  cardFooter: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    marginTop: 12,
    paddingTop: 12,
    borderTopWidth: 1,
    borderTopColor: colors.line,
  },
  footerLeft: {
    flex: 1,
  },
  reporterInfo: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
  },
  reporterText: {
    fontSize: 12,
    color: colors.muted,
  },
  dateText: {
    fontSize: 11,
    color: colors.muted,
    marginTop: 4,
  },
  priorityBadge: {
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 12,
  },
  priorityText: {
    fontSize: 11,
    fontWeight: "600",
  },
  // Loading & Empty
  loadingContainer: {
    flex: 1,
    justifyContent: "center",
    alignItems: "center",
  },
  loadingText: {
    marginTop: 12,
    fontSize: 14,
    color: colors.muted,
  },
  emptyContainer: {
    justifyContent: "center",
    alignItems: "center",
    paddingTop: 40,
  },
  emptyText: {
    fontSize: 14,
    color: colors.green,
    marginTop: 12,
    fontWeight: "600",
  },
  // Modal
  modalContainer: {
    flex: 1,
    backgroundColor: colors.white,
  },
  modalHeader: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: 16,
    paddingVertical: 12,
    borderBottomWidth: 1,
    borderBottomColor: colors.line,
  },
  modalTitle: {
    fontSize: 17,
    fontWeight: "600",
    color: colors.ink,
  },
  modalContent: {
    flex: 1,
    padding: 20,
  },
  incidentHeader: {
    alignItems: "center",
    marginBottom: 24,
  },
  typeIconLarge: {
    width: 64,
    height: 64,
    borderRadius: 16,
    justifyContent: "center",
    alignItems: "center",
    marginBottom: 12,
  },
  modalIncidentTitle: {
    fontSize: 18,
    fontWeight: "700",
    color: colors.ink,
    textAlign: "center",
    marginBottom: 12,
  },
  statusBadgeLarge: {
    paddingHorizontal: 16,
    paddingVertical: 6,
    borderRadius: 16,
  },
  statusTextLarge: {
    fontSize: 14,
    fontWeight: "600",
  },
  section: {
    marginBottom: 20,
  },
  sectionTitle: {
    fontSize: 14,
    fontWeight: "600",
    color: colors.ink,
    marginBottom: 8,
  },
  descriptionText: {
    fontSize: 15,
    color: colors.muted,
    lineHeight: 22,
    backgroundColor: colors.page,
    padding: 14,
    borderRadius: 12,
  },
  reporterCard: {
    flexDirection: "row",
    alignItems: "center",
    backgroundColor: colors.page,
    padding: 14,
    borderRadius: 12,
  },
  reporterAvatar: {
    width: 48,
    height: 48,
    borderRadius: 24,
    backgroundColor: colors.brandSoft,
    justifyContent: "center",
    alignItems: "center",
    marginRight: 12,
  },
  reporterAvatarText: {
    fontSize: 20,
    fontWeight: "700",
    color: colors.brandDark,
  },
  reporterDetails: {
    flex: 1,
  },
  reporterName: {
    fontSize: 15,
    fontWeight: "600",
    color: colors.ink,
  },
  reporterEmail: {
    fontSize: 13,
    color: colors.muted,
    marginTop: 2,
  },
  reporterRole: {
    fontSize: 12,
    color: colors.muted,
    marginTop: 2,
    textTransform: "capitalize",
  },
  resolutionInput: {
    backgroundColor: colors.page,
    borderRadius: 12,
    padding: 14,
    fontSize: 15,
    color: colors.ink,
    height: 100,
    textAlignVertical: "top",
    borderWidth: 1,
    borderColor: colors.line,
  },
  resolutionCard: {
    flexDirection: "row",
    alignItems: "flex-start",
    backgroundColor: colors.greenSoft,
    padding: 14,
    borderRadius: 12,
    gap: 10,
  },
  resolutionText: {
    flex: 1,
    fontSize: 14,
    color: colors.green,
    lineHeight: 20,
  },
  actionButtons: {
    gap: 12,
    marginTop: 8,
    marginBottom: 32,
  },
  actionButton: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    padding: 14,
    borderRadius: 12,
    gap: 8,
  },
  actionButtonText: {
    fontSize: 15,
    fontWeight: "600",
  },
});
