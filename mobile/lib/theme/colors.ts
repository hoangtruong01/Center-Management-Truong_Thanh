/**
 * Shared colours of the app, the same as the web (docs/backlog/08-giao-dien-2027.md).
 * New code takes its colours here; older screens move over one at a time.
 */
export const colors = {
  /** Main button, link, chosen item. One main button per screen. */
  brand: "#0061FF",
  brandDark: "#0052D9",
  brandSoft: "#E8F1FF",
  /** Orange of the logo. Not for small text: too light on white. */
  sun: "#FF9000",
  sunSoft: "#FFF1DE",
  /** Done, present, paid. */
  green: "#0B7A3B",
  greenSoft: "#E1F5E9",
  /** Due soon, late. */
  amber: "#7A5200",
  amberSoft: "#FFF1CF",
  /** Overdue, absent, error. */
  red: "#B4232A",
  redSoft: "#FDE9EA",
  violet: "#6D28D9",
  violetSoft: "#F0E9FF",
  gray: "#454E62",
  graySoft: "#E9EDF4",
  ink: "#232B3D",
  muted: "#5B6478",
  page: "#F4F6F9",
  /** Border and divider. */
  line: "#E3E8F0",
  white: "#FFFFFF",
} as const;

/** The same places when the phone or the user chose the dark look. */
export const dark = {
  page: "#0B1220",
  card: "#111827",
  text: "#E5E7EB",
  muted: "#9CA3AF",
} as const;

/** Top of the screen, by who is signed in. */
export const roleColors: Record<string, string> = {
  student: "#3B82F6",
  teacher: "#10B981",
  parent: "#F59E0B",
  admin: "#8B5CF6",
};

/** Colour of an icon and of the tile behind it. */
export const tones = {
  brand: { color: colors.brandDark, soft: colors.brandSoft },
  green: { color: colors.green, soft: colors.greenSoft },
  amber: { color: colors.amber, soft: colors.amberSoft },
  red: { color: colors.red, soft: colors.redSoft },
  violet: { color: colors.violet, soft: colors.violetSoft },
  sun: { color: colors.sun, soft: colors.sunSoft },
  gray: { color: colors.gray, soft: colors.graySoft },
} as const;

export type Tone = keyof typeof tones;
