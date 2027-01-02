"use client";

import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";
import axios from "axios";
import { ArrowLeft, Phone, RefreshCw } from "lucide-react";
import LoginPage from "@/components/pages/login-page";
import { Button } from "@/components/ui/button";
import { Icon } from "@/components/ui/icon";
import Toaster from "@/components/ui/toaster";
import { API_BASE_URL } from "@/lib/api";
import { formatDateTime } from "@/lib/date";
import { HOTLINES, telHref } from "@/lib/guide/hotlines";
import {
  onSignInRefused,
  readMaintenance,
  resumeWaiting,
  setMaintenance,
  useMaintenance,
  type Maintenance,
} from "@/lib/maintenance";
import socketService from "@/lib/socket";
import { useAuthStore } from "@/lib/stores/auth-store";

const CHECK_EVERY_MS = 60_000;
const CHECK_TIMEOUT_MS = 10_000;
/** Máy chủ nhớ trạng thái tối đa 10 giây, nên lỗi 503 có thể về sau khi đã hết bảo trì. */
const CONFIRM_AFTER_MS = 11_000;

/** Hỏi máy chủ có đang bảo trì không. Không trả lời được thì giữ trạng thái đang biết, trả null. */
async function checkMaintenance(): Promise<Maintenance | null> {
  try {
    const { data } = await axios.get<{ maintenance?: unknown }>(`${API_BASE_URL}/app/config`, {
      timeout: CHECK_TIMEOUT_MS,
      // Địa chỉ khác nhau mỗi lần: Chrome bắt yêu cầu trùng địa chỉ chờ lượt trước còn treo.
      params: { t: Date.now() },
    });
    const next = readMaintenance(data?.maintenance);
    if (next) setMaintenance(next);
    return next;
  } catch {
    return null;
  }
}

/**
 * Gắn ở layout gốc, phủ màn bảo trì lên mọi trang với người không phải admin. Trang bên dưới vẫn
 * còn nguyên, nên hết bảo trì thì trở lại đúng màn và không mất phần đang nhập.
 */
export default function MaintenanceGate() {
  const maintenance = useMaintenance();
  const isAdmin = useAuthStore((s) => s.isAuthenticated && s.user?.role === "admin");
  // false khi render phía server: lúc đó chưa biết ai đang đăng nhập.
  const isClient = useSyncExternalStore(
    () => () => {},
    () => true,
    () => false,
  );
  const isCovered = isClient && maintenance.enabled && !isAdmin;
  const wasCovered = useRef(false);
  /** Tài khoản đang đăng nhập lúc màn bảo trì hiện. */
  const coveredUser = useRef<string | undefined>(undefined);

  // Chỉ kiểm khi tab đang hiện; quay lại tab thì kiểm ngay.
  useEffect(() => {
    let timer: number | undefined;
    const follow = () => {
      window.clearInterval(timer);
      if (document.hidden) return;
      void checkMaintenance();
      timer = window.setInterval(() => void checkMaintenance(), CHECK_EVERY_MS);
    };
    follow();
    document.addEventListener("visibilitychange", follow);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", follow);
    };
  }, []);

  // Màn vừa hiện: kiểm lại sớm một lần, để lỗi 503 về muộn không giữ màn này thêm cả phút.
  useEffect(() => {
    if (!isCovered) return;
    const timer = window.setTimeout(() => void checkMaintenance(), CONFIRM_AFTER_MS);
    return () => window.clearTimeout(timer);
  }, [isCovered]);

  useEffect(
    () =>
      socketService.subscribe("maintenance", (payload: unknown) => {
        const next = readMaintenance(payload);
        if (next) setMaintenance(next);
      }),
    [],
  );

  useEffect(() => {
    if (isCovered) coveredUser.current = useAuthStore.getState().user?._id;
    if (wasCovered.current && !isCovered) {
      const before = coveredUser.current;
      if (before && before !== useAuthStore.getState().user?._id) {
        // Admin đăng nhập trên máy còn phiên của người khác: tải lại để bỏ hết dữ liệu của người đó.
        window.location.assign("/");
        return;
      }
      resumeWaiting();
      socketService.resume();
    }
    wasCovered.current = isCovered;
  }, [isCovered]);

  return isCovered ? <MaintenanceScreen maintenance={maintenance} /> : null;
}

function MaintenanceScreen({ maintenance }: { maintenance: Maintenance }) {
  const boxRef = useRef<HTMLDialogElement>(null);
  const [isSigningIn, setIsSigningIn] = useState(false);
  const [isChecking, setIsChecking] = useState(false);
  const [status, setStatus] = useState("");

  // Hộp của trình duyệt nằm trên mọi lớp, kể cả hộp thoại đang mở, và khoá bàn phím của phần bên dưới.
  const open = useCallback(() => {
    const box = boxRef.current;
    if (!box || box.open) return;
    box.showModal();
    box.focus();
  }, []);

  useEffect(() => {
    open();
  }, [open]);

  useEffect(
    () =>
      onSignInRefused(() => {
        setIsSigningIn(false);
        setStatus("Trong lúc bảo trì, chỉ tài khoản quản trị đăng nhập được.");
      }),
    [],
  );

  const retry = async () => {
    setIsChecking(true);
    setStatus("");
    const next = await checkMaintenance();
    setIsChecking(false);
    setStatus(next ? "Hệ thống vẫn đang bảo trì." : "Chưa kết nối được máy chủ. Vui lòng thử lại.");
  };

  return (
    <dialog
      ref={boxRef}
      tabIndex={-1}
      aria-label={isSigningIn ? "Đăng nhập quản trị" : "Hệ thống đang bảo trì"}
      // Không đóng bằng Escape hoặc nút Back của điện thoại.
      onCancel={(e) => e.preventDefault()}
      onClose={open}
      className="m-0 h-dvh max-h-none w-screen max-w-none overflow-y-auto border-0 bg-gray-50 p-0 text-gray-900 outline-none"
    >
      {isSigningIn ? (
        <>
          <button
            type="button"
            autoFocus
            onClick={() => setIsSigningIn(false)}
            className="fixed left-3 top-3 z-20 inline-flex min-h-11 items-center gap-2 rounded-lg bg-white px-3.5 text-sm font-semibold shadow-sm hover:bg-gray-50"
          >
            <ArrowLeft className="h-4 w-4" aria-hidden /> Quay lại
          </button>
          <LoginPage />
          {/* Hộp này che thông báo nổi của trang. */}
          <Toaster />
        </>
      ) : (
        <div className="mx-auto flex min-h-full max-w-md flex-col items-center justify-center gap-4 px-6 py-8 text-center">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src="/logo-bieu-tuong.png" alt="Giáo dục Trường Thành" className="size-21 object-contain" />
          <h2 className="text-2xl font-extrabold text-balance">Hệ thống đang bảo trì</h2>
          {maintenance.message && (
            <p className="wrap-anywhere whitespace-pre-line text-pretty text-gray-600">{maintenance.message}</p>
          )}
          {maintenance.expectedEndAt && (
            <dl className="w-full rounded-xl border border-gray-200 bg-white px-4 py-3">
              <dt className="text-sm text-gray-600">Dự kiến xong lúc</dt>
              <dd className="text-lg font-bold">{formatDateTime(maintenance.expectedEndAt)}</dd>
            </dl>
          )}
          <Button className="min-h-11 px-6" disabled={isChecking} onClick={() => void retry()}>
            <RefreshCw className="h-4 w-4" aria-hidden /> {isChecking ? "Đang kiểm tra..." : "Thử lại"}
          </Button>
          <p role="status" className="min-h-5 text-sm text-gray-600">
            {status}
          </p>
          <div className="flex flex-wrap justify-center gap-2">
            {HOTLINES.map((phone) => (
              <a
                key={phone}
                href={telHref(phone)}
                aria-label={`Gọi trung tâm ${phone}`}
                className="inline-flex min-h-11 items-center gap-2 rounded-lg border border-gray-300 bg-white px-3.5 text-sm font-semibold hover:bg-gray-50"
              >
                <Icon icon={Phone} className="h-4 w-4 text-blue-700" />
                {phone}
              </a>
            ))}
          </div>
          <button
            type="button"
            onClick={() => {
              setStatus("");
              setIsSigningIn(true);
            }}
            className="min-h-11 px-3 text-sm text-gray-600 underline underline-offset-4 hover:text-gray-900"
          >
            Đăng nhập quản trị
          </button>
        </div>
      )}
    </dialog>
  );
}
