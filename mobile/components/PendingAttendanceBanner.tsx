import { useState } from "react";
import {
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
  ActivityIndicator,
  Alert,
  StyleProp,
  ViewStyle,
} from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { DASH, toDate } from "@/lib/format/date";
import {
  isWaiting,
  useOfflineAttendanceStore,
  PendingAttendance,
} from "@/lib/offline/attendance-queue";

const formatDay = (iso: string) => {
  const d = toDate(iso);
  return d
    ? d.toLocaleDateString("vi-VN", { weekday: "short", day: "2-digit", month: "2-digit" })
    : DASH;
};

/**
 * Shows attendance saved on the phone that has not reached the server yet.
 * Renders nothing when everything is synced.
 */
export default function PendingAttendanceBanner({
  style,
}: {
  style?: StyleProp<ViewStyle>;
}) {
  const items = useOfflineAttendanceStore((s) => s.items);
  const isSyncing = useOfflineAttendanceStore((s) => s.isSyncing);
  const flush = useOfflineAttendanceStore((s) => s.flush);
  const remove = useOfflineAttendanceStore((s) => s.remove);
  const [expanded, setExpanded] = useState(false);

  if (items.length === 0) return null;

  const waiting = items.filter(isWaiting);
  const failed = items.filter((i) => i.failedMessage);
  const noticed = items.filter((i) => i.sentNotice && !i.failedMessage);

  const handleRetry = async () => {
    const { sent, remaining } = await flush();
    if (sent > 0 && remaining === 0) {
      Alert.alert("Đã đồng bộ", "Tất cả điểm danh đã được gửi lên hệ thống.");
    } else if (sent === 0 && waiting.length > 0) {
      Alert.alert(
        "Chưa gửi được",
        "Vẫn chưa kết nối được máy chủ. Ứng dụng sẽ tự thử lại khi có mạng.",
      );
    }
  };

  const handleDiscard = (item: PendingAttendance) => {
    // Already sent, only a warning to read: dismiss without asking
    if (item.sentNotice) {
      remove(item.key);
      return;
    }
    Alert.alert(
      "Bỏ điểm danh này?",
      `${item.className} · ${formatDay(item.date)}\nDữ liệu chưa gửi sẽ bị xoá khỏi điện thoại.`,
      [
        { text: "Giữ lại", style: "cancel" },
        {
          text: "Bỏ",
          style: "destructive",
          onPress: () => remove(item.key),
        },
      ],
    );
  };

  return (
    <View
      style={[
        styles.container,
        failed.length > 0 && styles.containerError,
        style,
      ]}
    >
      <TouchableOpacity
        style={styles.row}
        onPress={() => setExpanded((v) => !v)}
        activeOpacity={0.7}
      >
        <Ionicons
          name={
            failed.length > 0
              ? "alert-circle"
              : waiting.length > 0
                ? "cloud-offline-outline"
                : "information-circle-outline"
          }
          size={18}
          color={failed.length > 0 ? "#B91C1C" : "#B45309"}
        />
        <Text style={styles.title}>
          {[
            waiting.length > 0 && `${waiting.length} buổi điểm danh chưa đồng bộ`,
            failed.length > 0 && `${failed.length} buổi bị từ chối`,
            noticed.length > 0 && `${noticed.length} buổi có lưu ý`,
          ]
            .filter(Boolean)
            .join(" · ")}
        </Text>
        {waiting.length > 0 && (
          <TouchableOpacity
            style={styles.retryBtn}
            onPress={handleRetry}
            disabled={isSyncing}
          >
            {isSyncing ? (
              <ActivityIndicator size="small" color="#FFFFFF" />
            ) : (
              <Text style={styles.retryText}>Gửi lại</Text>
            )}
          </TouchableOpacity>
        )}
        <Ionicons
          name={expanded ? "chevron-up" : "chevron-down"}
          size={16}
          color="#6B7280"
        />
      </TouchableOpacity>

      {expanded &&
        items.map((item) => (
          <View key={item.key} style={styles.item}>
            <View style={{ flex: 1 }}>
              {/* Never cut: a long class name would hide the day and time, a long refusal its reason */}
              <Text style={styles.itemTitle}>
                {item.className} · {formatDay(item.date)}
                {item.startTime ? ` · ${item.startTime}` : ""}
              </Text>
              <Text style={[styles.itemSub, item.failedMessage && styles.itemError]}>
                {item.failedMessage
                  ? `Bị từ chối: ${item.failedMessage}`
                  : item.sentNotice
                    ? item.sentNotice
                    : `${item.records.length} học sinh · chờ gửi`}
              </Text>
            </View>
            <TouchableOpacity
              onPress={() => handleDiscard(item)}
              hitSlop={8}
              accessibilityRole="button"
              accessibilityLabel={item.sentNotice ? "Đã xem" : "Xóa"}
            >
              <Ionicons
                name={item.sentNotice ? "checkmark" : "trash-outline"}
                size={18}
                color="#9CA3AF"
              />
            </TouchableOpacity>
          </View>
        ))}
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    marginHorizontal: 16,
    marginTop: 8,
    marginBottom: 4,
    paddingHorizontal: 12,
    paddingVertical: 10,
    borderRadius: 12,
    backgroundColor: "#FFFBEB",
    borderWidth: 1,
    borderColor: "#FDE68A",
  },
  containerError: {
    backgroundColor: "#FEF2F2",
    borderColor: "#FECACA",
  },
  row: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
  },
  title: {
    flex: 1,
    fontSize: 13,
    fontWeight: "600",
    color: "#374151",
  },
  retryBtn: {
    backgroundColor: "#D97706",
    borderRadius: 8,
    paddingHorizontal: 10,
    paddingVertical: 5,
    minWidth: 64,
    alignItems: "center",
  },
  retryText: {
    color: "#FFFFFF",
    fontSize: 12,
    fontWeight: "600",
  },
  item: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    marginTop: 10,
    paddingTop: 10,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: "#E5E7EB",
  },
  itemTitle: {
    fontSize: 13,
    fontWeight: "600",
    color: "#111827",
  },
  itemSub: {
    fontSize: 12,
    color: "#6B7280",
    marginTop: 2,
  },
  itemError: {
    color: "#B91C1C",
  },
});
