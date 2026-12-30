"use client";

import { useRef, useState } from "react";
import { Phone } from "lucide-react";
import RequestPill from "@/components/admin/requests/request-pill";
import { TempPasswordField } from "@/components/pages/temp-password-notice";
import { Button } from "@/components/ui/button";
import {
  accountGone,
  approveRegister,
  closedText,
  errorText,
  formatPhone,
  isClosed,
  isJustReset,
  isReasonValid,
  isRefused,
  issuePassword,
  MSG_REASON,
  nameOf,
  noteOf,
  rejectRegister,
  resolveRequest,
  roleOf,
  telUrl,
  TEXT_MAX,
  timeText,
  type RequestItem,
} from "@/lib/approvals/requests";
import { closeRequest } from "@/lib/approvals/close-request";
import { notify } from "@/lib/notify";
import { useAuthStore } from "@/lib/stores/auth-store";
import { useRequestsStore } from "@/lib/stores/requests-store";

interface RequestDetailProps {
  item: RequestItem;
  /** Mật khẩu tạm vừa cấp cho yêu cầu này, nếu có. */
  password?: string;
  onPassword: (requestId: string, password: string) => void;
}

const ACTION = "min-h-10 whitespace-nowrap max-lg:flex-1";
const TEXTAREA =
  "mt-1 min-h-20 w-full rounded-lg border bg-white px-3 py-2 text-sm font-normal text-gray-900 focus:outline-none focus:ring-2 focus:ring-blue-500";

/** Mật khẩu chỉ hiện một lần: trên điện thoại phải thấy ngay, không nằm dưới mép màn hình. */
const showOnMount = (el: HTMLElement | null) => el?.scrollIntoView({ block: "nearest" });

export default function RequestDetail({ item, password, onPassword }: RequestDetailProps) {
  const adminName = useAuthStore((s) => s.user?.name ?? null);
  const { handleTaken } = useRequestsStore.getState();
  /** Bước hỏi thêm: xác nhận cấp mật khẩu, hoặc nhập lý do từ chối. */
  const [step, setStep] = useState<"password" | "reject" | null>(null);
  const [text, setText] = useState("");
  const [invalid, setInvalid] = useState(false);
  const [busy, setBusy] = useState(false);
  /** Bấm đúp: lần hai tới trước khi nút kịp khoá. */
  const isSending = useRef(false);
  const [error, setError] = useState<string | null>(null);
  /** Quản trị viên khác vừa cấp mật khẩu: câu báo, bấm lần nữa thì vẫn cấp. */
  const [justReset, setJustReset] = useState<string | null>(null);
  /** Không cấp được mật khẩu (tài khoản đã xoá, đã lưu trữ): chỉ còn cách đóng yêu cầu. */
  const [refused, setRefused] = useState(false);

  const name = nameOf(item);
  const role = roleOf(item);
  const gone = accountGone(item);
  const closed = isClosed(item);
  const closeOnly = item.type === "contact" || (item.type === "password_reset" && (gone || refused));

  const go = (next: typeof step) => {
    setStep(next);
    setText("");
    setInvalid(false);
    setError(null);
    setJustReset(null);
  };

  const run = async (action: () => Promise<RequestItem>, success: string) => {
    if (isSending.current) return;
    isSending.current = true;
    setBusy(true);
    setError(null);
    try {
      const closedItem = { ...(await action()), resolvedByName: adminName };
      notify.success(success);
      await closeRequest(closedItem);
    } catch (e) {
      if (!(await handleTaken(e, item))) setError(errorText(e));
    } finally {
      isSending.current = false;
      setBusy(false);
    }
  };

  const givePassword = async () => {
    if (isSending.current) return;
    isSending.current = true;
    setBusy(true);
    setError(null);
    try {
      const result = await issuePassword(item, !!justReset);
      onPassword(item._id, result.password);
      await closeRequest({ ...result.request, resolvedByName: adminName }, true);
    } catch (e) {
      if (isJustReset(e)) {
        setJustReset(errorText(e));
      } else if (!(await handleTaken(e, item))) {
        setError(errorText(e, "Chưa cấp lại được mật khẩu. Vui lòng thử lại."));
        if (isRefused(e)) {
          setRefused(true);
          setStep(null);
        }
      }
    } finally {
      isSending.current = false;
      setBusy(false);
    }
  };

  const reject = () => {
    const wrong = !isReasonValid(text);
    setInvalid(wrong);
    if (!wrong) void run(() => rejectRegister(item, text), `Đã từ chối đăng ký của ${name}`);
  };

  const call = item.phone && (
    <a
      href={telUrl(item.phone)}
      className={`inline-flex items-center justify-center gap-2 rounded-lg border border-gray-300 bg-white px-4 py-2 text-sm font-semibold text-gray-900 hover:bg-gray-50 focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 ${ACTION}`}
    >
      <Phone className="h-4 w-4" aria-hidden />
      Gọi {formatPhone(item.phone)}
    </a>
  );
  const cancel = (
    <Button type="button" variant="outline" className={ACTION} onClick={() => go(null)} disabled={busy}>
      Huỷ
    </Button>
  );

  return (
    <div>
      <RequestPill request={item} full />
      <h3 className="mt-1.5 break-words text-lg font-bold text-gray-900">{name}</h3>
      <p className="text-[13px] text-gray-600">{timeText(item.createdAt)}</p>
      {item.message && (
        <p className="my-3 whitespace-pre-line break-words rounded-xl bg-gray-100 px-3.5 py-3 text-sm text-gray-900">
          {item.message}
        </p>
      )}
      <dl className="my-3.5 grid grid-cols-[7.5rem_1fr] gap-x-3 gap-y-1.5 text-sm">
        <dt className="text-gray-600">Điện thoại</dt>
        <dd className="text-gray-900">{item.phone ? formatPhone(item.phone) : "Không có"}</dd>
        <dt className="text-gray-600">Email</dt>
        <dd className="min-w-0 break-words text-gray-900">{item.email ?? "Không có"}</dd>
        {role && (
          <>
            <dt className="text-gray-600">Vai trò</dt>
            <dd className="text-gray-900">{role}</dd>
          </>
        )}
        {item.branchName && (
          <>
            <dt className="text-gray-600">Cơ sở</dt>
            <dd className="min-w-0 break-words text-gray-900">{item.branchName}</dd>
          </>
        )}
      </dl>
      {gone && (
        <p className="my-3 text-sm font-semibold text-amber-800">Tài khoản không còn tồn tại.</p>
      )}

      {error && (
        <p role="alert" className="my-3 rounded-xl bg-red-50 px-3.5 py-2.5 text-sm text-red-700">
          {error}
        </p>
      )}

      {closed ? (
        <>
          <div
            role="status"
            data-request-result
            className="mt-3 rounded-xl bg-green-50 outline-none px-3.5 py-2.5 text-sm text-green-800"
          >
            <strong>{closedText(item)}</strong>
            {item.resolvedByName && ` bởi ${item.resolvedByName}`}
            {noteOf(item) && <p className="whitespace-pre-line break-words">{noteOf(item)}</p>}
          </div>
          {password && (
            <div ref={showOnMount} className="mt-3.5 space-y-2.5 text-sm text-gray-900">
              <p>
                <strong>Mật khẩu tạm</strong>, chỉ hiện lần này:
              </p>
              <TempPasswordField password={password} />
              <p className="text-[13px] text-gray-600">
                Gửi cho người dùng qua điện thoại. Lần đăng nhập đầu bắt buộc đổi mật khẩu.
              </p>
            </div>
          )}
        </>
      ) : closeOnly ? (
        <>
          <label className="block text-sm font-semibold text-gray-900">
            Ghi chú (không bắt buộc)
            <textarea
              value={text}
              onChange={(e) => setText(e.target.value)}
              maxLength={TEXT_MAX}
              disabled={busy}
              placeholder="Ví dụ: đã gọi lại, hẹn tư vấn thứ 7"
              className={`${TEXTAREA} border-gray-300`}
            />
          </label>
          <div className="mt-3 flex flex-wrap gap-2">
            {call}
            <Button
              type="button"
              className={ACTION}
              disabled={busy}
              onClick={() => run(() => resolveRequest(item, text), "Đã đánh dấu đã xử lý")}
            >
              Đánh dấu đã xử lý
            </Button>
          </div>
        </>
      ) : step === "password" ? (
        <>
          <p className="mt-3 rounded-xl bg-amber-50 px-3.5 py-2.5 text-sm text-amber-900">
            {justReset ??
              `Mật khẩu hiện tại của ${name} sẽ hết hiệu lực ngay. Hãy chắc chắn đúng người yêu cầu.`}
          </p>
          <div className="mt-3 flex flex-wrap gap-2">
            {cancel}
            <Button type="button" className={ACTION} onClick={givePassword} disabled={busy}>
              {busy ? "Đang cấp..." : justReset ? "Vẫn cấp mật khẩu tạm" : "Cấp mật khẩu tạm"}
            </Button>
          </div>
        </>
      ) : step === "reject" ? (
        <>
          <label className="block text-sm font-semibold text-gray-900">
            Lý do từ chối
            <textarea
              value={text}
              onChange={(e) => {
                setText(e.target.value);
                setInvalid(false);
              }}
              maxLength={TEXT_MAX}
              disabled={busy}
              autoFocus
              aria-invalid={invalid}
              aria-describedby="reject-hint"
              className={`${TEXTAREA} ${invalid ? "border-red-600" : "border-gray-300"}`}
            />
          </label>
          <p id="reject-hint" className={`mt-1 text-[13px] ${invalid ? "text-red-700" : "text-gray-600"}`}>
            {invalid ? MSG_REASON : `Từ 5 đến ${TEXT_MAX} ký tự. Tài khoản này sẽ bị khoá.`}
          </p>
          <div className="mt-3 flex flex-wrap gap-2">
            {cancel}
            <Button
              type="button"
              variant="outline"
              className={`border-red-200 text-red-700 hover:bg-red-50 ${ACTION}`}
              onClick={reject}
              disabled={busy}
            >
              Từ chối đăng ký
            </Button>
          </div>
        </>
      ) : (
        <div className="mt-3 flex flex-wrap gap-2">
          {call}
          {item.type === "password_reset" ? (
            <Button type="button" className={ACTION} onClick={() => go("password")}>
              Cấp mật khẩu tạm
            </Button>
          ) : (
            <>
              <Button
                type="button"
                variant="outline"
                className={`border-red-200 text-red-700 hover:bg-red-50 ${ACTION}`}
                onClick={() => go("reject")}
                disabled={busy}
              >
                Từ chối
              </Button>
              {!gone && (
                <Button
                  type="button"
                  className={ACTION}
                  onClick={() => run(() => approveRegister(item), `Đã duyệt đăng ký của ${name}`)}
                  disabled={busy}
                >
                  Duyệt đăng ký
                </Button>
              )}
            </>
          )}
        </div>
      )}
    </div>
  );
}
