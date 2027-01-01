import { StyleSheet, Text, View } from "react-native";
import { router } from "expo-router";
import { Ionicons } from "@expo/vector-icons";
import { PressScale } from "@/components/ui/PressScale";
import { ON_WEB } from "@/lib/guide";
import type { Guide } from "@/lib/guide/types";
import { colors } from "@/lib/theme/colors";

/** One guide in the list: its task, and where that is done. */
export function GuideRow({ guide, first }: { guide: Guide; first: boolean }) {
  return (
    <PressScale
      onPress={() => router.push({ pathname: "/guide/[id]", params: { id: guide.id } })}
      style={[styles.row, !first && styles.line]}
    >
      <View style={styles.words}>
        <Text style={styles.title}>{guide.title}</Text>
        <Text style={styles.where}>{guide.web ? ON_WEB : guide.where}</Text>
      </View>
      <Ionicons name="chevron-forward" size={18} color={colors.muted} />
    </PressScale>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: "row", alignItems: "center", gap: 12, minHeight: 56, paddingVertical: 10 },
  line: { borderTopWidth: 1, borderTopColor: colors.line },
  words: { flex: 1, gap: 2 },
  title: { fontSize: 15, lineHeight: 21, fontWeight: "600", color: colors.ink },
  where: { fontSize: 13, lineHeight: 18, color: colors.muted },
});
