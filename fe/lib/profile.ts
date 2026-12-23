import api from "@/lib/api";
import { useAuthStore } from "@/lib/stores/auth-store";

/**
 * Người dùng tự sửa hồ sơ: BE chỉ nhận đúng 3 trường name, phone, avatarUrl
 * (PATCH /users/me/profile; trường khác => 400). phone "" = xoá số điện thoại.
 * Thông tin do trung tâm quản lý (ngày sinh, giới tính, mã số...) chỉ admin sửa.
 */
export interface MyProfileInput {
  name: string;
  phone: string;
  avatarUrl?: string;
}

export interface MyProfileResult {
  name: string;
  phone?: string;
  avatarUrl?: string;
}

export async function saveMyProfile(
  input: MyProfileInput,
): Promise<MyProfileResult> {
  const payload: MyProfileInput = {
    name: input.name.trim(),
    phone: input.phone.trim(),
  };
  if (input.avatarUrl) payload.avatarUrl = input.avatarUrl;

  const res = await api.patch<MyProfileResult>("/users/me/profile", payload);
  const saved = res.data;

  // Màn hình đọc user từ auth-store: cập nhật để tên/ảnh/SĐT mới hiện ngay.
  const { user, setUser } = useAuthStore.getState();
  if (user) {
    setUser({
      ...user,
      name: saved.name,
      phone: saved.phone,
      avatarUrl: saved.avatarUrl,
    });
  }
  return saved;
}

/** Câu lỗi của BE (400 kiểm dữ liệu là mảng => nối lại), không có thì dùng câu mặc định. */
export function profileErrorMessage(error: unknown, fallback: string): string {
  const message = (error as { response?: { data?: { message?: unknown } } })
    ?.response?.data?.message;
  if (Array.isArray(message)) return message.join(", ");
  if (typeof message === "string" && message) return message;
  return fallback;
}
