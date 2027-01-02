import { useEffect } from "react";
import ChoiceButtons from "@/components/admin/learning/choice-buttons";
import { FIELD, LABEL } from "@/components/admin/scholarships/parts";
import { ROLES, SCOPES, type AudienceRole, type Target } from "@/lib/admin/announcements";
import { logWarn } from "@/lib/log";
import { useBranchesStore } from "@/lib/stores/branches-store";
import { useClassesStore } from "@/lib/stores/classes-store";
import { cn } from "@/lib/utils";

interface RecipientFieldsProps {
  target: Target;
  disabled: boolean;
  onChange: (target: Target) => void;
}

/** "Gửi cho" (chọn nhiều nhóm) và "Phạm vi". */
export default function RecipientFields({ target, disabled, onChange }: RecipientFieldsProps) {
  const { roles, scope, branchId, classId } = target;
  const { branches, fetchBranches } = useBranchesStore();
  const { classes, fetchClasses } = useClassesStore();

  const lacksBranches = scope === "branch" && branches.length === 0;
  const lacksClasses = scope === "class" && classes.length === 0;
  useEffect(() => {
    if (lacksBranches) fetchBranches().catch((error: unknown) => logWarn("Không tải được cơ sở:", error));
  }, [lacksBranches, fetchBranches]);
  useEffect(() => {
    if (lacksClasses) fetchClasses().catch((error: unknown) => logWarn("Không tải được lớp:", error));
  }, [lacksClasses, fetchClasses]);

  const toggle = (role: AudienceRole) =>
    onChange({
      ...target,
      // Giữ thứ tự của ROLES để cùng một lựa chọn luôn là cùng một câu hỏi.
      roles: ROLES.map(({ value }) => value).filter((value) => roles.includes(value) !== (value === role)),
    });

  return (
    <>
      <div>
        <p aria-hidden className={cn(LABEL, "mb-2")}>
          Gửi cho
        </p>
        <div role="group" aria-label="Gửi cho" className="flex flex-wrap gap-2">
          {ROLES.map(({ value, label }) => (
            <button
              key={value}
              type="button"
              aria-pressed={roles.includes(value)}
              disabled={disabled}
              onClick={() => toggle(value)}
              className={cn(
                "min-h-10 rounded-lg border px-3 text-sm font-semibold transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 focus-visible:ring-offset-1 disabled:opacity-60",
                roles.includes(value)
                  ? "border-blue-600 bg-blue-50 text-blue-700"
                  : "border-gray-300 bg-white text-gray-700 hover:bg-gray-50",
              )}
            >
              {label}
            </button>
          ))}
        </div>
        {roles.length === 0 && (
          <p role="alert" className="mt-1.5 text-sm text-red-700">
            Chọn ít nhất một nhóm người nhận
          </p>
        )}
      </div>
      <div>
        <p aria-hidden className={cn(LABEL, "mb-2")}>
          Phạm vi
        </p>
        <ChoiceButtons
          label="Phạm vi"
          options={SCOPES}
          value={scope}
          disabled={disabled}
          onChange={(next) => onChange({ ...target, scope: next })}
        />
      </div>
      {scope === "branch" && (
        <label className={LABEL}>
          Cơ sở
          <select
            value={branchId}
            disabled={disabled}
            onChange={(e) => onChange({ ...target, branchId: e.target.value })}
            className={cn(FIELD, "mt-1")}
          >
            <option value="">Chọn cơ sở</option>
            {branches.map(({ _id, name }) => (
              <option key={_id} value={_id}>
                {name}
              </option>
            ))}
          </select>
        </label>
      )}
      {scope === "class" && (
        <label className={LABEL}>
          Lớp
          <select
            value={classId}
            disabled={disabled}
            onChange={(e) => onChange({ ...target, classId: e.target.value })}
            className={cn(FIELD, "mt-1")}
          >
            <option value="">Chọn lớp</option>
            {classes
              .filter(({ status }) => status === "active")
              .map(({ _id, name }) => (
                <option key={_id} value={_id}>
                  {name}
                </option>
              ))}
          </select>
        </label>
      )}
    </>
  );
}
