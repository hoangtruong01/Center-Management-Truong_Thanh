export type RiskLevel = "green" | "yellow" | "red";

const LEVEL: Record<RiskLevel, { label: string; look: string }> = {
  red: { label: "Nguy cơ cao", look: "bg-red-100 text-red-700" },
  yellow: { label: "Cần theo dõi", look: "bg-amber-100 text-amber-800" },
  green: { label: "Ổn định", look: "bg-green-100 text-green-800" },
};

export function RiskBadge({ level }: { level: RiskLevel }) {
  const { label, look } = LEVEL[level];
  return <span className={`rounded-full px-2 py-0.5 text-xs font-semibold ${look}`}>{label}</span>;
}
