"use client";

import type { ReactNode } from "react";
import { Loader2 } from "lucide-react";
import NoChildCard from "@/components/parent/no-child-card";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { useParentDashboardStore } from "@/lib/stores/parent-dashboard-store";

/**
 * Khung cho các tab theo con đang chọn: đang tải, lỗi, chưa có con thì nói rõ,
 * không hiện nội dung rỗng như thể con chưa có lớp.
 */
export default function ChildPanel({ children }: { children: ReactNode }) {
  const { data, isLoading, error, parentId, fetchDashboardData, selectChild } =
    useParentDashboardStore();
  const child = data?.child;

  if (error) {
    return (
      <Card role="alert" className="p-8 text-center">
        <p className="text-sm text-red-700">{error}</p>
        <Button
          variant="outline"
          className="mt-3 min-h-10"
          onClick={() => {
            if (child) void selectChild(child);
            else if (parentId) void fetchDashboardData(parentId);
          }}
        >
          Thử lại
        </Button>
      </Card>
    );
  }

  if (isLoading || !data) {
    return (
      <div role="status" className="flex items-center justify-center gap-3 py-12 text-gray-600">
        <Loader2 className="h-8 w-8 animate-spin text-blue-600" aria-hidden="true" />
        {child ? `Đang tải thông tin của ${child.name}...` : "Đang tải dữ liệu..."}
      </div>
    );
  }

  if (!child) return <NoChildCard />;

  return (
    <>
      {child.archivedAt && (
        <p className="mb-4 rounded-lg bg-gray-100 px-4 py-3 text-sm text-gray-700">
          Hồ sơ của {child.name} đã được lưu trữ, chỉ xem lại dữ liệu cũ.
        </p>
      )}
      {children}
    </>
  );
}
