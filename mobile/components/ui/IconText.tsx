import type { ReactNode } from "react";
import { StyleSheet, Text, View, type StyleProp, type TextStyle } from "react-native";
import { colors, type Tone } from "@/lib/theme/colors";
import { DuoIcon, IconTile, type DuoName } from "./icons";

interface IconTextProps {
  icon: DuoName;
  /** With a tone the icon sits in a coloured tile (titles); without, it is small and takes the text's colour. */
  tone?: Tone;
  color?: string;
  size?: number;
  /** Text style. Its margins go to the whole row. */
  style?: StyleProp<TextStyle>;
  numberOfLines?: number;
  children: ReactNode;
}

/** Words with an icon in front of them. */
export function IconText({ icon, tone, color, size = 16, style, numberOfLines, children }: IconTextProps) {
  const all = Object.entries(StyleSheet.flatten(style) ?? {});
  const isMargin = ([key]: [string, unknown]) => key.startsWith("margin");
  const margins = Object.fromEntries(all.filter(isMargin));
  const text: TextStyle = Object.fromEntries(all.filter((entry) => !isMargin(entry)));
  const tint = color ?? (typeof text.color === "string" ? text.color : colors.ink);
  return (
    <View style={[styles.row, tone && styles.titleRow, margins]}>
      {tone ? <IconTile name={icon} tone={tone} size={32} /> : <DuoIcon name={icon} color={tint} size={size} />}
      <Text style={[styles.text, text]} numberOfLines={numberOfLines}>
        {children}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: "row", alignItems: "center", gap: 6 },
  titleRow: { gap: 10 },
  text: { flexShrink: 1 },
});
