// A branch has two flags on the server (branch.schema.ts): status
// ("active" | "inactive", what the web admin shows) and isActive (boolean,
// what the app used to show). The server filters on neither; they only drift
// apart when one client writes one flag. The app now reads both and writes both.

export interface BranchFlags {
  status?: string | null;
  isActive?: boolean | null;
}

/** Open unless either flag says closed (old data may have only one set). */
export const isBranchOpen = (b: BranchFlags | null | undefined) =>
  !!b && b.status !== "inactive" && b.isActive !== false;

/** Body for PATCH /branches/:id that opens or closes a branch: both flags together. */
export function branchStatusBody(open: boolean): { status: "active" | "inactive"; isActive: boolean } {
  return { status: open ? "active" : "inactive", isActive: open };
}

/** Body that flips the branch's current state. */
export const toggleBranchBody = (b: BranchFlags) => branchStatusBody(!isBranchOpen(b));
