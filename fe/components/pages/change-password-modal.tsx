"use client";
import { useState } from "react";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useAuthStore } from "@/lib/stores/auth-store";

interface ChangePasswordModalProps {
  isOpen: boolean;
  onSuccess: () => void;
  /** Cho phép thoát ra nếu chưa muốn đổi mật khẩu lúc này. */
  onLogout?: () => void;
}

export default function ChangePasswordModal({
  isOpen,
  onSuccess,
  onLogout,
}: ChangePasswordModalProps) {
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [error, setError] = useState("");
  const [isSubmitting, setIsSubmitting] = useState(false);

  const { changePassword } = useAuthStore();

  if (!isOpen) return null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError("");

    // Validation
    // SEC-03 (3.5): giống BE (ít nhất 8 ký tự; mật khẩu phổ biến do BE chặn và báo).
    if (newPassword.length < 8) {
      setError("Mật khẩu mới phải có ít nhất 8 ký tự");
      return;
    }

    if (newPassword !== confirmPassword) {
      setError("Mật khẩu xác nhận không khớp");
      return;
    }

    if (newPassword === "123456789") {
      setError("Vui lòng chọn mật khẩu khác mật khẩu mặc định");
      return;
    }

    setIsSubmitting(true);
    try {
      await changePassword(newPassword);
      onSuccess();
    } catch (err: unknown) {
      setError(
        err instanceof Error && err.message
          ? err.message
          : "Đổi mật khẩu thất bại",
      );
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div className="fixed inset-0 bg-black/60 backdrop-blur-sm z-[100] flex items-center justify-center px-4">
      <Card className="w-full max-w-md p-6 bg-white shadow-2xl border-0 rounded-2xl">
        <div className="text-center mb-6">
          <div className="w-16 h-16 mx-auto mb-4 rounded-full bg-linear-to-br from-amber-400 to-orange-500 flex items-center justify-center text-3xl shadow-lg">
            🔐
          </div>
          <h2 className="text-xl font-bold text-gray-900">
            Đổi mật khẩu để tiếp tục
          </h2>
          <p className="text-sm text-gray-500 mt-2">
            Tài khoản đang dùng mật khẩu được cấp. Vui lòng đặt mật khẩu mới
            trước khi tiếp tục sử dụng.
          </p>
        </div>

        <form onSubmit={handleSubmit} className="space-y-4">
          <div className="space-y-2">
            <label className="text-sm font-medium text-gray-700">
              Mật khẩu mới <span className="text-red-500">*</span>
            </label>
            <Input
              type="password"
              value={newPassword}
              onChange={(e) => setNewPassword(e.target.value)}
              placeholder="Nhập mật khẩu mới (ít nhất 8 ký tự)"
              className="rounded-xl border-gray-200"
              required
              minLength={8}
            />
          </div>

          <div className="space-y-2">
            <label className="text-sm font-medium text-gray-700">
              Xác nhận mật khẩu <span className="text-red-500">*</span>
            </label>
            <Input
              type="password"
              value={confirmPassword}
              onChange={(e) => setConfirmPassword(e.target.value)}
              placeholder="Nhập lại mật khẩu mới"
              className="rounded-xl border-gray-200"
              required
            />
          </div>

          {error && (
            <div className="p-3 rounded-xl bg-red-50 border border-red-200 text-red-600 text-sm">
              ⚠️ {error}
            </div>
          )}

          <div className="bg-amber-50 border border-amber-200 rounded-xl p-3 text-sm text-amber-700">
            <p className="font-semibold mb-1">💡 Lưu ý:</p>
            <ul className="list-disc list-inside space-y-0.5 text-xs">
              <li>Mật khẩu phải có ít nhất 8 ký tự</li>
              <li>Không dùng lại mật khẩu được cấp</li>
              <li>Không dùng mật khẩu quá phổ biến (vd. 12345678, matkhau123)</li>
              <li>Không dùng email hoặc số điện thoại làm mật khẩu</li>
            </ul>
          </div>

          <Button
            type="submit"
            disabled={isSubmitting}
            className="w-full bg-linear-to-r from-blue-600 to-indigo-600 hover:from-blue-700 hover:to-indigo-700 rounded-xl shadow-lg shadow-blue-200 py-3"
          >
            {isSubmitting ? (
              <>
                <span className="animate-spin mr-2">⏳</span>
                Đang xử lý...
              </>
            ) : (
              <>🔑 Đổi mật khẩu</>
            )}
          </Button>

          {onLogout && (
            <button
              type="button"
              onClick={onLogout}
              className="w-full text-sm text-gray-500 hover:text-gray-700 underline-offset-2 hover:underline"
            >
              Đăng xuất
            </button>
          )}
        </form>
      </Card>
    </div>
  );
}
