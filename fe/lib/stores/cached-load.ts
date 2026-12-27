/**
 * Kho đệm cho danh sách tải trọn (tài khoản theo vai trò, lớp học) mà ô chọn và lịch cần:
 * trong 60 giây thì dùng lại, đang tải dở thì chờ chung một lần gọi.
 */
const MAX_AGE_MS = 60_000;

interface Slot {
  at: number;
  done: Promise<void>;
}

const slots = new Map<string, Slot>();

/** `apply` ghi kết quả vào store; trả lời của lần tải cũ không ghi đè lần mới hơn. */
export function cachedLoad<T>(
  key: string,
  load: () => Promise<T>,
  apply: (data: T) => void,
): Promise<void> {
  const recent = slots.get(key);
  if (recent && Date.now() - recent.at < MAX_AGE_MS) return recent.done;

  const isLatest = () => slots.get(key) === slot;
  const slot: Slot = {
    at: Date.now(),
    done: load().then(
      (data) => {
        if (isLatest()) apply(data);
      },
      (error) => {
        if (isLatest()) slots.delete(key);
        throw error;
      },
    ),
  };
  slots.set(key, slot);
  return slot.done;
}

/** Vừa thêm, sửa hoặc lưu trữ tài khoản hay lớp: lần cần tới sau sẽ tải lại. */
export function markListsStale() {
  for (const slot of slots.values()) slot.at = 0;
}

/** Đăng xuất: bỏ hết, kể cả trả lời đang trên đường về. */
export const clearListCache = () => slots.clear();
