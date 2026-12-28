import { API_BASE_URL } from "@/lib/api";
import { logWarn } from "@/lib/log";

/**
 * Báo server kết thúc phiên của máy này. Không chờ kết quả: mất mạng thì người dùng vẫn đăng
 * xuất được ở máy. Dùng fetch với keepalive, không qua `api`: trang chuyển đi ngay thì yêu cầu
 * vẫn được gửi, và lỗi 401 không kéo theo lượt làm mới token.
 */
export function endServerSession(refreshToken: string | null) {
  if (!refreshToken) return;
  fetch(`${API_BASE_URL}/auth/logout`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ refreshToken }),
    keepalive: true,
  }).catch((error: unknown) => logWarn("Chưa báo được server là đã đăng xuất:", error));
}
