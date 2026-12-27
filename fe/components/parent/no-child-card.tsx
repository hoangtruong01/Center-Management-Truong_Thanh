"use client";

import { useEffect } from "react";
import { Phone } from "lucide-react";
import { Card } from "@/components/ui/card";
import { formatPhone, telUrl } from "@/lib/approvals/requests";
import { logError } from "@/lib/log";
import { useAuthStore } from "@/lib/stores/auth-store";
import { useBranchesStore } from "@/lib/stores/branches-store";

/** Phụ huynh chưa có con nào: chỉ cách liên hệ. Số gọi là số của cơ sở, không có thì không hiện nút. */
export default function NoChildCard() {
  const branchId = useAuthStore((s) => s.user?.branchId);
  const { branches, fetchBranches } = useBranchesStore();

  useEffect(() => {
    if (useBranchesStore.getState().branches.length === 0) fetchBranches().catch(logError);
  }, [fetchBranches]);

  const callable = branches.filter((b) => b.phone && b.status === "active");
  const own = callable.filter((b) => b._id === branchId);
  const shown = own.length > 0 ? own : callable;

  return (
    <Card className="p-8 text-center">
      <p className="font-bold text-gray-900">Tài khoản chưa liên kết với học sinh nào</p>
      <p className="mt-1 text-sm text-gray-600">
        Hãy liên hệ trung tâm để liên kết tài khoản của con.
      </p>
      {shown.length > 0 && (
        <div className="mt-4 flex flex-wrap justify-center gap-2">
          {shown.map((b) => (
            <a
              key={b._id}
              href={telUrl(b.phone!)}
              className="inline-flex min-h-11 items-center gap-2 rounded-lg bg-blue-600 px-4 text-sm font-semibold text-white hover:bg-blue-700 focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 focus-visible:ring-offset-2"
            >
              <Phone className="h-4 w-4 shrink-0" aria-hidden="true" />
              {shown.length > 1 ? b.name : "Gọi trung tâm"}: {formatPhone(b.phone!)}
            </a>
          ))}
        </div>
      )}
    </Card>
  );
}
