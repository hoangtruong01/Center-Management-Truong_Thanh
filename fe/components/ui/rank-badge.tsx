import { cn } from "@/lib/utils";

const TOP: Record<number, string> = {
  1: "bg-amber-100 text-amber-700 ring-2 ring-amber-400",
  2: "bg-gray-100 text-gray-700 ring-2 ring-gray-400",
  3: "bg-orange-100 text-orange-800 ring-2 ring-orange-400",
};

/** Số hạng trong vòng tròn; ba hạng đầu có viền vàng, bạc, đồng. */
export function RankBadge({ rank }: { rank: number }) {
  return (
    <span
      className={cn(
        "grid h-9 w-9 shrink-0 place-items-center rounded-full text-sm font-extrabold tabular-nums",
        TOP[rank] ?? "text-gray-700",
      )}
    >
      <span className="sr-only">Hạng </span>
      {rank}
    </span>
  );
}
