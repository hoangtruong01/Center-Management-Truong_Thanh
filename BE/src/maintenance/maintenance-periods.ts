/**
 * Các khoảng bảo trì mà máy chủ đang biết, MaintenanceService nạp vào. Để ở đây vì cách tính hạn tự
 * ghi vắng là hàm thuần, được gọi ở nhiều chỗ.
 */
export interface MaintenancePeriod {
  from: number;
  /** null: đang bảo trì. */
  to: number | null;
}

let periods: readonly MaintenancePeriod[] = [];

/** Xếp cũ trước, không chồng nhau. */
export function setMaintenancePeriods(next: MaintenancePeriod[]): void {
  periods = next;
}

/** Thời điểm đã qua `ms` kể từ `from`, không đếm lúc bảo trì. Đang bảo trì thì luôn ở sau hiện tại. */
export function addActiveTime(from: number, ms: number): number {
  let at = from;
  let left = ms;
  for (const p of periods) {
    const to = p.to ?? Math.max(Date.now(), p.from);
    if (to <= at) continue;
    if (p.from > at) {
      if (left <= p.from - at) break;
      left -= p.from - at;
    }
    at = to;
  }
  return at + left;
}

/** Ngược với addActiveTime: mốc muộn nhất mà tới `until` đã qua đủ `ms`, không đếm lúc bảo trì. */
export function subtractActiveTime(until: number, ms: number): number {
  let at = until;
  let left = ms;
  for (const p of [...periods].reverse()) {
    if (p.from >= at) continue;
    const to = p.to ?? Infinity;
    if (to < at) {
      if (left <= at - to) break;
      left -= at - to;
    }
    at = p.from;
  }
  return at - left;
}
