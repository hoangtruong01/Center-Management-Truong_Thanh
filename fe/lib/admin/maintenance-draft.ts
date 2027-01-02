import { useState } from "react";
import {
  dateTimeFields,
  dateTimeIso,
  DEFAULT_MESSAGE,
  type AdminMaintenance,
  type MaintenanceContent,
} from "@/lib/admin/maintenance";

export interface DraftFields {
  message: string;
  date: string;
  time: string;
}

export interface DraftErrors {
  message?: string;
  end?: string;
}

/** Nội dung đang soạn cho màn bảo trì: nút "Lưu nội dung" và "Bật bảo trì" cùng gửi nội dung này. */
export function useMaintenanceDraft({ enabled, message, expectedEndAt }: AdminMaintenance) {
  const [fields, setFields] = useState<DraftFields>(() => {
    // Giờ của lần bảo trì trước thì để trống cho lần này.
    const isOld = !enabled && !!expectedEndAt && new Date(expectedEndAt).getTime() <= Date.now();
    return { message: message ?? DEFAULT_MESSAGE, ...dateTimeFields(isOld ? null : expectedEndAt) };
  });
  const [errors, setErrors] = useState<DraftErrors>({});

  const change = (next: Partial<DraftFields>) => {
    setFields((old) => ({ ...old, ...next }));
    setErrors({});
  };

  /** Trả nội dung để gửi, hoặc null sau khi đã báo lỗi ở ô nhập. */
  const read = (): MaintenanceContent | null => {
    const { date, time } = fields;
    const found: DraftErrors = {};
    if (!fields.message.trim()) found.message = "Nhập lời nhắn";

    let end: string | null = null;
    if (date && time) {
      const saved = dateTimeFields(expectedEndAt);
      // Không đổi giờ thì gửi lại đúng giá trị đang lưu: máy chủ nhận cả khi giờ đó đã qua.
      const isSame = enabled && date === saved.date && time === saved.time;
      end = isSame ? expectedEndAt : dateTimeIso(date, time);
      if (!isSame && new Date(end!).getTime() <= Date.now()) found.end = "Chọn giờ sau lúc này";
    } else if (date || time) {
      found.end = date ? "Chọn thêm giờ" : "Chọn thêm ngày";
    }

    setErrors(found);
    return found.message || found.end ? null : { message: fields.message.trim(), expectedEndAt: end };
  };

  return { fields, errors, change, read };
}
