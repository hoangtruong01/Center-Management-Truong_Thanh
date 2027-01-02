import { useState, useCallback, useEffect, useRef } from "react";
import { router, useFocusEffect, useLocalSearchParams } from "expo-router";
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  TouchableOpacity,
  RefreshControl,
  Dimensions,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { LinearGradient } from "expo-linear-gradient";
import { Ionicons } from "@expo/vector-icons";
import {
  useAuthStore,
  usePaymentRequestsStore,
  StudentPaymentRequest,
  ChildPaymentRequests,
} from "@/lib/stores";
import PaymentModal from "@/components/PaymentModal";
import SavedCopyNote from "@/components/SavedCopyNote";
import { ClosedFeeNote } from "@/components/payments/ClosedFeeNote";
import { PaidPayments } from "@/components/payments/PaidPayments";
import { StudentFeeNumbers, StudentFees } from "@/components/payments/StudentFees";
import { Failed } from "@/components/home/HomeCard";
import { useEnsureChildren } from "@/lib/children/use-ensure-children";
import { useChildrenStore } from "@/lib/stores/children-store";
import { shownFeeStatus } from "@/lib/payments/overdue";
import { linkedFee } from "@/lib/payments/fee-link";
import { scholarshipLine } from "@/lib/payments/scholarship";
import {
  childrenSuffix,
  familySummary,
  isOpenFee,
  pendingSummary,
} from "@/lib/payments/children-summary";
import { colors, tones } from "@/lib/theme/colors";

const { width } = Dimensions.get("window");

// Status config matching web
const getStatusConfig = (status: string) => {
  switch (status) {
    case "paid":
      return {
        tone: tones.green,
        icon: "checkmark-circle" as const,
        label: "Đã thanh toán",
      };
    case "pending":
      return {
        tone: tones.amber,
        icon: "time" as const,
        label: "Chờ thanh toán",
      };
    case "overdue":
      return {
        tone: tones.red,
        icon: "alert-circle" as const,
        label: "Quá hạn",
      };
    case "cancelled":
      return {
        tone: tones.gray,
        icon: "close-circle" as const,
        label: "Đã huỷ",
      };
    case "waived":
      return {
        tone: tones.violet,
        icon: "ribbon" as const,
        label: "Được miễn",
      };
    default:
      return {
        tone: tones.gray,
        icon: "help-circle" as const,
        label: status,
      };
  }
};

// Format currency
const formatCurrency = (amount: number) => {
  return new Intl.NumberFormat("vi-VN", {
    style: "currency",
    currency: "VND",
    maximumFractionDigits: 0,
  }).format(amount);
};

// Format date
const formatDate = (dateString?: string) => {
  if (!dateString) return "Không xác định";
  const date = new Date(dateString);
  return date.toLocaleDateString("vi-VN", {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
  });
};

// Payment Request Card Component
function PaymentRequestCard({
  request,
  onPay,
}: {
  request: StudentPaymentRequest;
  onPay?: (request: StudentPaymentRequest) => void;
}) {
  const statusConfig = getStatusConfig(shownFeeStatus(request));
  const scholarship = scholarshipLine(request);
  const isPending =
    request.status === "pending" || request.status === "overdue";

  return (
    <View style={styles.paymentCard}>
      <View style={styles.cardHeader}>
        <View style={styles.cardTitleRow}>
          <View
            style={[
              styles.cardIcon,
              { backgroundColor: statusConfig.tone.soft },
            ]}
          >
            <Ionicons
              name="receipt"
              size={18}
              color={statusConfig.tone.color}
            />
          </View>
          <View style={styles.cardTitleInfo}>
            <Text style={styles.cardTitle} numberOfLines={1}>
              {request.title}
            </Text>
            <Text style={styles.cardSubtitle}>{request.className}</Text>
          </View>
        </View>
        <View
          style={[
            styles.statusBadge,
            { backgroundColor: statusConfig.tone.soft },
          ]}
        >
          <Ionicons
            name={statusConfig.icon}
            size={12}
            color={statusConfig.tone.color}
          />
          <Text style={[styles.statusText, { color: statusConfig.tone.color }]}>
            {statusConfig.label}
          </Text>
        </View>
      </View>

      <View style={styles.cardBody}>
        <View style={styles.amountSection}>
          <Text style={styles.amountLabel}>
            {isPending ? "Số tiền cần thanh toán" : request.status === "paid" ? "Đã thanh toán" : "Số tiền"}
          </Text>
          <Text style={[styles.amountValue, request.status === "waived" && styles.amountWaived]}>
            {formatCurrency(request.finalAmount)}
          </Text>
          {scholarship && (
            <View style={styles.discountInfo}>
              <Ionicons name="pricetag" size={12} color={colors.green} />
              <Text style={styles.discountText}>
                {scholarship.label}: giảm {formatCurrency(scholarship.amount)}
              </Text>
            </View>
          )}
        </View>

        <View style={styles.detailsSection}>
          <View style={styles.detailRow}>
            <Ionicons name="calendar-outline" size={14} color={colors.muted} />
            <Text style={styles.detailLabel}>Hạn nộp:</Text>
            <Text style={styles.detailValue}>
              {formatDate(request.dueDate)}
            </Text>
          </View>
          {request.paidAt && (
            <View style={styles.detailRow}>
              <Ionicons
                name="checkmark-circle-outline"
                size={14}
                color={colors.green}
              />
              <Text style={styles.detailLabel}>Ngày đóng:</Text>
              <Text style={[styles.detailValue, { color: colors.green }]}>
                {formatDate(request.paidAt)}
              </Text>
            </View>
          )}
        </View>
      </View>

      {isPending && onPay && (
        <TouchableOpacity
          style={styles.payButton}
          onPress={() => onPay(request)}
          activeOpacity={0.8}
        >
          <LinearGradient
            colors={[colors.brand, colors.brandDark]}
            style={styles.payButtonGradient}
            start={{ x: 0, y: 0 }}
            end={{ x: 1, y: 0 }}
          >
            <Ionicons name="wallet" size={18} color={colors.white} />
            <Text style={styles.payButtonText}>Thanh toán ngay</Text>
          </LinearGradient>
        </TouchableOpacity>
      )}
    </View>
  );
}

// Child Section Component (for Parent view)
function ChildPaymentSection({
  childData,
  archived,
  onPay,
}: {
  childData: ChildPaymentRequests;
  archived: boolean;
  onPay?: (request: StudentPaymentRequest) => void;
}) {
  const [expanded, setExpanded] = useState(true);
  const childPending = pendingSummary(childData.requests);
  const pendingCount = childPending.count;

  return (
    <View style={styles.childSection}>
      <TouchableOpacity
        style={styles.childHeader}
        onPress={() => setExpanded(!expanded)}
        activeOpacity={0.7}
      >
        <View style={styles.childInfo}>
          <View style={styles.childAvatar}>
            <Ionicons name="person" size={20} color={colors.brandDark} />
          </View>
          <View>
            <Text style={styles.childName}>
              {childData.studentName}
              {archived ? " (đã lưu trữ)" : ""}
            </Text>
            <Text style={styles.childMeta}>
              {childData.requests.length} khoản phí
              {pendingCount > 0 && (
                <Text style={{ color: colors.red }}>
                  {" "}
                  • {pendingCount} chưa thanh toán ·{" "}
                  {formatCurrency(childPending.amount)}
                </Text>
              )}
            </Text>
          </View>
        </View>
        <Ionicons
          name={expanded ? "chevron-up" : "chevron-down"}
          size={20}
          color={colors.muted}
        />
      </TouchableOpacity>

      {expanded && (
        <View style={styles.childRequests}>
          {childData.requests.map((request) => (
            <PaymentRequestCard
              key={request._id}
              request={request}
              onPay={onPay}
            />
          ))}
        </View>
      )}
    </View>
  );
}

export default function PaymentsScreen() {
  const { user } = useAuthStore();
  const kids = useChildrenStore((s) => s.children);
  useEnsureChildren();
  const {
    myRequests,
    allMyRequests,
    childrenRequests,
    isLoading,
    error,
    fetchAllMyRequests,
    fetchChildrenRequests,
    clearError,
  } = usePaymentRequestsStore();

  const [activeTab, setActiveTab] = useState<"pending" | "all">("pending");
  const [payModalVisible, setPayModalVisible] = useState(false);
  const [selectedRequest, setSelectedRequest] = useState<StudentPaymentRequest | null>(null);
  // Parent: the child whose section "Thanh toán" was tapped in.
  const [payingChildId, setPayingChildId] = useState<string | null>(null);

  // From a notification: whose fees, and which one
  const { child, request } = useLocalSearchParams<{ child?: string; request?: string }>();
  const linked = useRef(false);
  linked.current = !!(child || request);
  const [closedFee, setClosedFee] = useState<StudentPaymentRequest | null>(null);
  const scroll = useRef<ScrollView>(null);
  const listTop = useRef(0);
  const sectionTops = useRef<Record<string, number>>({});

  const isStudent = user?.role === "student";
  const isParent = user?.role === "parent";

  // The list of payments is asked again together with the fees
  const [loads, setLoads] = useState(0);

  const loadData = useCallback(async () => {
    if (!user) return;
    setLoads((n) => n + 1);

    if (isStudent) {
      await fetchAllMyRequests();
    } else if (isParent) {
      await fetchChildrenRequests();
    }
  }, [user, isStudent, isParent]);

  // Also when coming back to the tab: a scholarship may have changed the amounts
  useFocusEffect(
    useCallback(() => {
      // With a link, the effect below loads
      if (!linked.current) loadData();
      return () => setClosedFee(null);
    }, [loadData]),
  );

  const onRefresh = async () => {
    await loadData();
  };

  // Open PaymentModal instead of hardcoded alert
  const handlePay = (request: StudentPaymentRequest, childStudentId?: string) => {
    setSelectedRequest(request);
    setPayingChildId(childStudentId ?? null);
    setPayModalVisible(true);
  };

  // Ask the server first: the fee may be paid since the notification was sent.
  // A payment already open is left alone; the link waits until it is closed.
  useEffect(() => {
    if (!user || payModalVisible || !(child || request)) return;
    let stale = false;
    setClosedFee(null);
    loadData().then(() => {
      if (stale) return;
      const now = usePaymentRequestsStore.getState();
      const found = linkedFee({ child, request }, isStudent ? now.allMyRequests : null, isParent ? now.childrenRequests : []);
      const open = !!found && isOpenFee(found.fee);
      if (found && open) handlePay(found.fee, found.childId);
      else if (found) setClosedFee(found.fee);
      // So that the same notification can be opened again
      router.setParams({ child: undefined, request: undefined });
      // After the list has been drawn with the new answer
      setTimeout(() => {
        const y = found && !open ? 0 : sectionTops.current[child ?? ""];
        if (y !== undefined) scroll.current?.scrollTo({ y: y && listTop.current + y, animated: true });
      }, 100);
    });
    return () => {
      stale = true;
    };
  }, [child, request, payModalVisible, loadData]);

  const handlePaymentSuccess = () => {
    setPayModalVisible(false);
    setSelectedRequest(null);
    setPayingChildId(null);
    // Reload data to reflect new payment status. The "Thanh toán thành công"
    // notification is sent by the backend (payer, student and linked parents).
    loadData();
  };

  // Calculate summary stats
  const getStudentSummary = () => {
    const s = pendingSummary(myRequests);
    return { pending: s.count, totalPending: s.amount, overdue: s.overdue, suffix: "" };
  };

  // Family total; each payment is still made per child (one section each).
  const getParentSummary = () => {
    const s = familySummary(childrenRequests);
    return {
      pending: s.count,
      totalPending: s.amount,
      overdue: s.overdue,
      children: s.childCount,
      suffix: childrenSuffix(s),
    };
  };

  // Without an answer yet: what Home has loaded (also the copy kept on the phone).
  const fees = allMyRequests ?? (myRequests.length > 0 ? myRequests : null);
  // Nothing to count yet: no "0 ₫", no "Đã hoàn thành"
  const unknown = isStudent ? !fees : isParent && childrenRequests.length === 0 && (isLoading || !!error);

  const summary = isStudent ? getStudentSummary() : getParentSummary();
  const summaryTone = unknown
    ? tones.gray
    : summary.overdue > 0
      ? tones.red
      : summary.pending > 0
        ? tones.amber
        : tones.green;
  const summaryText = { color: summaryTone.color };

  return (
    <SafeAreaView style={styles.container} edges={["left", "right"]}>
      <SavedCopyNote kind="fees" />
      <ScrollView
        ref={scroll}
        style={styles.scrollView}
        contentContainerStyle={styles.scrollContent}
        refreshControl={
          <RefreshControl refreshing={isLoading} onRefresh={onRefresh} />
        }
        showsVerticalScrollIndicator={false}
      >
        {closedFee && <ClosedFeeNote fee={closedFee} />}

        {/* Summary Section */}
        <View
          style={[styles.summaryCard, { backgroundColor: summaryTone.soft }]}
        >
          <View style={styles.summaryContent}>
            <View style={styles.summaryMain}>
              <Text style={[styles.summaryLabel, summaryText]}>
                {summary.pending > 0 || unknown ? "Tổng cần thanh toán" : "Đã hoàn thành"}
              </Text>
              <Text style={[styles.summaryAmount, summaryText]}>
                {unknown ? "—" : formatCurrency(summary.totalPending)}
              </Text>
              {!unknown && (
                <Text style={[styles.summaryNote, summaryText]}>
                  {summary.pending} khoản chưa thanh toán
                  {summary.overdue > 0 && ` • ${summary.overdue} quá hạn`}
                  {summary.suffix}
                </Text>
              )}
            </View>
            <View style={styles.summaryIcon}>
              <Ionicons
                name={summary.pending > 0 || unknown ? "wallet" : "checkmark-circle"}
                size={48}
                color={summaryTone.color}
                style={styles.summaryDrawing}
              />
            </View>
          </View>
        </View>

        {isStudent && <StudentFeeNumbers fees={allMyRequests} />}

        {/* Tabs for Student */}
        {isStudent && (
          <View style={styles.tabsContainer}>
            <TouchableOpacity
              style={[styles.tab, activeTab === "pending" && styles.activeTab]}
              onPress={() => setActiveTab("pending")}
            >
              <Ionicons
                name="time"
                size={16}
                color={activeTab === "pending" ? colors.brandDark : colors.muted}
              />
              <Text
                style={[
                  styles.tabText,
                  activeTab === "pending" && styles.activeTabText,
                ]}
              >
                Chờ thanh toán
              </Text>
              {summary.pending > 0 && (
                <View
                  style={[
                    styles.tabBadge,
                    activeTab === "pending" && styles.activeTabBadge,
                  ]}
                >
                  <Text
                    style={[
                      styles.tabBadgeText,
                      activeTab === "pending" && styles.activeTabBadgeText,
                    ]}
                  >
                    {summary.pending}
                  </Text>
                </View>
              )}
            </TouchableOpacity>
            <TouchableOpacity
              style={[styles.tab, activeTab === "all" && styles.activeTab]}
              onPress={() => setActiveTab("all")}
            >
              <Ionicons
                name="list"
                size={16}
                color={activeTab === "all" ? colors.brandDark : colors.muted}
              />
              <Text
                style={[
                  styles.tabText,
                  activeTab === "all" && styles.activeTabText,
                ]}
              >
                Tất cả
              </Text>
            </TouchableOpacity>
          </View>
        )}

        {/* Content */}
        <View style={styles.content} onLayout={(e) => (listTop.current = e.nativeEvent.layout.y)}>
          {isStudent ? (
            <View style={styles.cards}>
              <StudentFees fees={activeTab === "all" ? allMyRequests : fees} all={activeTab === "all"} failed={!!error} onRetry={loadData} onPay={handlePay} />
              {activeTab === "all" && <PaidPayments userId={user?._id} fees={allMyRequests ?? []} parent={false} version={loads} />}
            </View>
          ) : isParent ? (
            // Parent view
            childrenRequests.length === 0 && error ? (
              <Failed onRetry={loadData} />
            ) : childrenRequests.length === 0 ? (
              <View style={styles.emptyState}>
                <View style={styles.emptyIcon}>
                  <Ionicons name="people-outline" size={48} color={colors.muted} />
                </View>
                <Text style={styles.emptyTitle}>Chưa có thông tin</Text>
                <Text style={styles.emptySubtitle}>
                  Thông tin thanh toán của con sẽ hiển thị tại đây
                </Text>
              </View>
            ) : (
              childrenRequests.map((child) => (
                <View
                  key={child.studentId}
                  onLayout={(e) => (sectionTops.current[child.studentId] = e.nativeEvent.layout.y)}
                >
                  <ChildPaymentSection
                    archived={kids.some((k) => k._id === child.studentId && !!k.archivedAt)}
                    childData={child}
                    onPay={(request) => handlePay(request, child.studentId)}
                  />
                </View>
              ))
            )
          ) : (
            // Other roles (teacher, admin) - show message
            <View style={styles.emptyState}>
              <View style={styles.emptyIcon}>
                <Ionicons
                  name="information-circle-outline"
                  size={48}
                  color={colors.muted}
                />
              </View>
              <Text style={styles.emptyTitle}>Không khả dụng</Text>
              <Text style={styles.emptySubtitle}>
                Tính năng này dành cho học sinh và phụ huynh
              </Text>
            </View>
          )}
          {isParent && <PaidPayments userId={user?._id} fees={childrenRequests.flatMap((c) => c.requests)} parent version={loads} />}
        </View>
      </ScrollView>

      {/* PayOS Payment Modal */}
      <PaymentModal
        visible={payModalVisible}
        onClose={() => {
          setPayModalVisible(false);
          setSelectedRequest(null);
          setPayingChildId(null);
        }}
        request={selectedRequest}
        onSuccess={handlePaymentSuccess}
        payerRole={user?.role}
        childStudentId={payingChildId}
      />
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: colors.page,
  },
  scrollView: {
    flex: 1,
  },
  scrollContent: {
    paddingBottom: 32,
  },
  // Summary Card
  summaryCard: {
    marginHorizontal: 16,
    marginTop: 16,
    borderRadius: 16,
    padding: 20,
  },
  summaryContent: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
  },
  summaryMain: {
    flex: 1,
  },
  summaryLabel: {
    fontSize: 14,
    marginBottom: 4,
  },
  summaryAmount: {
    fontSize: 28,
    fontWeight: "700",
    marginBottom: 4,
  },
  summaryNote: {
    fontSize: 12,
  },
  summaryIcon: {
    marginLeft: 16,
  },
  summaryDrawing: {
    opacity: 0.3,
  },
  // Tabs
  tabsContainer: {
    flexDirection: "row",
    marginHorizontal: 16,
    marginTop: 16,
    backgroundColor: colors.white,
    borderRadius: 12,
    padding: 4,
    shadowColor: "#000",
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.05,
    shadowRadius: 4,
    elevation: 2,
  },
  tab: {
    flex: 1,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    paddingVertical: 12,
    paddingHorizontal: 16,
    borderRadius: 8,
    gap: 6,
  },
  activeTab: {
    backgroundColor: colors.brandSoft,
  },
  tabText: {
    fontSize: 14,
    fontWeight: "500",
    color: colors.muted,
  },
  activeTabText: {
    color: colors.brandDark,
  },
  tabBadge: {
    backgroundColor: colors.graySoft,
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: 10,
    minWidth: 20,
    alignItems: "center",
  },
  activeTabBadge: {
    backgroundColor: colors.brand,
  },
  tabBadgeText: {
    fontSize: 11,
    fontWeight: "600",
    color: colors.muted,
  },
  activeTabBadgeText: {
    color: colors.white,
  },
  cards: {
    gap: 16,
  },
  // Content
  content: {
    paddingHorizontal: 16,
    paddingTop: 16,
  },
  // Payment Card
  paymentCard: {
    backgroundColor: colors.white,
    borderRadius: 16,
    marginBottom: 12,
    shadowColor: "#000",
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.05,
    shadowRadius: 8,
    elevation: 2,
    overflow: "hidden",
  },
  cardHeader: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "flex-start",
    padding: 16,
    borderBottomWidth: 1,
    borderBottomColor: colors.line,
  },
  cardTitleRow: {
    flexDirection: "row",
    alignItems: "center",
    flex: 1,
    marginRight: 12,
  },
  cardIcon: {
    width: 40,
    height: 40,
    borderRadius: 10,
    justifyContent: "center",
    alignItems: "center",
    marginRight: 12,
  },
  cardTitleInfo: {
    flex: 1,
  },
  cardTitle: {
    fontSize: 15,
    fontWeight: "600",
    color: colors.ink,
    marginBottom: 2,
  },
  cardSubtitle: {
    fontSize: 13,
    color: colors.muted,
  },
  statusBadge: {
    flexDirection: "row",
    alignItems: "center",
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 6,
    gap: 4,
  },
  statusText: {
    fontSize: 11,
    fontWeight: "600",
  },
  // Card Body
  cardBody: {
    padding: 16,
  },
  amountSection: {
    marginBottom: 12,
  },
  amountLabel: {
    fontSize: 12,
    color: colors.muted,
    marginBottom: 4,
  },
  amountValue: {
    fontSize: 24,
    fontWeight: "700",
    color: colors.ink,
  },
  // The amount before the fee was waived
  amountWaived: {
    color: colors.muted,
    textDecorationLine: "line-through",
  },
  discountInfo: {
    flexDirection: "row",
    alignItems: "center",
    marginTop: 4,
    gap: 4,
  },
  discountText: {
    fontSize: 12,
    color: colors.green,
  },
  detailsSection: {
    gap: 8,
  },
  detailRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
  },
  detailLabel: {
    fontSize: 13,
    color: colors.muted,
  },
  detailValue: {
    fontSize: 13,
    color: colors.ink,
    fontWeight: "500",
  },
  // Pay Button
  payButton: {
    marginTop: 0,
  },
  payButtonGradient: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    paddingVertical: 14,
    gap: 8,
  },
  payButtonText: {
    fontSize: 15,
    fontWeight: "600",
    color: colors.white,
  },
  // Child Section (Parent)
  childSection: {
    backgroundColor: colors.white,
    borderRadius: 16,
    marginBottom: 16,
    shadowColor: "#000",
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.05,
    shadowRadius: 8,
    elevation: 2,
    overflow: "hidden",
  },
  childHeader: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    padding: 16,
    borderBottomWidth: 1,
    borderBottomColor: colors.line,
  },
  childInfo: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
  },
  childAvatar: {
    backgroundColor: colors.brandSoft,
    width: 44,
    height: 44,
    borderRadius: 22,
    justifyContent: "center",
    alignItems: "center",
  },
  childName: {
    fontSize: 16,
    fontWeight: "600",
    color: colors.ink,
  },
  childMeta: {
    fontSize: 13,
    color: colors.muted,
    marginTop: 2,
  },
  childRequests: {
    padding: 12,
  },
  // Empty State
  emptyState: {
    alignItems: "center",
    paddingVertical: 48,
    paddingHorizontal: 32,
  },
  emptyIcon: {
    backgroundColor: colors.graySoft,
    width: 96,
    height: 96,
    borderRadius: 48,
    justifyContent: "center",
    alignItems: "center",
    marginBottom: 16,
  },
  emptyTitle: {
    fontSize: 17,
    fontWeight: "600",
    color: colors.ink,
    marginBottom: 8,
    textAlign: "center",
  },
  emptySubtitle: {
    fontSize: 14,
    color: colors.muted,
    textAlign: "center",
    lineHeight: 20,
  },
});
