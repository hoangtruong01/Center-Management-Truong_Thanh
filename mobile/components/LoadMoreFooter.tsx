import { ActivityIndicator, StyleSheet, Text, TouchableOpacity, View } from "react-native";

/** End of a list loaded page by page: loading, failed ("Thử lại"), or the end text. */
export default function LoadMoreFooter({
  loading,
  error,
  onRetry,
  endText,
}: {
  loading: boolean;
  error?: string | null;
  onRetry: () => void;
  /** Shown when everything is loaded. */
  endText?: string;
}) {
  if (loading) return <ActivityIndicator style={styles.box} color="#3B82F6" accessibilityLabel="Đang tải thêm" />;
  if (error)
    return (
      <TouchableOpacity style={styles.box} onPress={onRetry} accessibilityRole="button">
        <Text style={styles.error}>{error}</Text>
        <Text style={styles.retry}>Thử lại</Text>
      </TouchableOpacity>
    );
  return endText ? (
    <View style={styles.box}>
      <Text style={styles.end}>{endText}</Text>
    </View>
  ) : null;
}

const styles = StyleSheet.create({
  box: { minHeight: 48, paddingVertical: 12, alignItems: "center", justifyContent: "center", gap: 4 },
  error: { fontSize: 13, color: "#B91C1C", textAlign: "center" },
  retry: { fontSize: 14, fontWeight: "700", color: "#2563EB" },
  end: { fontSize: 13, color: "#6B7280" },
});
