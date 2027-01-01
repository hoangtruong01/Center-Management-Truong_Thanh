import { AdminBoard } from "./AdminBoard";
import { OwnBoard } from "./OwnBoard";

/** Leaderboard of every role; the admin one can change branch. Same data: lib/leaderboard. */
export function Leaderboard({ view }: { view: "own" | "admin" }) {
  return view === "admin" ? <AdminBoard /> : <OwnBoard />;
}
