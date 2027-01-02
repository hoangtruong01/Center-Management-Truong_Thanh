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
import { clockText } from "@/lib/attendance/marking-time";
import { DASH, toDate } from "@/lib/format/date";
import {
  isWaiting,
  opensLater,
  useOfflineAttendanceStore,
  PendingAttendance,
} from "@/lib/offline/attendance-queue";
import { colors } from "@/lib/theme/colors";

/** "19:45" when the lesson is closed for now, else null. */
const reopens = (item: PendingAttendance) =>
  item.opensAt && opensLater(item) ? clockText(new Date(item.opensAt), new Date()) : null;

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
    } else if (remaining === 0) {
      // Refused, not a matter of network: show the reason at once
      setExpanded(true);
    } else if (sent === 0) {
      const closed = useOfflineAttendanceStore.getState().items.filter(isWaiting);
      const time = closed.every((i) => opensLater(i)) && reopens(closed[0]);
      if (time) {
        Alert.alert("Chưa đến giờ mở lại", `Điểm danh mở lại lúc ${time}. Ứng dụng sẽ tự gửi, bạn nhớ mở app lúc đó.`);
        return;
      }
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
          color={failed.length > 0 ? colors.red : colors.amber}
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
              <ActivityIndicator size="small" color={colors.white} />
            ) : (
              <Text style={styles.retryText}>Gửi lại</Text>
            )}
          </TouchableOpacity>
        )}
        <Ionicons
          name={expanded ? "chevron-up" : "chevron-down"}
          size={16}
          color={colors.muted}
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
                    : `${item.records.length} học sinh · ${reopens(item) ? `tự gửi lúc ${reopens(item)}, nhớ mở app` : "chờ gửi"}`}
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
                color={colors.muted}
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
    backgroundColor: colors.amberSoft,
    borderWidth: 1,
    borderColor: colors.amberSoft,
  },
  containerError: {
    backgroundColor: colors.redSoft,
    borderColor: colors.redSoft,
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
    color: colors.ink,
  },
  retryBtn: {
    backgroundColor: colors.amber,
    borderRadius: 8,
    paddingHorizontal: 10,
    paddingVertical: 5,
    minWidth: 64,
    alignItems: "center",
  },
  retryText: {
    color: colors.white,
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
    borderTopColor: colors.line,
  },
  itemTitle: {
    fontSize: 13,
    fontWeight: "600",
    color: colors.ink,
  },
  itemSub: {
    fontSize: 12,
    color: colors.muted,
    marginTop: 2,
  },
  itemError: {
    color: colors.red,
  },
});
