"use client";

import { useEffect } from "react";
import { Wrench } from "lucide-react";
import { useStop } from "@/components/admin/maintenance/use-stop";
import { Icon } from "@/components/ui/icon";
import { loadMaintenance, sinceText, useAdminMaintenance } from "@/lib/admin/maintenance";
import { useMaintenance } from "@/lib/maintenance";

/** Dải nhắc ở mọi màn quản trị, để không quên tắt bảo trì. */
export default function MaintenanceStrip() {
  return useMaintenance().enabled ? <Strip /> : null;
}

function Strip() {
  const startedAt = useAdminMaintenance(({ data }) => (data?.enabled ? data.startedAt : null));
  const { stop, isStopping } = useStop();

  useEffect(() => {
    void loadMaintenance();
  }, []);

  return (
    <div
      role="status"
      className="flex flex-wrap items-center gap-x-2.5 border-t border-amber-200 bg-amber-100 px-3.5 py-1 text-sm font-semibold text-amber-900 lg:px-6"
    >
      <Icon icon={Wrench} flat />
      <span className="min-w-0 flex-1 basis-52 py-1">
        Đang bảo trì{startedAt && ` từ ${sinceText(startedAt)}`}. Chỉ admin dùng được hệ thống.
      </span>
      <button
        type="button"
        aria-disabled={isStopping}
        onClick={stop}
        className="ml-auto inline-flex min-h-10 items-center rounded font-bold underline underline-offset-2 focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 aria-disabled:opacity-60"
      >
        Tắt bảo trì
      </button>
    </div>
  );
}
