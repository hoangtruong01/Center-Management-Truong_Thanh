import type { ReactNode } from "react";
import { StyleSheet, View } from "react-native";
import { Ionicons, MaterialCommunityIcons } from "@expo/vector-icons";
import { getSubjectStyle } from "@/lib/constants/subjects";
import { colors, tones, type Tone } from "@/lib/theme/colors";

type Glyph = keyof typeof Ionicons.glyphMap;
/** Ionicons drawn twice: solid ("home") and outline ("home-outline"). */
export type DuoName = {
  [K in Glyph]: `${K}-outline` extends Glyph ? K : never;
}[Glyph];

/** A pale solid drawing under the outline one. */
const Layers = ({ size, pale, line }: { size: number; pale?: ReactNode; line: ReactNode }) => (
  <View aria-hidden style={{ width: size, height: size }}>
    {pale ? <View style={[StyleSheet.absoluteFill, styles.pale]}>{pale}</View> : null}
    <View style={StyleSheet.absoluteFill}>{line}</View>
  </View>
);

interface DuoIconProps {
  name: DuoName;
  color: string;
  size?: number;
}

/** Outline icon with a pale fill of the same colour. Only a drawing: screen readers skip it. */
export const DuoIcon = ({ name, color, size = 22 }: DuoIconProps) => (
  <Layers
    size={size}
    pale={<Ionicons name={name} size={size} color={color} />}
    line={<Ionicons name={`${name}-outline` as Glyph} size={size} color={color} />}
  />
);

const Tile = ({ size, soft, children }: { size: number; soft: string; children: ReactNode }) => (
  <View
    style={[
      styles.tile,
      { width: size, height: size, borderRadius: size * 0.3, backgroundColor: soft },
    ]}
  >
    {children}
  </View>
);

/** Icon in its coloured tile. */
export const IconTile = ({ name, tone = "brand", size = 40 }: { name: DuoName; tone?: Tone; size?: number }) => (
  <Tile size={size} soft={tones[tone].soft}>
    <DuoIcon name={name} color={tones[tone].color} size={Math.round(size * 0.55)} />
  </Tile>
);

/** Icon of a subject, in the subject's own colour unless told otherwise. */
export function SubjectIcon({ subject, size = 22, color }: { subject: string; size?: number; color?: string }) {
  const style = getSubjectStyle(subject);
  const tint = color ?? style.color;
  const outline = `${style.icon}-outline` as typeof style.icon;
  const hasOutline = outline in MaterialCommunityIcons.glyphMap;
  const solid = <MaterialCommunityIcons name={style.icon} size={size} color={tint} />;
  return hasOutline ? (
    <Layers
      size={size}
      pale={solid}
      line={<MaterialCommunityIcons name={outline} size={size} color={tint} />}
    />
  ) : (
    <Layers size={size} line={solid} />
  );
}

/** Subject icon in its tile; `off` for a class that has ended. */
export const SubjectTile = ({ subject, size = 40, off = false }: { subject: string; size?: number; off?: boolean }) => (
  <Tile size={size} soft={off ? colors.graySoft : getSubjectStyle(subject).soft}>
    <SubjectIcon subject={subject} size={Math.round(size * 0.55)} color={off ? colors.muted : undefined} />
  </Tile>
);

const styles = StyleSheet.create({
  pale: { opacity: 0.22 },
  tile: { alignItems: "center", justifyContent: "center", flexShrink: 0 },
});
