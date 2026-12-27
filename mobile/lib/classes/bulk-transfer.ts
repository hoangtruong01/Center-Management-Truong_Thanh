/**
 * Result of approving / rejecting several class transfers at once. The server
 * answers 200 and puts the reason of each refusal in `failures[].error`
 * (class full, timetable clash, "vui lòng thử lại"…), so it has to be shown.
 */

export interface BulkResult {
  total: number;
  success: number;
  failed: number;
  failures?: { requestId: string; error?: string }[];
}

const MAX_LINES = 5;

/** What failed and why, one line per reason; null when everything went through. */
export function bulkFailureText(
  result: BulkResult,
  nameOf: (requestId: string) => string | undefined,
  verb: "duyệt" | "từ chối",
): string | null {
  if (!(result.failed > 0)) return null;
  const byReason = new Map<string, string[]>();
  for (const f of result.failures ?? []) {
    const reason = f.error?.trim() || `Chưa ${verb} được, vui lòng thử lại`;
    byReason.set(reason, [...(byReason.get(reason) ?? []), nameOf(f.requestId) || "Học sinh"]);
  }
  const lines = [...byReason].map(([reason, names]) => `• ${names.join(", ")}: ${reason}`);
  const more = lines.length - MAX_LINES;
  return [
    `Đã ${verb} ${result.success}/${result.total} yêu cầu.`,
    ...lines.slice(0, MAX_LINES),
    ...(more > 0 ? [`… và ${more} lý do khác`] : []),
  ].join("\n");
}

/** Failed requests stay selected, so the admin can try them again. */
export const failedIds = (result: BulkResult): string[] =>
  (result.failures ?? []).map((f) => f.requestId);
