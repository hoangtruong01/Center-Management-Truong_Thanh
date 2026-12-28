import React, { useEffect, useState } from "react";
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  TouchableOpacity,
  RefreshControl,
  Alert,
  ActivityIndicator,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { friendlyError } from "@/lib/errors";
import { goBack } from "@/lib/navigation/go-back";
import { Ionicons } from "@expo/vector-icons";
import { useFinanceStore } from "@/lib/stores";
import { payoutConfirmedAt, payoutNotifiedAt } from "@/lib/finance/payout";
import { colors } from "@/lib/theme/colors";

// dd/MM/yyyy HH:mm in device local time (date-fns was imported here but never
// added to package.json, which broke the bundle on a clean install)
const formatDateTime = (value: string | Date | undefined) => {
  if (!value) return "—";
  const d = new Date(value);
  if (isNaN(d.getTime())) return "—";
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${pad(d.getDate())}/${pad(d.getMonth() + 1)}/${d.getFullYear()} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
};

const formatCurrency = (amount: number) => {
  return new Intl.NumberFormat("vi-VN", {
    style: "currency",
    currency: "VND",
  }).format(amount);
};

export default function PayrollScreen() {
  const { myPayouts, fetchMyPayouts, confirmPayout, isLoading } = useFinanceStore();
  const [isConfirming, setIsConfirming] = useState<string | null>(null);

  useEffect(() => {
    fetchMyPayouts();
  }, []);

  const handleConfirm = (payoutId: string, amount: number) => {
    Alert.alert(
      "Xác nhận nhận tiền",
      `Bạn chắc chắn đã nhận đủ ${formatCurrency(amount)} tiền mặt?`,
      [
        { text: "Hủy", style: "cancel" },
        {
          text: "Xác nhận",
          onPress: async () => {
            setIsConfirming(payoutId);
            try {
              await confirmPayout(payoutId);
              Alert.alert("Thành công", "Đã xác nhận nhận lương thành công.");
            } catch (error: any) {
              Alert.alert("Lỗi", friendlyError(error, "Không thể xác nhận lúc này."));
            } finally {
              setIsConfirming(null);
            }
          },
        },
      ]
    );
  };

  const renderPayoutItem = (payout: any) => {
    const isPending = payout.status === "notified";

    return (
      <View key={payout._id} style={styles.card}>
        <View style={styles.cardHeader}>
          <View>
            <Text style={styles.className}>{payout.classId?.name}</Text>
            <Text style={styles.blockInfo}>Đợt thanh toán #{payout.blockNumber}</Text>
          </View>
          <View style={[styles.statusBadge, isPending ? styles.statusPending : styles.statusConfirmed]}>
            <Text style={[styles.statusText, isPending ? styles.statusTextPending : styles.statusTextConfirmed]}>
              {isPending ? "Chờ xác nhận" : "Đã nhận tiền"}
            </Text>
          </View>
        </View>

        <View style={styles.divider} />

        <View style={styles.cardBody}>
          <View style={styles.row}>
            <Text style={styles.label}>Số tiền:</Text>
            <Text style={styles.amount}>{formatCurrency(payout.amount)}</Text>
          </View>
          <View style={styles.row}>
            <Text style={styles.label}>Ngày thông báo:</Text>
            <Text style={styles.value}>
              {formatDateTime(payoutNotifiedAt(payout))}
            </Text>
          </View>
          {!!payoutConfirmedAt(payout) && (
            <View style={styles.row}>
              <Text style={styles.label}>Ngày xác nhận:</Text>
              <Text style={styles.value}>
                {formatDateTime(payoutConfirmedAt(payout))}
              </Text>
            </View>
          )}
        </View>

        {isPending && (
          <TouchableOpacity
            style={styles.confirmButton}
            onPress={() => handleConfirm(payout._id, payout.amount)}
            disabled={isConfirming === payout._id}
          >
            {isConfirming === payout._id ? (
              <ActivityIndicator color={colors.white} size="small" />
            ) : (
              <>
                <Ionicons name="checkmark-circle" size={20} color={colors.white} />
                <Text style={styles.confirmButtonText}>Xác nhận đã nhận tiền mặt</Text>
              </>
            )}
          </TouchableOpacity>
        )}
      </View>
    );
  };

  return (
    <SafeAreaView style={styles.container}>
      <View style={styles.header}>
        <TouchableOpacity onPress={() => goBack()} style={styles.backButton} accessibilityRole="button" accessibilityLabel="Quay lại">
          <Ionicons name="arrow-back" size={24} color={colors.ink} />
        </TouchableOpacity>
        <Text style={styles.headerTitle}>Lịch sử tiền lương</Text>
        <View style={{ width: 44 }} />
      </View>

      <ScrollView
        contentContainerStyle={styles.scrollContent}
        refreshControl={
          <RefreshControl refreshing={isLoading && !isConfirming} onRefresh={fetchMyPayouts} />
        }
      >
        {myPayouts.length === 0 ? (
          <View style={styles.emptyContainer}>
            <Ionicons name="cash-outline" size={64} color={colors.line} />
            <Text style={styles.emptyText}>Chưa có thông tin phiếu lương nào</Text>
          </View>
        ) : (
          myPayouts.map(renderPayoutItem)
        )}
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: colors.page,
  },
  header: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: 16,
    paddingVertical: 12,
    backgroundColor: colors.white,
    borderBottomWidth: 1,
    borderBottomColor: colors.line,
  },
  backButton: {
    padding: 8,
  },
  headerTitle: {
    fontSize: 18,
    fontWeight: "600",
    color: colors.ink,
  },
  scrollContent: {
    padding: 16,
    paddingBottom: 32,
  },
  card: {
    backgroundColor: colors.white,
    borderRadius: 12,
    padding: 16,
    marginBottom: 16,
    elevation: 2,
    shadowColor: "#000",
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.1,
    shadowRadius: 2,
  },
  cardHeader: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "flex-start",
    marginBottom: 12,
  },
  className: {
    fontSize: 16,
    fontWeight: "700",
    color: colors.ink,
  },
  blockInfo: {
    fontSize: 13,
    color: colors.muted,
    marginTop: 2,
  },
  statusBadge: {
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 20,
  },
  statusPending: {
    backgroundColor: colors.amberSoft,
  },
  statusConfirmed: {
    backgroundColor: colors.greenSoft,
  },
  statusText: {
    fontSize: 12,
    fontWeight: "600",
  },
  statusTextPending: {
    color: colors.amber,
  },
  statusTextConfirmed: {
    color: colors.green,
  },
  divider: {
    height: 1,
    backgroundColor: colors.page,
    marginBottom: 12,
  },
  cardBody: {
    marginBottom: 16,
  },
  row: {
    flexDirection: "row",
    justifyContent: "space-between",
    marginBottom: 6,
  },
  label: {
    fontSize: 14,
    color: colors.muted,
  },
  value: {
    fontSize: 14,
    color: colors.ink,
    fontWeight: "500",
  },
  amount: {
    fontSize: 16,
    fontWeight: "700",
    color: colors.green,
  },
  confirmButton: {
    backgroundColor: colors.brand,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    paddingVertical: 12,
    borderRadius: 8,
    gap: 8,
  },
  confirmButtonText: {
    color: colors.white,
    fontSize: 15,
    fontWeight: "600",
  },
  emptyContainer: {
    alignItems: "center",
    justifyContent: "center",
    marginTop: 100,
  },
  emptyText: {
    fontSize: 16,
    color: colors.muted,
    marginTop: 12,
  },
});
