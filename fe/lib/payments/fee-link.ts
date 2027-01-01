/** Màn Học phí của app; thông báo học phí ghi "/(tabs)/payments?child=<học sinh>&request=<khoản>". */
const APP_SCREEN = "/(tabs)/payments";

/** Trang thanh toán trên web cho thông báo học phí; null khi thông báo không nói về học phí. */
export function feeHref(link: string | undefined, role: string): string | null {
  if (role !== "student" && role !== "parent") return null;
  const [screen, query] = (link ?? "").split("?");
  if (screen !== APP_SCREEN) return null;
  return query ? `/payment?${query}` : "/payment";
}
