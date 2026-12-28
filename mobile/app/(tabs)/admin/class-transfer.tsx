import { useCallback, useEffect, useMemo, useState } from "react";
import {
  ActivityIndicator,
  Alert,
  RefreshControl,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from "react-native";
import Animated from "react-native-reanimated";
import { SafeAreaView } from "react-native-safe-area-context";
import { closeGap, LeavingRow, useLeaving } from "@/components/ui";
import { showDone } from "@/lib/stores/done-store";
import { Ionicons } from "@expo/vector-icons";
import {
  useClassesStore,
  type ClassTransferRequest,
} from "@/lib/stores/classes-store";
import { bulkFailureText, failedIds, type BulkResult } from "@/lib/classes/bulk-transfer";
import { colors } from "@/lib/theme/colors";

type StatusFilter = "all" | "pending" | "approved" | "rejected";

const STATUS_LABEL: Record<StatusFilter, string> = {
  all: "Tất cả",
  pending: "Chờ duyệt",
  approved: "Đã duyệt",
  rejected: "Đã từ chối",
};

export default function AdminClassTransferScreen() {
  const {
    fetchClassTransferRequests,
    approveClassTransferRequest,
    rejectClassTransferRequest,
    bulkApproveClassTransferRequests,
    bulkRejectClassTransferRequests,
    isLoading,
  } = useClassesStore();

  const [requests, setRequests] = useState<ClassTransferRequest[]>([]);
  const [loading, setLoading] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [searchQuery, setSearchQuery] = useState("");
  const [statusFilter, setStatusFilter] = useState<StatusFilter>("pending");
  const [selectedIds, setSelectedIds] = useState<string[]>([]);

  const { leave, show, isLeaving } = useLeaving<ClassTransferRequest>();

  /** `quiet`: the list stays on screen meanwhile. */
  const loadRequests = useCallback(async (quiet = false) => {
    if (!quiet) setLoading(true);
    setError(null);
    try {
      const data = await fetchClassTransferRequests();
      setRequests(data);
    } catch (err: any) {
      setError(err?.message || "Không tải được danh sách yêu cầu chuyển lớp");
    } finally {
      setLoading(false);
    }
  }, [fetchClassTransferRequests]);

  useEffect(() => {
    loadRequests();
  }, [loadRequests]);

  useEffect(() => {
    setSelectedIds([]);
  }, [statusFilter, searchQuery]);

  const onRefresh = useCallback(async () => {
    setRefreshing(true);
    await loadRequests();
    setRefreshing(false);
  }, [loadRequests]);

  const filteredRequests = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();

    return show(requests).filter((item) => {
      if (statusFilter !== "all" && item.status !== statusFilter) {
        return false;
      }

      if (!q) {
        return true;
      }

      const studentName = item.metadata?.studentName?.toLowerCase() || "";
      const fromClass = item.metadata?.fromClassName?.toLowerCase() || "";
      const toClass = item.metadata?.toClassName?.toLowerCase() || "";

      return (
        studentName.includes(q) || fromClass.includes(q) || toClass.includes(q)
      );
    });
  }, [requests, searchQuery, show, statusFilter]);

  const sortedRequests = useMemo(() => {
    return [...filteredRequests].sort((a, b) => {
      const aPending = a.status === "pending";
      const bPending = b.status === "pending";

      if (aPending !== bPending) {
        return aPending ? -1 : 1;
      }

      const aTime = new Date(a.updatedAt || a.createdAt || 0).getTime();
      const bTime = new Date(b.updatedAt || b.createdAt || 0).getTime();
      return bTime - aTime;
    });
  }, [filteredRequests]);

  const pendingIds = useMemo(
    () =>
      sortedRequests.filter((r) => r.status === "pending" && !isLeaving(r._id)).map((r) => r._id),
    [isLeaving, sortedRequests],
  );

  const allPendingSelected =
    pendingIds.length > 0 && pendingIds.every((id) => selectedIds.includes(id));

  const toggleSelectAllPending = () => {
    if (allPendingSelected) {
      setSelectedIds((prev) => prev.filter((id) => !pendingIds.includes(id)));
      return;
    }

    setSelectedIds((prev) => Array.from(new Set([...prev, ...pendingIds])));
  };

  const toggleSelectOne = (id: string) => {
    setSelectedIds((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id],
    );
  };

  /** These went through: they slide out of "Chờ duyệt", elsewhere only their status changes. */
  const settle = async (ids: string[], status: "approved" | "rejected") => {
    if (ids.length > 0) {
      const what = ids.length > 1 ? `${ids.length} yêu cầu` : "yêu cầu";
      showDone(`${status === "approved" ? "Đã duyệt" : "Đã từ chối"} ${what} chuyển lớp`);
      if (statusFilter === "pending") leave(requests.filter((r) => ids.includes(r._id)));
      setRequests((all) => all.map((r) => (ids.includes(r._id) ? { ...r, status } : r)));
      setSelectedIds((all) => all.filter((id) => !ids.includes(id)));
    }
    await loadRequests(true);
  };

  const handleApprove = async (requestId: string) => {
    Alert.alert("Duyệt yêu cầu", "Xác nhận duyệt yêu cầu chuyển lớp này?", [
      { text: "Hủy", style: "cancel" },
      {
        text: "Duyệt",
        style: "default",
        onPress: async () => {
          try {
            await approveClassTransferRequest(requestId);
            await settle([requestId], "approved");
          } catch (err: any) {
            Alert.alert("Lỗi", err?.message || "Duyệt yêu cầu thất bại");
          }
        },
      },
    ]);
  };

  const handleReject = async (requestId: string) => {
    Alert.alert("Từ chối yêu cầu", "Xác nhận từ chối yêu cầu chuyển lớp này?", [
      { text: "Hủy", style: "cancel" },
      {
        text: "Từ chối",
        style: "destructive",
        onPress: async () => {
          try {
            await rejectClassTransferRequest(requestId);
            await settle([requestId], "rejected");
          } catch (err: any) {
            Alert.alert("Lỗi", err?.message || "Từ chối yêu cầu thất bại");
          }
        },
      },
    ]);
  };

  const showBulkResult = async (result: BulkResult, verb: "duyệt" | "từ chối") => {
    const nameOf = (id: string) => requests.find((r) => r._id === id)?.metadata?.studentName;
    const text = bulkFailureText(result, nameOf, verb);
    if (text) Alert.alert(`Có yêu cầu chưa ${verb} được`, text);
    const failed = failedIds(result);
    // A refusal without its id: only the server knows which ones went through.
    const passed = failed.length === result.failed ? selectedIds.filter((id) => !failed.includes(id)) : [];
    await settle(passed, verb === "duyệt" ? "approved" : "rejected");
    setSelectedIds(failed);
  };

  const handleBulkApprove = async () => {
    if (selectedIds.length === 0) {
      return;
    }

    Alert.alert(
      "Duyệt hàng loạt",
      `Xác nhận duyệt ${selectedIds.length} yêu cầu đã chọn?`,
      [
        { text: "Hủy", style: "cancel" },
        {
          text: "Duyệt",
          onPress: async () => {
            try {
              const result =
                await bulkApproveClassTransferRequests(selectedIds);
              await showBulkResult(result, "duyệt");
            } catch (err: any) {
              Alert.alert("Lỗi", err?.message || "Duyệt hàng loạt thất bại");
            }
          },
        },
      ],
    );
  };

  const handleBulkReject = async () => {
    if (selectedIds.length === 0) {
      return;
    }

    Alert.alert(
      "Từ chối hàng loạt",
      `Xác nhận từ chối ${selectedIds.length} yêu cầu đã chọn?`,
      [
        { text: "Hủy", style: "cancel" },
        {
          text: "Từ chối",
          style: "destructive",
          onPress: async () => {
            try {
              const result = await bulkRejectClassTransferRequests(selectedIds);
              await showBulkResult(result, "từ chối");
            } catch (err: any) {
              Alert.alert("Lỗi", err?.message || "Từ chối hàng loạt thất bại");
            }
          },
        },
      ],
    );
  };

  const renderItem = ({ item }: { item: ClassTransferRequest }) => {
    const isPending = item.status === "pending";
    const isSelected = selectedIds.includes(item._id);

    return (
      <View style={styles.card}>
        <View style={styles.cardHeader}>
          <View style={styles.cardLeft}>
            {isPending ? (
              <TouchableOpacity
                style={styles.checkbox}
                onPress={() => toggleSelectOne(item._id)}
                hitSlop={12}
                accessibilityRole="checkbox"
                accessibilityState={{ checked: isSelected }}
                accessibilityLabel={`Chọn ${item.metadata?.studentName || "học sinh"}`}
              >
                <Ionicons
                  name={isSelected ? "checkbox" : "square-outline"}
                  size={20}
                  color={isSelected ? colors.brandDark : colors.muted}
                />
              </TouchableOpacity>
            ) : null}
            <View>
              <Text style={styles.studentName}>
                {item.metadata?.studentName || "Học sinh"}
              </Text>
              <Text style={styles.classPath}>
                {item.metadata?.fromClassName || "Lớp nguồn"} {"->"}{" "}
                {item.metadata?.toClassName || "Lớp đích"}
              </Text>
            </View>
          </View>

          <View
            style={[
              styles.statusBadge,
              item.status === "pending"
                ? styles.pendingBadge
                : item.status === "approved"
                  ? styles.approvedBadge
                  : styles.rejectedBadge,
            ]}
          >
            <Text style={styles.statusText}>{STATUS_LABEL[item.status]}</Text>
          </View>
        </View>

        {item.metadata?.reason ? (
          <Text style={styles.metaText}>Lý do: {item.metadata.reason}</Text>
        ) : null}

        {item.metadata?.rejectReason ? (
          <Text style={[styles.metaText, styles.rejectText]}>
            Lý do từ chối: {item.metadata.rejectReason}
          </Text>
        ) : null}

        {isPending ? (
          <View style={styles.actionsRow}>
            <TouchableOpacity
              style={[styles.actionButton, styles.approveButton]}
              onPress={() => handleApprove(item._id)}
              disabled={isLoading}
            >
              <Text style={styles.actionButtonText}>Duyệt</Text>
            </TouchableOpacity>
            <TouchableOpacity
              style={[styles.actionButton, styles.rejectButton]}
              onPress={() => handleReject(item._id)}
              disabled={isLoading}
            >
              <Text style={styles.actionButtonText}>Từ chối</Text>
            </TouchableOpacity>
          </View>
        ) : null}
      </View>
    );
  };

  return (
    <SafeAreaView style={styles.container} edges={["bottom"]}>
      <View style={styles.header}>
        <Text style={styles.title}>Quản lý chuyển lớp</Text>
        <Text style={styles.subtitle}>
          Duyệt hoặc từ chối yêu cầu trước khi chuyển lớp
        </Text>
      </View>

      <TextInput
        style={styles.searchInput}
        placeholder="Tìm theo học sinh hoặc tên lớp"
        value={searchQuery}
        onChangeText={setSearchQuery}
        placeholderTextColor={colors.muted}
      />

      <View style={styles.filterRow}>
        {(Object.keys(STATUS_LABEL) as StatusFilter[]).map((status) => (
          <TouchableOpacity
            key={status}
            style={[
              styles.filterPill,
              statusFilter === status && styles.filterPillActive,
            ]}
            onPress={() => setStatusFilter(status)}
          >
            <Text
              style={[
                styles.filterPillText,
                statusFilter === status && styles.filterPillTextActive,
              ]}
            >
              {STATUS_LABEL[status]}
            </Text>
          </TouchableOpacity>
        ))}
      </View>

      {pendingIds.length > 0 ? (
        <View style={styles.bulkBar}>
          <TouchableOpacity
            style={styles.bulkSelectBtn}
            onPress={toggleSelectAllPending}
          >
            <Ionicons
              name={allPendingSelected ? "checkbox" : "square-outline"}
              size={18}
              color={colors.ink}
            />
            <Text style={styles.bulkSelectText}>Chọn tất cả chờ duyệt</Text>
          </TouchableOpacity>

          <View style={styles.bulkActions}>
            <TouchableOpacity
              style={[styles.bulkActionBtn, styles.approveButton]}
              onPress={handleBulkApprove}
              disabled={selectedIds.length === 0 || isLoading}
            >
              <Text style={styles.actionButtonText}>
                Duyệt ({selectedIds.length})
              </Text>
            </TouchableOpacity>
            <TouchableOpacity
              style={[styles.bulkActionBtn, styles.rejectButton]}
              onPress={handleBulkReject}
              disabled={selectedIds.length === 0 || isLoading}
            >
              <Text style={styles.actionButtonText}>Từ chối</Text>
            </TouchableOpacity>
          </View>
        </View>
      ) : null}

      {error ? <Text style={styles.errorText}>{error}</Text> : null}

      {loading ? (
        <View style={styles.loadingWrap}>
          <ActivityIndicator size="large" color={colors.brandDark} />
          <Text style={styles.loadingText}>Đang tải yêu cầu...</Text>
        </View>
      ) : (
        <Animated.FlatList
          itemLayoutAnimation={closeGap}
          data={sortedRequests}
          keyExtractor={(item) => item._id}
          renderItem={(row) => (
            <LeavingRow out={isLeaving(row.item._id)}>{renderItem(row)}</LeavingRow>
          )}
          contentContainerStyle={styles.listContent}
          ListEmptyComponent={
            error ? null : (
              <Text style={styles.emptyText}>
                {statusFilter === "pending" && !searchQuery.trim()
                  ? "Đã xử lý hết yêu cầu chuyển lớp."
                  : "Không có yêu cầu phù hợp với bộ lọc hiện tại."}
              </Text>
            )
          }
          refreshControl={
            <RefreshControl refreshing={refreshing} onRefresh={onRefresh} />
          }
        />
      )}
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: colors.page,
    paddingHorizontal: 16,
    paddingTop: 12,
  },
  header: {
    marginBottom: 12,
  },
  title: {
    fontSize: 20,
    fontWeight: "700",
    color: colors.ink,
  },
  subtitle: {
    fontSize: 13,
    color: colors.muted,
    marginTop: 4,
  },
  searchInput: {
    backgroundColor: colors.white,
    borderColor: colors.line,
    borderWidth: 1,
    borderRadius: 12,
    paddingHorizontal: 12,
    paddingVertical: 10,
    color: colors.ink,
    marginBottom: 10,
  },
  filterRow: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 8,
    marginBottom: 10,
  },
  filterPill: {
    minHeight: 44,
    justifyContent: "center",
    borderRadius: 999,
    borderWidth: 1,
    borderColor: colors.line,
    paddingHorizontal: 10,
    paddingVertical: 6,
    backgroundColor: colors.white,
  },
  filterPillActive: {
    borderColor: colors.brand,
    backgroundColor: colors.brandSoft,
  },
  filterPillText: {
    color: colors.muted,
    fontSize: 12,
    fontWeight: "600",
  },
  filterPillTextActive: {
    color: colors.brandDark,
  },
  bulkBar: {
    borderRadius: 12,
    borderWidth: 1,
    borderColor: colors.brand,
    backgroundColor: colors.brandSoft,
    padding: 10,
    marginBottom: 10,
    gap: 10,
  },
  bulkSelectBtn: {
    minHeight: 44,
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
  },
  bulkSelectText: {
    color: colors.ink,
    fontSize: 13,
    fontWeight: "600",
  },
  bulkActions: {
    flexDirection: "row",
    gap: 8,
  },
  bulkActionBtn: {
    minHeight: 44,
    justifyContent: "center",
    borderRadius: 8,
    paddingHorizontal: 12,
    paddingVertical: 8,
  },
  listContent: {
    paddingBottom: 24,
  },
  card: {
    backgroundColor: colors.white,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: colors.line,
    padding: 12,
    marginBottom: 10,
    gap: 8,
  },
  cardHeader: {
    flexDirection: "row",
    alignItems: "flex-start",
    justifyContent: "space-between",
    gap: 8,
  },
  cardLeft: {
    flexDirection: "row",
    alignItems: "flex-start",
    gap: 8,
    flex: 1,
  },
  checkbox: {
    paddingTop: 2,
  },
  studentName: {
    fontSize: 15,
    fontWeight: "700",
    color: colors.ink,
  },
  classPath: {
    fontSize: 13,
    color: colors.muted,
    marginTop: 2,
  },
  statusBadge: {
    borderRadius: 999,
    paddingHorizontal: 10,
    paddingVertical: 4,
  },
  pendingBadge: {
    backgroundColor: colors.amberSoft,
  },
  approvedBadge: {
    backgroundColor: colors.greenSoft,
  },
  rejectedBadge: {
    backgroundColor: colors.redSoft,
  },
  statusText: {
    fontSize: 11,
    fontWeight: "700",
    color: colors.ink,
  },
  metaText: {
    fontSize: 12,
    color: colors.muted,
  },
  rejectText: {
    color: colors.red,
  },
  actionsRow: {
    flexDirection: "row",
    gap: 8,
  },
  actionButton: {
    minHeight: 44,
    justifyContent: "center",
    borderRadius: 8,
    paddingHorizontal: 14,
    paddingVertical: 8,
  },
  approveButton: {
    backgroundColor: colors.green,
  },
  rejectButton: {
    backgroundColor: colors.red,
  },
  actionButtonText: {
    color: colors.white,
    fontSize: 12,
    fontWeight: "700",
  },
  errorText: {
    color: colors.red,
    fontSize: 13,
    marginBottom: 8,
  },
  loadingWrap: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
    gap: 10,
  },
  loadingText: {
    color: colors.muted,
    fontSize: 13,
  },
  emptyText: {
    textAlign: "center",
    color: colors.muted,
    marginTop: 36,
    fontSize: 14,
  },
});
