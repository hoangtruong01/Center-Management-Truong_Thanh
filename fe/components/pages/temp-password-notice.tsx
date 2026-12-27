"use client";
import { useRef, useState } from "react";
import { Button } from "@/components/ui/button";

/** SEC-03 (3.1): BE sinh mật khẩu tạm và chỉ trả đúng 1 lần. */
export const TEMP_PASSWORD_WARNING =
  "Mật khẩu chỉ hiện một lần. Hãy giao cho người dùng; họ sẽ phải đổi ở lần đăng nhập đầu.";

/** Cảnh báo cạnh nút tải file kết quả import (file có cột mật khẩu tạm). */
export const IMPORT_FILE_PASSWORD_WARNING =
  "File có mật khẩu tạm, xoá sau khi đã giao cho người dùng.";

interface TempPasswordNoticeProps {
  /** Mặc định "Đã tạo tài khoản"; đặt lại mật khẩu dùng tiêu đề riêng. */
  title?: string;
  name?: string;
  email?: string;
  password: string;
  onDone: () => void;
}

/** Mật khẩu tạm và nút Sao chép. */
export function TempPasswordField({ password }: { password: string }) {
  const [copied, setCopied] = useState(false);
  const codeRef = useRef<HTMLElement>(null);

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(password);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      // Trình duyệt chặn clipboard (http, quyền): bôi đen để admin tự sao chép.
      const el = codeRef.current;
      if (el) {
        const range = document.createRange();
        range.selectNodeContents(el);
        const sel = window.getSelection();
        sel?.removeAllRanges();
        sel?.addRange(range);
      }
    }
  };

  return (
    <div className="flex items-center gap-2">
      <code
        ref={codeRef}
        className="min-w-0 flex-1 break-all rounded-lg border border-gray-200 bg-gray-50 px-3 py-2 font-mono text-lg tracking-wider text-gray-900 select-all"
      >
        {password}
      </code>
      <Button type="button" variant="outline" onClick={handleCopy}>
        {copied ? "Đã sao chép" : "Sao chép"}
      </Button>
    </div>
  );
}

/**
 * Hiện mật khẩu tạm vừa tạo kèm nút Sao chép. Không lưu ở đâu: đóng là mất,
 * muốn cấp lại thì admin đặt lại mật khẩu.
 */
export default function TempPasswordNotice({
  title = "Đã tạo tài khoản",
  name,
  email,
  password,
  onDone,
}: TempPasswordNoticeProps) {
  return (
    <div className="space-y-4">
      <div>
        <h2 className="text-xl font-bold text-gray-900">{title}</h2>
        {(name || email) && (
          <p className="text-sm text-gray-600 mt-1">
            {name}
            {name && email ? " · " : ""}
            {email}
          </p>
        )}
      </div>

      <div className="space-y-2">
        <label className="text-sm font-medium text-gray-700">
          Mật khẩu tạm
        </label>
        <TempPasswordField password={password} />
      </div>

      <p className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm text-amber-800">
        {TEMP_PASSWORD_WARNING}
      </p>

      <Button
        type="button"
        className="w-full bg-blue-600 hover:bg-blue-700"
        onClick={onDone}
      >
        Đã giao, đóng
      </Button>
    </div>
  );
}
