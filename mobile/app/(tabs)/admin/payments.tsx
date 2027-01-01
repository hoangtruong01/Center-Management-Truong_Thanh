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
import { router } from "expo-router";
import Animated from "react-native-reanimated";
import { SafeAreaView } from "react-native-safe-area-context";
import { closeGap, LeavingRow, useLeaving } from "@/components/ui";
import { friendlyError } from "@/lib/errors";
import { compactMoney, moneyText } from "@/lib/format/numbers";
import { receiptNoOf, refundText, type ReceiptFields } from "@/lib/payments/receipts";
import { showDone } from "@/lib/stores/done-store";
import { getSubjectLabel } from "@/lib/constants/subjects";
import { Ionicons } from "@expo/vector-icons";
import api from "@/lib/api";
import {
  PAYMENT_TABS,
  filterPaymentsByTab,
  methodLabel,
  searchPayments,
  summarizePayments,
} from "@/lib/admin/payments-list";
import SearchBar from "@/components/SearchBar";
import { formatDateTimeVN, formatDateVN } from "@/lib/format/date";
import { colors } from "@/lib/theme/colors";

const { width } = Dimensions.get("window");

interface Payment extends ReceiptFields {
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
    studentCode?: string;
  };
  amount: number;
  method?: string;
  // BE statuses: pending, pending_cash, success, cancelled, failed
  status: string;
  createdAt?: string;
  paidAt?: string;
  branchName?: string;
  subjectName?: string;
  needsReconciliation?: boolean;
}

// Map BE status → display config
const getStatusConfig = (status: string) => {
  switch (status) {
    case "success":
      return { label: "Đã thanh toán", color: colors.green, bg: colors.greenSoft, icon: "checkmark-circle" };
    case "pending_cash":
      return { label: "Chờ xác nhận TM", color: colors.amber, bg: colors.amberSoft, icon: "cash-outline" };
    case "pending":
      return { label: "Đang xử lý", color: colors.brandDark, bg: colors.brandSoft, icon: "time" };
    case "cancelled":
      return { label: "Đã huỷ", color: colors.muted, bg: colors.page, icon: "close-circle" };
    case "failed":
      return { label: "Thất bại", color: colors.red, bg: colors.redSoft, icon: "alert-circle" };
    default:
      return { label: status, color: colors.muted, bg: colors.page, icon: "help-circle" };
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
  const [search, setSearch] = useState("");
  const [selectedPayment, setSelectedPayment] = useState<Payment | null>(null);
  const [isDetailVisible, setIsDetailVisible] = useState(false);

  const { leave, show, isLeaving } = useLeaving<Payment>();
  const confirming = useRef(false);

  const payments = useMemo(
    () => searchPayments(filterPaymentsByTab(show(allPayments), selectedStatus), search, getSubjectLabel),
    [allPayments, selectedStatus, search, show],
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

  // The details are a layer over every screen: closed first
  const openReceipt = (payment: Payment) => {
    setIsDetailVisible(false);
    router.push({ pathname: "/receipt/[id]", params: { id: payment._id } });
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
            {!!receiptNoOf(payment) && <Text style={styles.paymentType}>{receiptNoOf(payment)}</Text>}
            {!!refundText(payment) && <Text style={styles.refunded}>{refundText(payment)}</Text>}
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
                <Ionicons name="person-outline" size={14} color={colors.muted} />
                <Text style={styles.userText}>
                  {payer.name || "Người dùng"}
                </Text>
              </View>
            )}
            {student && (
              <View style={styles.userInfo}>
                <Ionicons name="school-outline" size={14} color={colors.muted} />
                <Text style={styles.userText}>
                  HS: {student.name || "Học sinh"}
                </Text>
              </View>
            )}
          </View>
          {payment.createdAt && (
            <Text style={styles.dateText}>
              {formatDateVN(payment.createdAt)}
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
      <View style={[styles.header, { backgroundColor: colors.brand }]}>
        <View style={styles.headerContent}>
          <Ionicons name="wallet" size={28} color={colors.white} />
          <View style={styles.headerInfo}>
            <Text style={styles.headerValue}>
              {compactMoney(summary.totalRevenue)}
            </Text>
            <Text style={styles.headerSubtitle}>Tổng doanh thu</Text>
            {summary.toCheckCount > 0 && (
              <Text style={styles.headerSubtitle}>
                {`Chưa tính ${moneyText(summary.toCheckAmount)} của ${summary.toCheckCount} giao dịch đang chờ đối soát`}
              </Text>
            )}
          </View>
        </View>
      </View>

      {/* Summary Cards */}
      <View style={styles.summaryContainer}>
        <View style={styles.summaryRow}>
          <View style={styles.summaryCardSmall}>
            <Text style={[styles.summaryValueSmall, { color: colors.amber }]}>
              {summary.totalPending}
            </Text>
            <Text style={styles.summaryLabelSmall}>Chờ xác nhận</Text>
          </View>
          <View style={styles.summaryCardSmall}>
            <Text style={[styles.summaryValueSmall, { color: colors.green }]}>
              {summary.totalCompleted}
            </Text>
            <Text style={styles.summaryLabelSmall}>Hoàn thành</Text>
          </View>
          <View style={styles.summaryCardSmall}>
            <Text style={[styles.summaryValueSmall, { color: colors.brandDark }]}>
              {summary.totalCount}
            </Text>
            <Text style={styles.summaryLabelSmall}>Tổng giao dịch</Text>
          </View>
        </View>
      </View>

      <View style={styles.search}>
        <SearchBar value={search} onChange={setSearch} placeholder="Tìm theo tên, môn hoặc số biên lai" />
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
          <ActivityIndicator size="large" color={colors.brandDark} />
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
          keyboardShouldPersistTaps="handled"
          keyboardDismissMode="on-drag"
          showsVerticalScrollIndicator={false}
          // Drawn in place, not as a component: the search box keeps the keyboard open
          ListHeaderComponent={renderListHeader()}
          refreshControl={
            <RefreshControl refreshing={isRefreshing} onRefresh={onRefresh} />
          }
          ListEmptyComponent={() => (
            <View style={styles.emptyContainer}>
              <Ionicons name="card-outline" size={48} color={colors.line} />
              <Text style={styles.emptyText}>{search.trim() ? "Không tìm thấy giao dịch nào" : "Không có giao dịch nào"}</Text>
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
                        statusConfig[selectedPayment.status]?.bg || colors.page,
                    },
                  ]}
                >
                  <Text
                    style={[
                      styles.statusTextLarge,
                      {
                        color:
                          statusConfig[selectedPayment.status]?.color ||
                          colors.muted,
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
                  <Ionicons name="card-outline" size={20} color={colors.muted} />
                  <View style={styles.infoContent}>
                    <Text style={styles.infoLabel}>Phương thức</Text>
                    <Text style={styles.infoValue}>
                      {methodLabel(selectedPayment.method) ?? "Không xác định"}
                    </Text>
                  </View>
                </View>

                {selectedPayment.subjectName && (
                  <View style={styles.infoRow}>
                    <Ionicons name="book-outline" size={20} color={colors.muted} />
                    <View style={styles.infoContent}>
                      <Text style={styles.infoLabel}>Môn học</Text>
                      <Text style={styles.infoValue}>{getSubjectLabel(selectedPayment.subjectName)}</Text>
                    </View>
                  </View>
                )}

                {selectedPayment.paidBy && (
                  <View style={styles.infoRow}>
                    <Ionicons name="person-outline" size={20} color={colors.muted} />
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
                    <Ionicons name="school-outline" size={20} color={colors.muted} />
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
                    <Ionicons name="calendar-outline" size={20} color={colors.muted} />
                    <View style={styles.infoContent}>
                      <Text style={styles.infoLabel}>Ngày tạo</Text>
                      <Text style={styles.infoValue}>
                        {formatDateTimeVN(selectedPayment.createdAt)}
                      </Text>
                    </View>
                  </View>
                )}

                {selectedPayment.paidAt && (
                  <View style={styles.infoRow}>
                    <Ionicons name="checkmark-done-outline" size={20} color={colors.green} />
                    <View style={styles.infoContent}>
                      <Text style={styles.infoLabel}>Ngày thanh toán</Text>
                      <Text style={[styles.infoValue, { color: colors.green }]}>
                        {formatDateTimeVN(selectedPayment.paidAt)}
                      </Text>
                    </View>
                  </View>
                )}
                {!!receiptNoOf(selectedPayment) && (
                  <View style={styles.infoRow}>
                    <Ionicons name="receipt-outline" size={20} color={colors.muted} />
                    <View style={styles.infoContent}>
                      <Text style={styles.infoLabel}>Số biên lai</Text>
                      <Text style={styles.infoValue}>{receiptNoOf(selectedPayment)}</Text>
                    </View>
                  </View>
                )}

                {!!refundText(selectedPayment) && (
                  <View style={styles.infoRow}>
                    <Ionicons name="return-down-back-outline" size={20} color={colors.amber} />
                    <View style={styles.infoContent}>
                      <Text style={styles.infoLabel}>Hoàn tiền</Text>
                      <Text style={[styles.infoValue, { color: colors.amber }]}>{refundText(selectedPayment)}</Text>
                    </View>
                  </View>
                )}
              </View>

              {!!receiptNoOf(selectedPayment) && (
                <View style={styles.actionButtons}>
                  <TouchableOpacity
                    style={[styles.actionButton, { backgroundColor: colors.brandSoft }]}
                    onPress={() => openReceipt(selectedPayment)}
                    accessibilityRole="button"
                  >
                    <Ionicons name="receipt-outline" size={20} color={colors.brandDark} />
                    <Text style={[styles.actionButtonText, { color: colors.brandDark }]}>Xem biên lai</Text>
                  </TouchableOpacity>
                </View>
              )}

              {/* Action Buttons — only for pending_cash status */}
              {selectedPayment.status === "pending_cash" && (
                <View style={styles.actionButtons}>
                  <TouchableOpacity
                    style={[
                      styles.actionButton,
                      { backgroundColor: colors.greenSoft },
                    ]}
                    onPress={() => handleConfirmCash(selectedPayment)}
                  >
                    <Ionicons
                      name="checkmark-circle"
                      size={20}
                      color={colors.green}
                    />
                    <Text
                      style={[styles.actionButtonText, { color: colors.green }]}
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
    backgroundColor: colors.page,
  },
  // Header
  header: {
    // As wide as the screen: the list around it has its own side padding
    marginHorizontal: -16,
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
    color: colors.white,
  },
  headerTitle: {
    fontSize: 22,
    fontWeight: "700",
    color: colors.white,
  },
  headerSubtitle: {
    fontSize: 13,
    color: colors.white,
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
    color: colors.white,
  },
  summaryLabel: {
    fontSize: 14,
    color: colors.white,
  },
  summaryCardSmall: {
    flex: 1,
    backgroundColor: colors.white,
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
    color: colors.muted,
    marginTop: 2,
    textAlign: "center",
  },
  search: {
    marginHorizontal: -16,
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
    backgroundColor: colors.white,
    marginRight: 8,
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
  paymentCard: {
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
    color: colors.ink,
  },
  refunded: {
    fontSize: 13,
    fontWeight: "700",
    color: colors.amber,
    marginTop: 2,
  },
  paymentType: {
    fontSize: 13,
    color: colors.muted,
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
    borderTopColor: colors.line,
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
    color: colors.muted,
  },
  dateText: {
    fontSize: 11,
    color: colors.muted,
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
    flex: 1,
    justifyContent: "center",
    alignItems: "center",
    paddingTop: 80,
  },
  emptyText: {
    fontSize: 14,
    color: colors.muted,
    marginTop: 12,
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
  paymentHeader: {
    alignItems: "center",
    marginBottom: 24,
  },
  modalAmount: {
    fontSize: 32,
    fontWeight: "800",
    color: colors.ink,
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
    backgroundColor: colors.page,
    borderRadius: 16,
    padding: 16,
  },
  infoRow: {
    flexDirection: "row",
    alignItems: "flex-start",
    paddingVertical: 12,
    borderBottomWidth: 1,
    borderBottomColor: colors.line,
  },
  infoContent: {
    marginLeft: 12,
    flex: 1,
  },
  infoLabel: {
    fontSize: 12,
    color: colors.muted,
  },
  infoValue: {
    fontSize: 15,
    fontWeight: "500",
    color: colors.ink,
    marginTop: 2,
  },
  infoSubValue: {
    fontSize: 13,
    color: colors.muted,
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
