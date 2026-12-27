import { StyleSheet, Text, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import type { CopyKind } from "@/lib/offline/saved-copies";
import { useSavedCopyStatus } from "@/lib/offline/saved-copy-status";
import { savedCopyText } from "@/lib/offline/saved-copy-text";
import { colors } from "@/lib/theme/colors";

/** One line above the data while it comes from the phone, not from the server. */
export default function SavedCopyNote({ kind }: { kind: CopyKind }) {
  const state = useSavedCopyStatus((s) => s[kind]);
  const text = savedCopyText(kind, state);
  if (!text) return null;
  return (
    <View style={styles.row} accessibilityRole="alert">
      <Ionicons name="cloud-offline-outline" size={16} color={colors.amber} />
      <Text style={styles.text}>{text}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  row: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    backgroundColor: colors.amberSoft,
    paddingHorizontal: 16,
    paddingVertical: 8,
  },
  text: { flex: 1, fontSize: 13, color: colors.amber },
});
