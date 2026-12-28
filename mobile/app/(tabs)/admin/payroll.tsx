import { useEffect, useState, useCallback, useMemo } from "react";
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  TouchableOpacity,
  RefreshControl,
  Dimensions,
  ActivityIndicator,
  FlatList,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { Ionicons } from "@expo/vector-icons";
import { IconText } from "@/components/ui/IconText";
import { useFinanceStore, ClassPayrollSummary, PayrollBlock } from "@/lib/stores/finance-store";
import { useBranchesStore } from "@/lib/stores/branches-store";
import { Redirect } from "expo-router";
import { ADMIN_PAYROLL_ENABLED } from "@/lib/finance/flags";
import { colors } from "@/lib/theme/colors";

const { width } = Dimensions.get("window");

/** Hidden until the backend route and the split rule exist (see flags.ts). */
export default function AdminPayrollRoute() {
  if (!ADMIN_PAYROLL_ENABLED) return <Redirect href="/(tabs)/admin" />;
  return <PayrollScreen />;
}

const formatCurrency = (amount: number): string => {
  return amount.toLocaleString("vi-VN") + " ₫";
};

function PayrollScreen() {
  const {
    payrollSummaries,
    isLoading,
    error,
    fetchPayroll,
    clearError,
  } = useFinanceStore();

  const { branches, fetchBranches } = useBranchesStore();
  const [selectedBranch, setSelectedBranch] = useState<string>("ALL");
  const [expandedClassId, setExpandedClassId] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);

  useEffect(() => {
    fetchBranches();
  }, []);

  useEffect(() => {
    fetchPayroll(selectedBranch);
  }, [selectedBranch]);

  const onRefresh = useCallback(async () => {
    setRefreshing(true);
    await fetchPayroll(selectedBranch);
    setRefreshing(false);
  }, [selectedBranch]);

  const toggleExpand = (classId: string) => {
    setExpandedClassId(expandedClassId === classId ? null : classId);
  };

  const renderBlock = (block: PayrollBlock) => (
    <View key={block.blockNumber} style={styles.blockCard}>
      <View style={styles.blockHeader}>
        <View style={styles.blockBadge}>
          <Text style={styles.blockBadgeText}>Buổi {block.sessionRange}</Text>
        </View>
        <View style={[styles.statusBadge, { backgroundColor: block.paymentStatus === "fully_paid" ? colors.greenSoft : colors.redSoft }]}>
          <Text style={[styles.statusBadgeText, { color: block.paymentStatus === "fully_paid" ? colors.green : colors.red }]}>
            {block.paymentStatus === "fully_paid" ? "Đã thu đủ" : "Chưa đủ"}
          </Text>
        </View>
      </View>
      
      <View style={styles.blockMetrics}>
        <View style={styles.metricItem}>
          <Text style={styles.metricLabel}>Doanh thu</Text>
          <Text style={styles.metricValue}>{formatCurrency(block.totalRevenue)}</Text>
        </View>
        <View style={styles.metricItem}>
          <Text style={styles.metricLabel}>Lương GV (70%)</Text>
          <Text style={[styles.metricValue, { color: colors.green }]}>{formatCurrency(block.teacherShare)}</Text>
        </View>
        <View style={styles.metricItem}>
          <Text style={styles.metricLabel}>Trung tâm (30%)</Text>
          <Text style={[styles.metricValue, { color: colors.brandDark }]}>{formatCurrency(block.centerShare)}</Text>
        </View>
      </View>
      <View style={styles.blockFooter}>
        <IconText icon="people" size={14} style={styles.blockFooterText}>
          {block.paidStudentCount}/{block.studentCount} học sinh đã đóng phí
        </IconText>
      </View>
    </View>
  );

  const renderClassItem = ({ item }: { item: ClassPayrollSummary }) => {
    const isExpanded = expandedClassId === item.classId;
    return (
      <View style={styles.classCard}>
        <TouchableOpacity 
          style={styles.classCardHeader} 
          onPress={() => toggleExpand(item.classId)}
          activeOpacity={0.7}
        >
          <View style={styles.classInfo}>
            <Text style={styles.className}>{item.className}</Text>
            <IconText icon="person" style={styles.teacherName}>{item.teacherName}</IconText>
          </View>
          <View style={styles.classTotals}>
            <Text style={styles.totalLabel}>Tổng lương GV</Text>
            <Text style={styles.totalValue}>{formatCurrency(item.totalTeacherShare)}</Text>
          </View>
          <Ionicons 
            name={isExpanded ? "chevron-up" : "chevron-down"} 
            size={20} 
            color={colors.muted}
          />
        </TouchableOpacity>

        {isExpanded && (
          <View style={styles.expandedContent}>
            <View style={styles.divider} />
            <Text style={styles.blocksTitle}>Chi tiết theo đợt (10 buổi)</Text>
            {item.blocks.map(renderBlock)}
          </View>
        )}
      </View>
    );
  };

  return (
    <SafeAreaView style={styles.container} edges={["left", "right"]}>
      <View style={[styles.header, { backgroundColor: colors.brand }]}>
        <View style={styles.headerContent}>
          <Ionicons name="cash" size={24} color={colors.white} />
          <Text style={styles.headerTitle}>Tính lương giáo viên (70/30)</Text>
        </View>
        <Text style={styles.headerSubtitle}>
          Dựa trên số tiền học sinh đã thực đóng
        </Text>
      </View>

      <View style={styles.filterBar}>
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.filterScroll}>
          <TouchableOpacity 
            style={[styles.filterChip, selectedBranch === "ALL" && styles.filterChipActive]}
            onPress={() => setSelectedBranch("ALL")}
          >
            <Text style={[styles.filterChipText, selectedBranch === "ALL" && styles.filterChipTextActive]}>Tất cả cơ sở</Text>
          </TouchableOpacity>
          {branches.map(branch => (
            <TouchableOpacity 
              key={branch._id}
              style={[styles.filterChip, selectedBranch === branch._id && styles.filterChipActive]}
              onPress={() => setSelectedBranch(branch._id)}
            >
              <Text style={[styles.filterChipText, selectedBranch === branch._id && styles.filterChipTextActive]}>{branch.name}</Text>
            </TouchableOpacity>
          ))}
        </ScrollView>
      </View>

      {isLoading && !refreshing ? (
        <View style={styles.centerBox}>
          <ActivityIndicator size="large" color={colors.brandDark} />
          <Text style={styles.loadingText}>Đang tính toán bảng lương...</Text>
        </View>
      ) : error ? (
        <View style={styles.centerBox}>
          <Ionicons name="alert-circle" size={48} color={colors.red} />
          <Text style={styles.errorText}>{error}</Text>
          <TouchableOpacity style={styles.retryBtn} onPress={() => fetchPayroll(selectedBranch)}>
            <Text style={styles.retryText}>Thử lại</Text>
          </TouchableOpacity>
        </View>
      ) : payrollSummaries.length === 0 ? (
        <View style={styles.centerBox}>
          <Ionicons name="receipt-outline" size={48} color={colors.muted} />
          <Text style={styles.emptyText}>Chưa có dữ liệu lương trong kỳ này</Text>
        </View>
      ) : (
        <FlatList
          data={payrollSummaries}
          renderItem={renderClassItem}
          keyExtractor={item => item.classId}
          contentContainerStyle={styles.listContent}
          refreshControl={
            <RefreshControl refreshing={refreshing} onRefresh={onRefresh} colors={[colors.brand]} />
          }
        />
      )}
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: colors.page },
  header: { padding: 20, borderBottomLeftRadius: 24, borderBottomRightRadius: 24 },
  headerContent: { flexDirection: "row", alignItems: "center", gap: 10 },
  headerTitle: { fontSize: 20, fontWeight: "700", color: colors.white },
  headerSubtitle: { fontSize: 13, color: "rgba(255,255,255,0.8)", marginTop: 4 },
  
  filterBar: { paddingVertical: 12, backgroundColor: colors.white, borderBottomWidth: 1, borderBottomColor: colors.line },
  filterScroll: { paddingHorizontal: 16, gap: 8 },
  filterChip: { paddingHorizontal: 16, paddingVertical: 8, borderRadius: 20, backgroundColor: colors.page, borderWidth: 1, borderColor: colors.line },
  filterChipActive: { backgroundColor: colors.brand, borderColor: colors.brand },
  filterChipText: { fontSize: 13, color: colors.muted, fontWeight: "500" },
  filterChipTextActive: { color: colors.white },

  listContent: { padding: 16, gap: 16 },
  classCard: { backgroundColor: "#FFFFFF", borderRadius: 16, overflow: "hidden", elevation: 2, shadowColor: "#000", shadowOffset: { width: 0, height: 1 }, shadowOpacity: 0.05, shadowRadius: 5 },
  classCardHeader: { padding: 16, flexDirection: "row", alignItems: "center", gap: 12 },
  classInfo: { flex: 1 },
  className: { fontSize: 16, fontWeight: "700", color: colors.ink },
  teacherName: { fontSize: 13, color: colors.muted, marginTop: 2 },
  classTotals: { alignItems: "flex-end", marginRight: 8 },
  totalLabel: { fontSize: 10, color: colors.muted, textTransform: "uppercase" },
  totalValue: { fontSize: 15, fontWeight: "700", color: colors.green },
  
  expandedContent: { padding: 16, paddingTop: 0, backgroundColor: colors.page },
  divider: { height: 1, backgroundColor: colors.graySoft, marginBottom: 16 },
  blocksTitle: { fontSize: 13, fontWeight: "600", color: colors.ink, marginBottom: 12 },
  blockCard: { backgroundColor: colors.white, borderRadius: 12, padding: 12, marginBottom: 12, borderWidth: 1, borderColor: colors.line },
  blockHeader: { flexDirection: "row", justifyContent: "space-between", marginBottom: 12 },
  blockBadge: { backgroundColor: colors.brandSoft, paddingHorizontal: 8, paddingVertical: 2, borderRadius: 6 },
  blockBadgeText: { fontSize: 11, fontWeight: "600", color: colors.brandDark },
  statusBadge: { paddingHorizontal: 8, paddingVertical: 2, borderRadius: 6 },
  statusBadgeText: { fontSize: 11, fontWeight: "600" },
  
  blockMetrics: { flexDirection: "row", justifyContent: "space-between", gap: 8 },
  metricItem: { flex: 1 },
  metricLabel: { fontSize: 10, color: colors.muted, marginBottom: 2 },
  metricValue: { fontSize: 12, fontWeight: "700", color: colors.ink },
  blockFooter: { marginTop: 10, paddingTop: 8, borderTopWidth: 1, borderTopColor: colors.line },
  blockFooterText: { fontSize: 11, color: colors.muted },

  centerBox: { flex: 1, alignItems: "center", justifyContent: "center", padding: 40 },
  loadingText: { marginTop: 16, fontSize: 14, color: colors.muted },
  errorText: { marginTop: 12, fontSize: 14, color: colors.red, textAlign: "center" },
  retryBtn: { marginTop: 20, paddingHorizontal: 24, paddingVertical: 10, backgroundColor: colors.brand, borderRadius: 12 },
  retryText: { color: colors.white, fontWeight: "600" },
  emptyText: { marginTop: 12, fontSize: 14, color: colors.muted },
});
