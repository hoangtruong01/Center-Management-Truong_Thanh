import { apiErrorCode } from "@/lib/api";
import { translateErrorMessage } from "@/lib/stores/auth-store";

/**
 * Lưu tài khoản bị từ chối vì email hoặc SĐT đã thuộc tài khoản khác:
 * 409 { code: "USER_EXISTS", fields: ["email", "phone"] }, fields chỉ gồm ô bị trùng.
 * Giữ lại giá trị đã gửi để câu báo tự mất khi người dùng sửa ô đó.
 */
export interface TakenContact {
  email?: string;
  phone?: string;
}

export type ContactField = keyof TakenContact;

/** Lỗi của hộp thêm hoặc sửa tài khoản. Có `taken` thì báo dưới ô, không thì báo cuối hộp. */
export interface AccountFormError {
  message: string;
  taken?: TakenContact;
}

export class AccountSaveError extends Error implements AccountFormError {
  constructor(
    message: string,
    readonly taken?: TakenContact,
  ) {
    super(message);
    this.name = "AccountSaveError";
  }
}

const TAKEN_MESSAGES: Record<ContactField, string> = {
  email: "Email này đã được sử dụng. Vui lòng dùng email khác.",
  phone: "Số điện thoại này đã được sử dụng. Vui lòng dùng số khác.",
};

const FIELDS: ContactField[] = ["email", "phone"];

const normalize = (value: string | undefined) => (value ?? "").trim().toLowerCase();

type ConflictResponse = {
  response?: { status?: number; data?: { fields?: unknown; message?: unknown } };
};

/** Các ô bị trùng kèm giá trị đã gửi; undefined khi lỗi không nêu được ô nào. */
export function takenContact(error: unknown, sent: TakenContact): TakenContact | undefined {
  if (apiErrorCode(error) !== "USER_EXISTS") return undefined;
  const fields = (error as ConflictResponse).response?.data?.fields;
  if (!Array.isArray(fields)) return undefined;
  const taken: TakenContact = {};
  for (const field of FIELDS) {
    if (fields.includes(field) && sent[field]) taken[field] = sent[field];
  }
  return taken.email || taken.phone ? taken : undefined;
}

/** Câu báo dưới ô, chỉ khi ô còn giữ đúng giá trị vừa bị từ chối. */
export function takenMessage(
  taken: TakenContact | undefined,
  field: ContactField,
  value: string | undefined,
): string | undefined {
  const refused = taken?.[field];
  return refused && normalize(refused) === normalize(value) ? TAKEN_MESSAGES[field] : undefined;
}

export function accountSaveError(
  error: unknown,
  sent: TakenContact,
  fallback: string,
): AccountSaveError {
  const taken = takenContact(error, sent);
  if (taken) {
    const messages = FIELDS.filter((f) => taken[f]).map((f) => TAKEN_MESSAGES[f]);
    return new AccountSaveError(messages.join(" "), taken);
  }
  // Server chưa nêu ô bị trùng
  const res = (error as ConflictResponse | undefined)?.response;
  if (res?.status === 409 && /user already exists/i.test(String(res.data?.message ?? ""))) {
    return new AccountSaveError("Email hoặc số điện thoại này đã được sử dụng.");
  }
  return new AccountSaveError(translateErrorMessage(error, fallback));
}
