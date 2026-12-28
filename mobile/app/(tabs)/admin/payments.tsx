import { useEffect, useMemo, useRef, useState } from "react";
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  TouchableOpacity,
  RefreshControl,
  ActivityIndicator,
  Alert,
  Modal,
  Dimensions,
} from "react-native";
import Animated from "react-native-reanimated";
import { SafeAreaView } from "react-native-safe-area-context";
import { closeGap, LeavingRow, useLeaving } from "@/components/ui";
import { friendlyError } from "@/lib/errors";
import { compactMoney, moneyText } from "@/lib/format/numbers";
import { showDone } from "@/lib/stores/done-store";
import { getSubjectLabel } from "@/lib/constants/subjects";
import { LinearGradient } from "expo-linear-gradient";
import { Ionicons } from "@expo/vector-icons";
import api from "@/lib/api";
import {
  PAYMENT_TABS,
  filterPaymentsByTab,
  methodLabel,
  summarizePayments,
} from "@/lib/admin/payments-list";

const { width } = Dimensions.get("window");

interface Payment {
  _id: string;
  paidBy?: {
    _id: string;
    name?: string;
    fullName?: string;
    email?: string;
  };
  studentId?: {
    _id: string;
    name?: string;
    fullName?: string;
  };
  amount: number;
  method?: string;
  // BE statuses: pending, pending_cash, success, cancelled, failed
  status: string;
  createdAt?: string;
  paidAt?: string;
  branchName?: string;
  subjectName?: string;
}

// Map BE status → display config
const getStatusConfig = (status: string) => {
  switch (status) {
    case "success":
      return { label: "Đã thanh toán", color: "#10B981", bg: "#D1FAE5", icon: "checkmark-circle" };
    case "pending_cash":
      return { label: "Chờ xác nhận TM", color: "#F59E0B", bg: "#FEF3C7", icon: "cash-outline" };
    case "pending":
      return { label: "Đang xử lý", color: "#3B82F6", bg: "#DBEAFE", icon: "time" };
    case "cancelled":
      return { label: "Đã huỷ", color: "#6B7280", bg: "#F3F4F6", icon: "close-circle" };
    case "failed":
      return { label: "Thất bại", color: "#EF4444", bg: "#FEE2E2", icon: "alert-circle" };
    default:
      return { label: status, color: "#6B7280", bg: "#F3F4F6", icon: "help-circle" };
  }
};

// For backward compat in old code
const statusConfig: Record<string, ReturnType<typeof getStatusConfig>> = {
  pending: getStatusConfig("pending"),
  pending_cash: getStatusConfig("pending_cash"),
  success: getStatusConfig("success"),
  completed: getStatusConfig("success"),
  cancelled: getStatusConfig("cancelled"),
  failed: getStatusConfig("failed"),
};

const statusTabs = PAYMENT_TABS;
/** The details slide down in this time. */
const DETAILS_CLOSE = 350;

export default function AdminPaymentsScreen() {
  // Whole list from BE; tabs filter it here (BE ignores query params).
  const [allPayments, setAllPayments] = useState<Payment[]>([]);
  const [isLoading, setIsLoading] = useState(false);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [selectedStatus, setSelectedStatus] = useState("all");
  const [selectedPayment, setSelectedPayment] = useState<Payment | null>(null);
  const [isDetailVisible, setIsDetailVisible] = useState(false);

  const { leave, show, isLeaving } = useLeaving<Payment>();
  const confirming = useRef(false);

  const payments = useMemo(
    () => filterPaymentsByTab(show(allPayments), selectedStatus),
    [allPayments, selectedStatus, show],
  );
  // Summary cards describe the whole list, whatever tab is open.
  const summary = useMemo(() => summarizePayments(allPayments), [allPayments]);

  useEffect(() => {
    fetchPayments();
  }, []);

  /** `quiet`: the list stays on screen meanwhile. */
  const fetchPayments = async (quiet = false) => {
    if (!quiet) setIsLoading(true);
    try {
      const response = await api.get("/payments/admin/all");
      const data = response.data?.data || response.data || [];
      setAllPayments(Array.isArray(data) ? data : []);
    } catch (error) {
      console.error("Error fetching payments:", error);
      Alert.alert("Lỗi", "Không thể tải danh sách thanh toán");
    } finally {
      setIsLoading(false);
    }
  };

  const onRefresh = async () => {
    setIsRefreshing(true);
    await fetchPayments();
    setIsRefreshing(false);
  };

  // Confirm cash payment using correct BE endpoint
  const handleConfirmCash = async (payment: Payment) => {
    if (confirming.current) return;
    confirming.current = true;
    try {
      await api.post(`/payments/cash/confirm`, { paymentId: payment._id });
      setIsDetailVisible(false);
      showDone("Đã xác nhận nhận tiền mặt");
      // Seen once the details have closed. On "Tất cả" the row stays and only changes its status.
      setTimeout(() => {
        if (selectedStatus !== "all") leave([payment]);
        setAllPayments((all) => all.map((p) => (p._id === payment._id ? { ...p, status: "success" } : p)));
        void fetchPayments(true);
      }, DETAILS_CLOSE);
    } catch (error: any) {
      const msg = friendlyError(error, "Không thể xác nhận thanh toán");
      Alert.alert("Lỗi", msg);
    } finally {
      confirming.current = false;
    }
  };

  const openDetail = (payment: Payment) => {
    setSelectedPayment(payment);
    setIsDetailVisible(true);
  };

  const renderPaymentCard = ({ item: payment }: { item: Payment }) => {
    const status = getStatusConfig(payment.status);
    const payer = payment.paidBy;
    const student = payment.studentId;

    return (
      <TouchableOpacity
        style={styles.paymentCard}
        onPress={() => openDetail(payment)}
        activeOpacity={0.7}
      >
        <View style={styles.cardHeader}>
          <View style={[styles.statusIcon, { backgroundColor: status.bg }]}>
            <Ionicons
              name={status.icon as any}
              size={20}
              color={status.color}
            />
          </View>
          <View style={styles.cardHeaderInfo}>
            <Text style={styles.paymentAmount}>
              {moneyText(payment.amount)}
            </Text>
            <Text style={styles.paymentType}>
              {methodLabel(payment.method) ?? "Thanh toán học phí"}
              {payment.subjectName ? ` - ${getSubjectLabel(payment.subjectName)}` : ""}
            </Text>
          </View>
          <View style={[styles.statusBadge, { backgroundColor: status.bg }]}>
            <Text style={[styles.statusText, { color: status.color }]}>
              {status.label}
            </Text>
          </View>
        </View>

        <View style={styles.cardFooter}>
          <View style={styles.footerLeft}>
            {payer && (
              <View style={styles.userInfo}>
                <Ionicons name="person-outline" size={14} color="#6B7280" />
                <Text style={styles.userText}>
                  {payer.name || "Người dùng"}
                </Text>
              </View>
            )}
            {student && (
              <View style={styles.userInfo}>
                <Ionicons name="school-outline" size={14} color="#6B7280" />
                <Text style={styles.userText}>
                  HS: {student.name || "Học sinh"}
                </Text>
              </View>
            )}
          </View>
          {payment.createdAt && (
            <Text style={styles.dateText}>
              {new Date(payment.createdAt).toLocaleDateString("vi-VN")}
            </Text>
          )}
        </View>
      </TouchableOpacity>
    );
  };

  // List header component - scrolls with list to fix scroll issues
  const renderListHeader = () => (
    <>
      {/* Summary Header */}
      <LinearGradient colors={["#22C55E", "#16A34A"]} style={styles.header}>
        <View style={styles.headerContent}>
          <Ionicons name="wallet" size={28} color="rgba(255,255,255,0.9)" />
          <View style={styles.headerInfo}>
            <Text style={styles.headerValue}>
              {compactMoney(summary.totalRevenue)}
            </Text>
            <Text style={styles.headerSubtitle}>Tổng doanh thu</Text>
          </View>
        </View>
      </LinearGradient>

      {/* Summary Cards */}
      <View style={styles.summaryContainer}>
        <View style={styles.summaryRow}>
          <View style={styles.summaryCardSmall}>
            <Text style={[styles.summaryValueSmall, { color: "#F59E0B" }]}>
              {summary.totalPending}
            </Text>
            <Text style={styles.summaryLabelSmall}>Chờ xác nhận</Text>
          </View>
          <View style={styles.summaryCardSmall}>
            <Text style={[styles.summaryValueSmall, { color: "#10B981" }]}>
              {summary.totalCompleted}
            </Text>
            <Text style={styles.summaryLabelSmall}>Hoàn thành</Text>
          </View>
          <View style={styles.summaryCardSmall}>
            <Text style={[styles.summaryValueSmall, { color: "#6366F1" }]}>
              {summary.totalCount}
            </Text>
            <Text style={styles.summaryLabelSmall}>Tổng giao dịch</Text>
          </View>
        </View>
      </View>

      {/* Status Tabs */}
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        style={styles.tabsScrollView}
        contentContainerStyle={styles.tabsContainer}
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
    </>
  );

  return (
    <SafeAreaView style={styles.container} edges={["left", "right"]}>
      {/* Payments List */}
      {isLoading && !isRefreshing ? (
        <View style={styles.loadingContainer}>
          <ActivityIndicator size="large" color="#22C55E" />
          <Text style={styles.loadingText}>Đang tải...</Text>
        </View>
      ) : (
        <Animated.FlatList
          itemLayoutAnimation={closeGap}
          style={{ flex: 1 }}
          data={payments}
          renderItem={(row) => (
            <LeavingRow out={isLeaving(row.item._id)}>{renderPaymentCard(row)}</LeavingRow>
          )}
          keyExtractor={(item) => item._id}
          contentContainerStyle={styles.listContent}
          showsVerticalScrollIndicator={false}
          ListHeaderComponent={renderListHeader}
          refreshControl={
            <RefreshControl refreshing={isRefreshing} onRefresh={onRefresh} />
          }
          ListEmptyComponent={() => (
            <View style={styles.emptyContainer}>
              <Ionicons name="card-outline" size={48} color="#D1D5DB" />
              <Text style={styles.emptyText}>Không có giao dịch nào</Text>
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
              <Ionicons name="close" size={24} color="#1F2937" />
            </TouchableOpacity>
            <Text style={styles.modalTitle}>Chi tiết giao dịch</Text>
            <View style={{ width: 24 }} />
          </View>

          {selectedPayment && (
            <ScrollView style={styles.modalContent}>
              <View style={styles.paymentHeader}>
                <Text style={styles.modalAmount}>
                  {moneyText(selectedPayment.amount)}
                </Text>
                <View
                  style={[
                    styles.statusBadgeLarge,
                    {
                      backgroundColor:
                        statusConfig[selectedPayment.status]?.bg || "#F3F4F6",
                    },
                  ]}
                >
                  <Text
                    style={[
                      styles.statusTextLarge,
                      {
                        color:
                          statusConfig[selectedPayment.status]?.color ||
                          "#6B7280",
                      },
                    ]}
                  >
                    {statusConfig[selectedPayment.status]?.label ||
                      "Không xác định"}
                  </Text>
                </View>
              </View>

              <View style={styles.infoSection}>
                <View style={styles.infoRow}>
                  <Ionicons name="card-outline" size={20} color="#6B7280" />
                  <View style={styles.infoContent}>
                    <Text style={styles.infoLabel}>Phương thức</Text>
                    <Text style={styles.infoValue}>
                      {methodLabel(selectedPayment.method) ?? "Không xác định"}
                    </Text>
                  </View>
                </View>

                {selectedPayment.subjectName && (
                  <View style={styles.infoRow}>
                    <Ionicons name="book-outline" size={20} color="#6B7280" />
                    <View style={styles.infoContent}>
                      <Text style={styles.infoLabel}>Môn học</Text>
                      <Text style={styles.infoValue}>{getSubjectLabel(selectedPayment.subjectName)}</Text>
                    </View>
                  </View>
                )}

                {selectedPayment.paidBy && (
                  <View style={styles.infoRow}>
                    <Ionicons name="person-outline" size={20} color="#6B7280" />
                    <View style={styles.infoContent}>
                      <Text style={styles.infoLabel}>Người thanh toán</Text>
                      <Text style={styles.infoValue}>
                        {selectedPayment.paidBy.name || "Người dùng"}
                      </Text>
                    </View>
                  </View>
                )}

                {selectedPayment.studentId && (
                  <View style={styles.infoRow}>
                    <Ionicons name="school-outline" size={20} color="#6B7280" />
                    <View style={styles.infoContent}>
                      <Text style={styles.infoLabel}>Học sinh</Text>
                      <Text style={styles.infoValue}>
                        {selectedPayment.studentId.name || "Học sinh"}
                      </Text>
                    </View>
                  </View>
                )}

                {selectedPayment.createdAt && (
                  <View style={styles.infoRow}>
                    <Ionicons name="calendar-outline" size={20} color="#6B7280" />
                    <View style={styles.infoContent}>
                      <Text style={styles.infoLabel}>Ngày tạo</Text>
                      <Text style={styles.infoValue}>
                        {new Date(selectedPayment.createdAt).toLocaleString("vi-VN")}
                      </Text>
                    </View>
                  </View>
                )}

                {selectedPayment.paidAt && (
                  <View style={styles.infoRow}>
                    <Ionicons name="checkmark-done-outline" size={20} color="#10B981" />
                    <View style={styles.infoContent}>
                      <Text style={styles.infoLabel}>Ngày thanh toán</Text>
                      <Text style={[styles.infoValue, { color: "#10B981" }]}>
                        {new Date(selectedPayment.paidAt).toLocaleString("vi-VN")}
                      </Text>
                    </View>
                  </View>
                )}
              </View>

              {/* Action Buttons — only for pending_cash status */}
              {selectedPayment.status === "pending_cash" && (
                <View style={styles.actionButtons}>
                  <TouchableOpacity
                    style={[
                      styles.actionButton,
                      { backgroundColor: "#D1FAE5" },
                    ]}
                    onPress={() => handleConfirmCash(selectedPayment)}
                  >
                    <Ionicons
                      name="checkmark-circle"
                      size={20}
                      color="#059669"
                    />
                    <Text
                      style={[styles.actionButtonText, { color: "#059669" }]}
                    >
                      Xác nhận thanh toán TM
                    </Text>
                  </TouchableOpacity>
                </View>
              )}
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
    backgroundColor: "#F3F4F6",
  },
  // Header
  header: {
    paddingTop: 12,
    paddingBottom: 12,
    paddingHorizontal: 20,
    borderBottomLeftRadius: 20,
    borderBottomRightRadius: 20,
  },
  headerContent: {
    flexDirection: "row",
    alignItems: "center",
    gap: 14,
  },
  headerInfo: {
    flex: 1,
  },
  headerValue: {
    fontSize: 24,
    fontWeight: "700",
    color: "#FFFFFF",
  },
  headerTitle: {
    fontSize: 22,
    fontWeight: "700",
    color: "#FFFFFF",
  },
  headerSubtitle: {
    fontSize: 13,
    color: "rgba(255,255,255,0.8)",
    marginTop: 2,
  },
  // Summary
  summaryContainer: {
    paddingHorizontal: 16,
    marginTop: 12,
  },
  summaryRow: {
    flexDirection: "row",
    gap: 10,
    marginBottom: 10,
  },
  summaryCard: {
    flex: 1,
    borderRadius: 16,
    overflow: "hidden",
  },
  summaryCardLarge: {
    height: 100,
  },
  summaryGradient: {
    flex: 1,
    flexDirection: "row",
    alignItems: "center",
    paddingHorizontal: 20,
    gap: 16,
  },
  summaryValue: {
    fontSize: 28,
    fontWeight: "800",
    color: "#FFFFFF",
  },
  summaryLabel: {
    fontSize: 14,
    color: "rgba(255,255,255,0.9)",
  },
  summaryCardSmall: {
    flex: 1,
    backgroundColor: "#FFFFFF",
    borderRadius: 12,
    padding: 10,
    alignItems: "center",
    shadowColor: "#000",
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.05,
    shadowRadius: 4,
    elevation: 1,
  },
  summaryValueSmall: {
    fontSize: 18,
    fontWeight: "700",
  },
  summaryLabelSmall: {
    fontSize: 11,
    color: "#6B7280",
    marginTop: 2,
    textAlign: "center",
  },
  // Tabs
  tabsScrollView: {
    marginVertical: 12,
  },
  tabsContainer: {
    paddingHorizontal: 16,
    gap: 8,
  },
  statusTab: {
    minHeight: 44,
    justifyContent: "center",
    paddingHorizontal: 16,
    paddingVertical: 8,
    borderRadius: 20,
    backgroundColor: "#FFFFFF",
    marginRight: 8,
  },
  statusTabActive: {
    backgroundColor: "#22C55E",
  },
  statusTabText: {
    fontSize: 13,
    fontWeight: "600",
    color: "#4B5563",
  },
  statusTabTextActive: {
    color: "#FFFFFF",
  },
  // List
  listContent: {
    paddingHorizontal: 16,
    paddingBottom: 32,
  },
  paymentCard: {
    backgroundColor: "#FFFFFF",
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
  statusIcon: {
    width: 44,
    height: 44,
    borderRadius: 12,
    justifyContent: "center",
    alignItems: "center",
    marginRight: 12,
  },
  cardHeaderInfo: {
    flex: 1,
  },
  paymentAmount: {
    fontSize: 17,
    fontWeight: "700",
    color: "#1F2937",
  },
  paymentType: {
    fontSize: 13,
    color: "#6B7280",
    marginTop: 2,
  },
  statusBadge: {
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 12,
  },
  statusText: {
    fontSize: 11,
    fontWeight: "600",
  },
  cardFooter: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "flex-end",
    marginTop: 12,
    paddingTop: 12,
    borderTopWidth: 1,
    borderTopColor: "#F3F4F6",
  },
  footerLeft: {
    flex: 1,
  },
  userInfo: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    marginBottom: 4,
  },
  userText: {
    fontSize: 12,
    color: "#6B7280",
  },
  dateText: {
    fontSize: 11,
    color: "#9CA3AF",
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
    color: "#6B7280",
  },
  emptyContainer: {
    flex: 1,
    justifyContent: "center",
    alignItems: "center",
    paddingTop: 80,
  },
  emptyText: {
    fontSize: 14,
    color: "#9CA3AF",
    marginTop: 12,
  },
  // Modal
  modalContainer: {
    flex: 1,
    backgroundColor: "#FFFFFF",
  },
  modalHeader: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: 16,
    paddingVertical: 12,
    borderBottomWidth: 1,
    borderBottomColor: "#F3F4F6",
  },
  modalTitle: {
    fontSize: 17,
    fontWeight: "600",
    color: "#1F2937",
  },
  modalContent: {
    flex: 1,
    padding: 20,
  },
  paymentHeader: {
    alignItems: "center",
    marginBottom: 24,
  },
  modalAmount: {
    fontSize: 32,
    fontWeight: "800",
    color: "#1F2937",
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
  infoSection: {
    backgroundColor: "#F9FAFB",
    borderRadius: 16,
    padding: 16,
  },
  infoRow: {
    flexDirection: "row",
    alignItems: "flex-start",
    paddingVertical: 12,
    borderBottomWidth: 1,
    borderBottomColor: "#E5E7EB",
  },
  infoContent: {
    marginLeft: 12,
    flex: 1,
  },
  infoLabel: {
    fontSize: 12,
    color: "#6B7280",
  },
  infoValue: {
    fontSize: 15,
    fontWeight: "500",
    color: "#1F2937",
    marginTop: 2,
  },
  infoSubValue: {
    fontSize: 13,
    color: "#6B7280",
    marginTop: 2,
  },
  actionButtons: {
    gap: 12,
    marginTop: 24,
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
