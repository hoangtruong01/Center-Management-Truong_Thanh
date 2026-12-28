import { StyleSheet, Text, View } from "react-native";
import { counterText } from "@/lib/chat/send";
import { colors } from "@/lib/theme/colors";

/**
 * Line above the chat box: why the last message was not sent, and the
 * character count once the text is long (server limit 2000).
 */
export default function ComposerNote({ error, text }: { error: string | null; text: string }) {
  const counter = counterText(text);
  if (!error && !counter) return null;
  return (
    <View style={styles.row}>
      <Text style={styles.error} accessibilityLiveRegion="polite" numberOfLines={2}>
        {error || ""}
      </Text>
      {counter && <Text style={styles.counter}>{counter}</Text>}
    </View>
  );
}

const styles = StyleSheet.create({
  row: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    paddingHorizontal: 16,
    paddingTop: 6,
    backgroundColor: colors.white,
  },
  error: { flex: 1, fontSize: 13, color: colors.red },
  counter: { fontSize: 12, color: colors.muted, fontVariant: ["tabular-nums"] },
});
