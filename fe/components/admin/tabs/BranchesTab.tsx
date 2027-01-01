"use client";
import { Building2, MapPin, Phone, Plus } from "lucide-react";
import { OverviewLoading, OverviewNote, OverviewRow, Tag } from "@/components/overview/overview-ui";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { IconTile, InlineIcon } from "@/components/ui/icon";
import type { Branch } from "@/lib/stores/branches-store";

interface BranchesTabProps {
  branches: Branch[];
  branchesLoading: boolean;
  handleAddBranch: () => void;
  handleEditBranch: (branch: Branch) => void;
  handleDeleteBranch: (id: string) => void;
}

export default function BranchesTab({
  branches,
  branchesLoading,
  handleAddBranch,
  handleEditBranch,
  handleDeleteBranch,
}: BranchesTabProps) {
  return (
    <Card className="overflow-hidden">
      <div className="flex justify-end p-4">
        <Button className="min-h-10" onClick={handleAddBranch}>
          <Plus className="h-4 w-4" aria-hidden /> Thêm cơ sở mới
        </Button>
      </div>

      {branchesLoading ? (
        <OverviewLoading>Đang tải cơ sở...</OverviewLoading>
      ) : branches.length === 0 ? (
        <OverviewNote>Chưa có cơ sở nào</OverviewNote>
      ) : (
        <ul>
          {branches.map((branch) => (
            <OverviewRow
              key={branch._id}
              lead={<IconTile icon={Building2} />}
              title={branch.name}
              detail={
                <>
                  <span className="block">
                    <InlineIcon icon={MapPin} />
                    {branch.address}
                  </span>
                  {branch.phone && (
                    <span className="block">
                      <InlineIcon icon={Phone} />
                      {branch.phone}
                    </span>
                  )}
                </>
              }
            >
              <Tag tone={branch.status === "active" ? "green" : "gray"}>
                {branch.status === "active" ? "Hoạt động" : "Tạm ngưng"}
              </Tag>
              <div className="flex gap-2">
                <Button
                  variant="outline"
                  size="sm"
                  className="min-h-10"
                  aria-label={`Sửa cơ sở ${branch.name}`}
                  onClick={() => handleEditBranch(branch)}
                >
                  Sửa
                </Button>
                <Button
                  variant="outline"
                  size="sm"
                  className="min-h-10 border-red-200 text-red-700 hover:bg-red-50"
                  aria-label={`Xóa cơ sở ${branch.name}`}
                  onClick={() => handleDeleteBranch(branch._id)}
                >
                  Xóa
                </Button>
              </div>
            </OverviewRow>
          ))}
        </ul>
      )}
    </Card>
  );
}
