import { StyleSheet, Text, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { PressScale } from "@/components/ui/PressScale";
import { callPhone } from "@/lib/call-phone";
import { CENTER_LINES } from "@/lib/guide/center";
import { colors } from "@/lib/theme/colors";

/** Under the guides: the center's phone numbers, one button each. */
export function CallCenter() {
  if (!CENTER_LINES.length) return null;
  return (
    <View style={styles.box}>
      <Text style={styles.ask}>Chưa tìm thấy điều bạn cần? Gọi trung tâm trong giờ làm việc.</Text>
      <View style={styles.lines}>
        {CENTER_LINES.map(({ label }) => (
          <PressScale key={label} onPress={() => callPhone(label)} style={styles.line} accessibilityLabel={`Gọi ${label}`}>
            <Ionicons name="call-outline" size={18} color={colors.brandDark} />
            <Text style={styles.number}>{label}</Text>
          </PressScale>
        ))}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  box: { gap: 12, paddingHorizontal: 4, paddingTop: 4 },
  ask: { fontSize: 15, lineHeight: 22, color: colors.muted },
  lines: { flexDirection: "row", flexWrap: "wrap", gap: 10 },
  line: {
    flexGrow: 1,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
    minHeight: 48,
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: colors.line,
    backgroundColor: colors.white,
  },
  number: { flexShrink: 1, fontSize: 16, fontWeight: "700", color: colors.brandDark },
});
