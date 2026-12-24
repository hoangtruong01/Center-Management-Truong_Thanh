"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { useAuthStore } from "@/lib/stores/auth-store";
import { notify } from "@/lib/notify";
import {
  PASSWORD_MIN_LENGTH,
  validateChangePasswordForm,
} from "@/lib/auth/password-form";

const EMPTY_FORM = { currentPassword: "", newPassword: "", confirmPassword: "" };

type FieldKey = keyof typeof EMPTY_FORM;

const FIELDS: Array<{ key: FieldKey; label: string; autoComplete: string }> = [
  { key: "currentPassword", label: "Mật khẩu hiện tại", autoComplete: "current-password" },
  { key: "newPassword", label: "Mật khẩu mới", autoComplete: "new-password" },
  { key: "confirmPassword", label: "Nhập lại mật khẩu mới", autoComplete: "new-password" },
];

const errorText = (error: unknown, fallback: string) =>
  error instanceof Error && error.message ? error.message : fallback;

/**
 * Khối "Bảo mật" cuối hộp Hồ sơ (mọi vai trò): tự đổi mật khẩu và đăng xuất khỏi mọi thiết bị.
 */
export default function AccountSecuritySection() {
  const router = useRouter();
  const { changePassword, logoutAll, logout } = useAuthStore();

  const [showForm, setShowForm] = useState(false);
  const [form, setForm] = useState(EMPTY_FORM);
  const [visible, setVisible] = useState<Record<FieldKey, boolean>>({
    currentPassword: false,
    newPassword: false,
    confirmPassword: false,
  });
  const [formError, setFormError] = useState("");
  const [isSaving, setIsSaving] = useState(false);

  const [confirmLogoutAll, setConfirmLogoutAll] = useState(false);
  const [logoutAllError, setLogoutAllError] = useState("");
  const [isLoggingOutAll, setIsLoggingOutAll] = useState(false);

  const closeForm = () => {
    setShowForm(false);
    setForm(EMPTY_FORM);
    setFormError("");
  };

  const handleChangePassword = async (e: React.FormEvent) => {
    e.preventDefault();
    const invalid = validateChangePasswordForm(form);
    if (invalid) {
      setFormError(invalid);
      return;
    }
    setIsSaving(true);
    setFormError("");
    try {
      const { tokensRotated } = await changePassword(
        form.newPassword,
        form.currentPassword,
      );
      closeForm();
      if (tokensRotated) {
        notify.success("Đã đổi mật khẩu. Các thiết bị khác đã bị đăng xuất.");
      } else {
        // BE cũ: không trả token mới và không thu hồi phiên cũ → đăng nhập lại cho chắc.
        notify.success("Đã đổi mật khẩu. Vui lòng đăng nhập lại.");
        logout();
        router.push("/");
      }
    } catch (error: unknown) {
      setFormError(errorText(error, "Đổi mật khẩu thất bại"));
    } finally {
      setIsSaving(false);
    }
  };

  const handleLogoutAll = async () => {
    setIsLoggingOutAll(true);
    setLogoutAllError("");
    try {
      await logoutAll();
      setConfirmLogoutAll(false);
      router.push("/");
    } catch (error: unknown) {
      // API lỗi: ở lại, không đăng xuất máy này (các máy khác chưa bị thu hồi).
      setLogoutAllError(
        errorText(error, "Không đăng xuất được các thiết bị. Vui lòng thử lại."),
      );
    } finally {
      setIsLoggingOutAll(false);
    }
  };

  return (
    <div className="mt-6 border-t border-gray-100 pt-5">
      <h3 className="text-sm font-semibold text-gray-900 mb-3">🔒 Bảo mật</h3>

      {!showForm ? (
        <div className="flex flex-col gap-2">
          <Button
            type="button"
            variant="outline"
            className="w-full justify-start"
            onClick={() => setShowForm(true)}
          >
            Đổi mật khẩu
          </Button>
          <Button
            type="button"
            variant="outline"
            className="w-full justify-start border-red-200 text-red-600 hover:bg-red-50 hover:text-red-700"
            onClick={() => {
              setLogoutAllError("");
              setConfirmLogoutAll(true);
            }}
          >
            Đăng xuất khỏi mọi thiết bị
          </Button>
        </div>
      ) : (
        <form onSubmit={handleChangePassword} className="space-y-3" noValidate>
          <p className="text-sm font-medium text-gray-800">Đổi mật khẩu</p>
          {FIELDS.map(({ key, label, autoComplete }) => (
            <div key={key}>
              <label
                htmlFor={`account-${key}`}
                className="block text-xs font-medium text-gray-700 mb-1"
              >
                {label} <span className="text-red-500">*</span>
              </label>
              <div className="relative">
                <Input
                  id={`account-${key}`}
                  type={visible[key] ? "text" : "password"}
                  autoComplete={autoComplete}
                  value={form[key]}
                  onChange={(e) => setForm((f) => ({ ...f, [key]: e.target.value }))}
                  disabled={isSaving}
                  className="pr-16"
                />
                <button
                  type="button"
                  onClick={() => setVisible((v) => ({ ...v, [key]: !v[key] }))}
                  className="absolute right-2 top-1/2 -translate-y-1/2 text-xs text-gray-500 hover:text-gray-700 px-1"
                  aria-label={visible[key] ? `Ẩn ${label}` : `Hiện ${label}`}
                >
                  {visible[key] ? "Ẩn" : "Hiện"}
                </button>
              </div>
              {key === "newPassword" && (
                <p className="mt-1 text-xs text-gray-500">
                  Ít nhất {PASSWORD_MIN_LENGTH} ký tự, không dùng mật khẩu phổ biến hay
                  giống email / số điện thoại.
                </p>
              )}
            </div>
          ))}
          {formError && (
            <p role="alert" className="text-sm text-red-600">
              ⚠ {formError}
            </p>
          )}
          <div className="flex justify-end gap-2">
            <Button type="button" variant="outline" onClick={closeForm} disabled={isSaving}>
              Huỷ
            </Button>
            <Button
              type="submit"
              className="bg-blue-600 hover:bg-blue-700 text-white"
              disabled={isSaving}
            >
              {isSaving ? "Đang lưu..." : "Lưu mật khẩu"}
            </Button>
          </div>
        </form>
      )}

      <Dialog
        open={confirmLogoutAll}
        onOpenChange={(open) => {
          if (!isLoggingOutAll) setConfirmLogoutAll(open);
        }}
      >
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>Đăng xuất khỏi mọi thiết bị?</DialogTitle>
            <DialogDescription>
              Tài khoản sẽ bị đăng xuất trên tất cả điện thoại và máy tính, kể cả máy
              này. Bạn cần đăng nhập lại.
            </DialogDescription>
          </DialogHeader>
          {logoutAllError && (
            <p role="alert" className="mt-3 text-sm text-red-600">
              ⚠ {logoutAllError}
            </p>
          )}
          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              onClick={() => setConfirmLogoutAll(false)}
              disabled={isLoggingOutAll}
            >
              Huỷ
            </Button>
            <Button
              type="button"
              className="bg-red-600 hover:bg-red-700 text-white"
              onClick={handleLogoutAll}
              disabled={isLoggingOutAll}
            >
              {isLoggingOutAll ? "Đang đăng xuất..." : "Đăng xuất tất cả"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
