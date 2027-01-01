import { StyleSheet, Text, View } from "react-native";
import { PressScale } from "@/components/ui/PressScale";
import { colors } from "@/lib/theme/colors";

interface Props<T extends string> {
  options: { value: T; text: string; hint?: string }[];
  value: T | null;
  onChange: (value: T) => void;
  /** What is chosen, for a screen reader. */
  label: string;
  disabled?: boolean;
}

/** One of a few, each with a line of explanation. */
export function RadioList<T extends string>({ options, value, onChange, label, disabled }: Props<T>) {
  return (
    <View style={styles.list} accessibilityRole="radiogroup" accessibilityLabel={label}>
      {options.map((o) => {
        const on = o.value === value;
        return (
          <PressScale
            key={o.value}
            onPress={() => onChange(o.value)}
            disabled={disabled}
            style={[styles.radio, on && styles.on]}
            accessibilityRole="radio"
            accessibilityState={{ checked: on }}
          >
            <View style={[styles.ring, on && styles.ringOn]}>{on && <View style={styles.dot} />}</View>
            <View style={styles.words}>
              <Text style={styles.text}>{o.text}</Text>
              {!!o.hint && <Text style={styles.hint}>{o.hint}</Text>}
            </View>
          </PressScale>
        );
      })}
    </View>
  );
}

/** One of a few short words, side by side. */
export function Segments<T extends string>({ options, value, onChange, label, disabled }: Props<T>) {
  return (
    <View style={styles.row} accessibilityRole="radiogroup" accessibilityLabel={label}>
      {options.map((o) => {
        const on = o.value === value;
        return (
          <PressScale
            key={o.value}
            onPress={() => onChange(o.value)}
            disabled={disabled}
            style={[styles.segment, on && styles.on]}
            accessibilityRole="radio"
            accessibilityState={{ checked: on }}
          >
            <Text style={[styles.segmentText, on && styles.segmentOn]}>{o.text}</Text>
          </PressScale>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  list: { gap: 8 },
  radio: {
    flexDirection: "row",
    gap: 12,
    minHeight: 48,
    paddingHorizontal: 14,
    paddingVertical: 12,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: colors.line,
    backgroundColor: colors.white,
  },
  on: { borderColor: colors.brand, backgroundColor: colors.brandSoft },
  ring: { width: 22, height: 22, borderRadius: 11, borderWidth: 2, borderColor: colors.muted, alignItems: "center", justifyContent: "center" },
  ringOn: { borderColor: colors.brand },
  dot: { width: 10, height: 10, borderRadius: 5, backgroundColor: colors.brand },
  words: { flex: 1, gap: 2 },
  text: { fontSize: 15, lineHeight: 22, fontWeight: "700", color: colors.ink },
  hint: { fontSize: 13, lineHeight: 18, color: colors.muted },
  row: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
  segment: {
    minHeight: 44,
    justifyContent: "center",
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: colors.line,
    backgroundColor: colors.white,
  },
  segmentText: { fontSize: 14, fontWeight: "600", color: colors.ink },
  segmentOn: { color: colors.brandDark },
});
