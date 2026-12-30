import type { RequestItem } from "@/lib/approvals/requests";
import { focusOn, removeRow } from "@/lib/remove-row";
import { useRequestsStore } from "@/lib/stores/requests-store";

const rowOf = (id: string) => document.querySelector<HTMLElement>(`[data-request="${id}"]`);

/**
 * Xử lý xong một yêu cầu: dòng trượt ra khỏi hàng chờ rồi con trỏ sang dòng kế tiếp.
 * Danh sách đang ẩn (màn hẹp), đang xem cả yêu cầu đã đóng, hoặc `show` (có mật khẩu tạm
 * phải đọc) thì con trỏ vào câu kết quả ở phần chi tiết.
 */
export async function closeRequest(item: RequestItem, show = false) {
  const { filter, done } = useRequestsStore.getState();
  if (filter.status === "pending") {
    const row = rowOf(item._id);
    const list = row?.parentElement;
    await removeRow(row, () => done(item, show), { rest: () => list ?? null, focus: !show });
  } else {
    done(item, show);
  }
  // Chờ React vẽ xong phần chi tiết.
  requestAnimationFrame(() => {
    const active = document.activeElement;
    if (!active || active === document.body) {
      focusOn(document.querySelector<HTMLElement>("[data-request-result]"));
    }
  });
}
