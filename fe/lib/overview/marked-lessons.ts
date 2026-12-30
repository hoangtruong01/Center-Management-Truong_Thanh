import api from "@/lib/api";

interface AttendanceRow {
  sessionId?: string | { _id: string };
  status?: string | null;
  source?: string | null;
  /** Vắng do server tạm tính, chưa có ai ghi. */
  virtual?: boolean;
}

/** Mã các buổi trong ngày ("2026-12-28") đã có người điểm danh. Dòng hệ thống tự ghi vắng không tính. */
export async function fetchMarkedSessions(
  classIds: readonly string[],
  day: string,
): Promise<ReadonlySet<string>> {
  const date = `${day}T12:00:00+07:00`;
  const answers = await Promise.all(
    [...new Set(classIds)].map((classId) =>
      api
        .get<AttendanceRow[]>("/attendance/by-class-date", { params: { classId, date } })
        .then(({ data }) => (Array.isArray(data) ? data : [])),
    ),
  );
  return new Set(
    answers
      .flat()
      .filter((row) => row.status && row.source !== "auto" && !row.virtual)
      .flatMap(({ sessionId }) =>
        sessionId ? [typeof sessionId === "string" ? sessionId : sessionId._id] : [],
      ),
  );
}
