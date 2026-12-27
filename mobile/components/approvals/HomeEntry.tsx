import { useCallback } from "react";
import { StyleSheet, Text, TouchableOpacity, View } from "react-native";
import { router, useFocusEffect } from "expo-router";
import { Ionicons } from "@expo/vector-icons";
import { useRequestsStore } from "@/lib/stores/requests-store";
import { countsText } from "@/lib/approvals/requests";

/** Card on top of the admin home, only while something is waiting. */
export function RequestsHomeCard() {
  const counts = useRequestsStore((s) => s.counts);
  const loadCounts = useRequestsStore((s) => s.loadCounts);

  useFocusEffect(
    useCallback(() => {
      void loadCounts();
    }, [loadCounts]),
  );

  if (!counts?.total) return null;
  return (
    <TouchableOpacity
      style={styles.card}
      onPress={() => router.push("/(tabs)/admin/requests" as any)}
      activeOpacity={0.7}
      accessibilityRole="button"
    >
      <View style={styles.icon}>
        <Ionicons name="file-tray-full-outline" size={24} color="#8A5300" />
      </View>
      <View style={styles.text}>
        <Text style={styles.title}>{counts.total} yêu cầu cần xử lý</Text>
        <Text style={styles.detail}>{countsText(counts)}</Text>
      </View>
      <Ionicons name="chevron-forward" size={22} color="#1F2937" />
    </TouchableOpacity>
  );
}

/** Number on the "Yêu cầu" tile. */
export function RequestsBadge() {
  const total = useRequestsStore((s) => s.counts?.total ?? 0);
  if (!total) return null;
  return (
    <View style={styles.badge} accessible accessibilityLabel={`${total} yêu cầu đang chờ`}>
      <Text style={styles.badgeText}>{total > 99 ? "99+" : total}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    marginHorizontal: 16,
    marginTop: 20,
    padding: 14,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: "#F0C36B",
    backgroundColor: "#FFFAF0",
  },
  icon: {
    width: 44,
    height: 44,
    borderRadius: 12,
    backgroundColor: "#FDEECB",
    alignItems: "center",
    justifyContent: "center",
  },
  text: { flex: 1 },
  title: { fontSize: 16, fontWeight: "700", color: "#111827" },
  detail: { fontSize: 13, color: "#5B6472", marginTop: 2 },
  badge: {
    position: "absolute",
    top: 8,
    right: 8,
    minWidth: 24,
    paddingHorizontal: 7,
    paddingVertical: 2,
    borderRadius: 12,
    backgroundColor: "#FDEECB",
    alignItems: "center",
  },
  badgeText: { fontSize: 12, fontWeight: "700", color: "#7A4700" },
});
