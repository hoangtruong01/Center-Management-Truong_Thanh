/**
 * Absences the server filled in by itself (BE 829e3f7): a stored record with
 * source "auto" (written by the cron after the session ended), or a temporary
 * one returned by GET with virtual: true and _id "auto-<sessionId>-<studentId>".
 * The teacher never marked these students: show "Tự động ghi vắng" so they
 * can check them. Never PATCH such a record by _id: attendance is always
 * saved by session/class + student.
 */
export const AUTO_ABSENT_LABEL = "Tự động ghi vắng";

export const isAutoRecord = (record: any): boolean =>
  !!record && (record.virtual === true || record.source === "auto");

/** Label shown next to "Vắng": only while the row is still the server's automatic absence. */
export const autoAbsentLabel = (row: { auto?: boolean; status?: string | null }): string | null =>
  row?.auto && row.status === "absent" ? AUTO_ABSENT_LABEL : null;
