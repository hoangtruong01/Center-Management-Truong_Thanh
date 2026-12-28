import { StyleSheet, Text, View } from "react-native";
import { IconTile, type DuoName } from "@/components/ui/icons";
import { PressScale } from "@/components/ui/PressScale";
import { colors, type Tone } from "@/lib/theme/colors";

export interface Shortcut {
  icon: DuoName;
  tone: Tone;
  label: string;
  onPress: () => void;
  /** Things waiting. */
  badge?: number;
}

/** Four a row: icon with a word under it. */
export const Shortcuts = ({ items }: { items: Shortcut[] }) => (
  <View style={styles.shortcuts}>
    {items.map(({ icon, tone, label, badge, onPress }) => (
      <View key={label} style={styles.shortcut}>
        <PressScale
          onPress={onPress}
          style={styles.shortcutPress}
          accessibilityLabel={badge ? `${label}, ${badge} việc đang chờ` : label}
        >
          <View>
            <IconTile name={icon} tone={tone} size={54} />
            {!!badge && (
              <View style={styles.badge}>
                <Text style={styles.badgeText} allowFontScaling={false}>
                  {badge > 99 ? "99+" : badge}
                </Text>
              </View>
            )}
          </View>
          <Text style={styles.shortcutLabel}>{label}</Text>
        </PressScale>
      </View>
    ))}
  </View>
);

export interface Stat {
  icon: DuoName;
  tone: Tone;
  value: string;
  label: string;
  onPress: () => void;
}

/** Two number boxes a row; the last of three takes the whole row. */
export const StatBoxes = ({ items }: { items: Stat[] }) => (
  <View style={styles.stats}>
    {items.map(({ icon, tone, value, label, onPress }) => (
      <View key={label} style={styles.stat}>
        <PressScale onPress={onPress} style={styles.statPress} accessibilityLabel={`${label}: ${value === "—" ? "chưa có" : value}`}>
          <IconTile name={icon} tone={tone} size={36} />
          <View style={styles.statWords}>
            <Text style={styles.value} numberOfLines={1} adjustsFontSizeToFit>
              {value}
            </Text>
            <Text style={styles.statLabel}>{label}</Text>
          </View>
        </PressScale>
      </View>
    ))}
  </View>
);

const styles = StyleSheet.create({
  shortcuts: { flexDirection: "row", flexWrap: "wrap", rowGap: 14 },
  shortcut: { width: "25%" },
  shortcutPress: { alignItems: "center", gap: 6, paddingHorizontal: 2 },
  shortcutLabel: { fontSize: 12, lineHeight: 16, fontWeight: "700", color: colors.ink, textAlign: "center" },
  badge: {
    position: "absolute",
    top: -5,
    right: -7,
    minWidth: 21,
    height: 21,
    borderRadius: 11,
    borderWidth: 2,
    borderColor: colors.white,
    paddingHorizontal: 4,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: colors.red,
  },
  badgeText: { fontSize: 11, lineHeight: 14, fontWeight: "700", color: colors.white },
  stats: { flexDirection: "row", flexWrap: "wrap", gap: 12 },
  stat: {
    flexGrow: 1,
    flexBasis: "45%",
    backgroundColor: colors.white,
    borderRadius: 18,
    shadowColor: "#000",
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.05,
    shadowRadius: 10,
    elevation: 2,
  },
  statPress: { flexDirection: "row", alignItems: "center", gap: 10, padding: 12, minHeight: 64 },
  statWords: { flex: 1 },
  value: { fontSize: 20, lineHeight: 26, fontWeight: "800", color: colors.ink },
  statLabel: { fontSize: 12, lineHeight: 16, color: colors.muted },
});
