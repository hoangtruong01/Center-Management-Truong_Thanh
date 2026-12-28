import type { ReactNode } from "react";
import { StyleSheet, Text, View } from "react-native";
import { PressScale } from "@/components/ui/PressScale";
import { colors, tones, type Tone } from "@/lib/theme/colors";

interface HomeCardProps {
  title: string;
  action?: { label: string; onPress: () => void };
  /** Nothing to show yet. */
  loading?: boolean;
  /** Rows drawn while loading, so the page does not jump. */
  rows?: number;
  failed?: boolean;
  onRetry?: () => void;
  /** One sentence instead of the rows. */
  empty?: string | false;
  children?: ReactNode;
}

/** White card with its own waiting, error and empty states. */
export function HomeCard({ title, action, loading, rows = 3, failed, onRetry, empty, children }: HomeCardProps) {
  return (
    <View style={styles.card}>
      <View style={styles.head}>
        <Text style={styles.title} accessibilityRole="header">
          {title}
        </Text>
        {action && (
          <PressScale onPress={action.onPress} style={styles.action} accessibilityLabel={`${action.label}: ${title}`}>
            <Text style={styles.actionText}>{action.label}</Text>
          </PressScale>
        )}
      </View>
      <View style={styles.body}>
        {loading ? (
          <View accessibilityLabel="Đang tải" accessible style={styles.rows}>
            {Array.from({ length: rows }, (_, i) => (
              <View key={i} style={styles.row}>
                <View style={styles.boneTile} />
                <View style={styles.words}>
                  <View style={styles.bone} />
                  <View style={[styles.bone, styles.boneShort]} />
                </View>
              </View>
            ))}
          </View>
        ) : failed ? (
          <Failed onRetry={onRetry} />
        ) : empty ? (
          <Text style={styles.empty}>{empty}</Text>
        ) : (
          children
        )}
      </View>
    </View>
  );
}

export const Failed = ({ onRetry }: { onRetry?: () => void }) => (
  <View style={styles.failed} accessibilityRole="alert">
    <Text style={styles.failedText}>Chưa tải được mục này.</Text>
    {onRetry && (
      <PressScale onPress={onRetry} style={styles.retry}>
        <Text style={styles.actionText}>Thử lại</Text>
      </PressScale>
    )}
  </View>
);

interface HomeRowProps {
  lead?: ReactNode;
  title: string;
  detail?: string;
  /** Under the words, e.g. a bar. */
  below?: ReactNode;
  end?: ReactNode;
  onPress?: () => void;
}

export function HomeRow({ lead, title, detail, below, end, onPress }: HomeRowProps) {
  const words = (
    <>
      {lead}
      <View style={styles.words}>
        <Text style={styles.rowTitle} numberOfLines={3}>
          {title}
        </Text>
        {!!detail && <Text style={styles.detail}>{detail}</Text>}
        {below}
      </View>
    </>
  );
  return (
    <View style={styles.row}>
      {onPress ? (
        <PressScale onPress={onPress} style={styles.press}>
          {words}
        </PressScale>
      ) : (
        <View style={styles.press}>{words}</View>
      )}
      {end}
    </View>
  );
}

export const Chip = ({ text, tone = "gray" }: { text: string; tone?: Tone }) => (
  <View style={[styles.chip, { backgroundColor: tones[tone].soft }]}>
    <Text style={[styles.chipText, { color: tones[tone].color }]}>{text}</Text>
  </View>
);

/** Small button at the end of a row; one per card is the main one. */
export const RowButton = ({ text, label, main = true, onPress }: { text: string; label: string; main?: boolean; onPress: () => void }) => (
  <PressScale onPress={onPress} accessibilityLabel={label} style={[styles.button, !main && styles.buttonSoft]}>
    <Text style={[styles.buttonText, !main && styles.buttonTextSoft]}>{text}</Text>
  </PressScale>
);

/** How much is done, 0 to 1. */
export const Bar = ({ part, color = colors.brand }: { part: number; color?: string }) => (
  <View style={styles.bar} aria-hidden>
    <View style={[styles.fill, { width: `${Math.round(Math.min(1, Math.max(0, part)) * 100)}%`, backgroundColor: color }]} />
  </View>
);

const styles = StyleSheet.create({
  card: {
    backgroundColor: colors.white,
    borderRadius: 20,
    paddingHorizontal: 16,
    paddingVertical: 14,
    shadowColor: "#000",
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.05,
    shadowRadius: 10,
    elevation: 2,
  },
  head: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 12, minHeight: 28 },
  title: { flexShrink: 1, fontSize: 17, fontWeight: "800", color: colors.ink },
  action: { minHeight: 44, minWidth: 44, justifyContent: "center", alignItems: "flex-end", marginVertical: -8 },
  actionText: { fontSize: 14, fontWeight: "700", color: colors.brandDark },
  body: { marginTop: 10, gap: 14 },
  rows: { gap: 14 },
  row: { flexDirection: "row", alignItems: "center", gap: 10 },
  press: { flex: 1, flexDirection: "row", alignItems: "center", gap: 12, minHeight: 44 },
  words: { flex: 1, gap: 2 },
  rowTitle: { fontSize: 15, fontWeight: "700", color: colors.ink },
  detail: { fontSize: 13, lineHeight: 18, color: colors.muted },
  boneTile: { width: 40, height: 40, borderRadius: 12, backgroundColor: colors.graySoft },
  bone: { height: 14, marginVertical: 3, borderRadius: 7, backgroundColor: colors.graySoft },
  boneShort: { width: "55%" },
  empty: { fontSize: 14, lineHeight: 20, color: colors.muted },
  failed: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 12, minHeight: 52 },
  failedText: { flex: 1, fontSize: 14, color: colors.red },
  retry: { minHeight: 44, minWidth: 44, justifyContent: "center", paddingHorizontal: 8 },
  chip: { borderRadius: 10, paddingHorizontal: 10, paddingVertical: 5, flexShrink: 0 },
  chipText: { fontSize: 12, fontWeight: "700" },
  button: {
    minHeight: 44,
    borderRadius: 14,
    paddingHorizontal: 14,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: colors.brand,
  },
  buttonSoft: { backgroundColor: colors.brandSoft },
  buttonText: { fontSize: 14, fontWeight: "700", color: colors.white },
  buttonTextSoft: { color: colors.brandDark },
  bar: { height: 6, borderRadius: 3, backgroundColor: colors.graySoft, overflow: "hidden", marginTop: 6 },
  fill: { height: 6, borderRadius: 3 },
});
