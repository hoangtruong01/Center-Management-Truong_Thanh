import { SKIP_REASON_MAX } from "@/lib/schedule/cancelled-slots";

interface CancelReasonFieldProps {
  value: string;
  onChange: (value: string) => void;
  disabled: boolean;
}

/** Ô lý do nghỉ (bắt buộc), dùng khi chuyển một buổi đã diễn ra thành nghỉ. */
export default function CancelReasonField({ value, onChange, disabled }: CancelReasonFieldProps) {
  return (
    <div>
      <div className="mb-1 flex items-center justify-between">
        <label htmlFor="cancel-session-reason" className="font-medium text-gray-900">
          Lý do nghỉ <span className="text-red-600">*</span>
        </label>
        <span className="text-xs text-gray-500">
          {value.trim().length}/{SKIP_REASON_MAX}
        </span>
      </div>
      <textarea
        id="cancel-session-reason"
        value={value}
        onChange={(e) => onChange(e.target.value)}
        disabled={disabled}
        required
        rows={2}
        maxLength={SKIP_REASON_MAX}
        placeholder="VD: Điểm danh nhầm buổi"
        className="w-full rounded-lg border border-gray-300 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
      />
      <p className="mt-1 text-xs text-gray-600">
        Học sinh, phụ huynh và giáo viên sẽ nhận thông báo, kèm lý do này.
      </p>
    </div>
  );
}
