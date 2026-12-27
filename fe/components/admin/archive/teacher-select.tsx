"use client";

import { useCallback, useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { errorText } from "@/lib/approvals/requests";
import { fetchUsableTeachers, type TeacherBrief } from "@/lib/services/archive.service";

interface TeacherSelectProps {
  /** Cơ sở của lớp: giáo viên cùng cơ sở xếp trước. */
  branchId?: string;
  value: string;
  onChange: (teacherId: string) => void;
  disabled?: boolean;
}

/** Chọn giáo viên thay cho người đã bị khoá hoặc lưu trữ. */
export default function TeacherSelect({ branchId, value, onChange, disabled }: TeacherSelectProps) {
  const [teachers, setTeachers] = useState<TeacherBrief[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      setTeachers(await fetchUsableTeachers());
      setError(null);
    } catch (err) {
      setError(errorText(err, "Chưa tải được danh sách giáo viên. Vui lòng thử lại."));
    }
  }, []);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- chỉ đặt state sau khi API trả về
    void load();
  }, [load]);

  if (error) {
    return (
      <div role="alert" className="space-y-2 text-red-700">
        <p>{error}</p>
        <Button type="button" variant="outline" className="min-h-10" onClick={() => void load()}>
          Thử lại
        </Button>
      </div>
    );
  }

  const inBranch = teachers?.filter((t) => !branchId || !t.branchId || t.branchId === branchId) ?? [];
  const elsewhere = teachers?.filter((t) => !inBranch.includes(t)) ?? [];
  const options = (list: TeacherBrief[]) =>
    list.map((t) => (
      <option key={t._id} value={t._id}>
        {[t.name, t.subjects?.join(", ")].filter(Boolean).join(" · ")}
      </option>
    ));

  return (
    <label className="block font-semibold">
      Giáo viên mới của lớp
      <select
        value={value}
        onChange={(e) => onChange(e.target.value)}
        disabled={disabled || !teachers}
        className="nice-select mt-1 min-h-10 w-full rounded-lg border border-gray-300 bg-white px-3 py-2 font-normal focus:outline-none focus:ring-2 focus:ring-blue-500 disabled:opacity-60"
      >
        <option value="">{teachers ? "Chọn giáo viên" : "Đang tải..."}</option>
        {elsewhere.length === 0 ? (
          options(inBranch)
        ) : (
          <>
            {inBranch.length > 0 && <optgroup label="Cùng cơ sở với lớp">{options(inBranch)}</optgroup>}
            <optgroup label="Cơ sở khác">{options(elsewhere)}</optgroup>
          </>
        )}
      </select>
    </label>
  );
}
