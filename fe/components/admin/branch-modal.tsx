"use client";

import { useState } from "react";
import { Building2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { ModalHeader } from "@/components/ui/modal-header";
import type { Branch } from "@/lib/stores/branches-store";

export interface BranchFormData {
  name: string;
  address: string;
  phone?: string;
  /** Chỉ gửi khi sửa. Cơ sở mới theo mặc định của API là đang hoạt động. */
  status?: Branch["status"];
}

/** Hộp thêm, sửa cơ sở. */
export default function BranchModal({
  isOpen,
  branch,
  onClose,
  onSave,
}: {
  isOpen: boolean;
  branch: Pick<Branch, "name"> & Partial<Branch> | null;
  onClose: () => void;
  /** Ném lỗi thì hộp giữ nguyên và hiện lý do. */
  onSave: (data: BranchFormData) => Promise<void>;
}) {
  const branchName = branch?.name || "";
  const branchAddress = branch?.address || "";
  const branchPhone = branch?.phone || "";
  const branchStatus = branch?.status ?? "active";
  const [name, setName] = useState(branchName);
  const [address, setAddress] = useState(branchAddress);
  const [phone, setPhone] = useState(branchPhone);
  const [status, setStatus] = useState(branchStatus);
  const [formError, setFormError] = useState("");
  const [isSaving, setIsSaving] = useState(false);

  // Adjust state when branch/isOpen changes (React-recommended pattern)
  const [prevBranch, setPrevBranch] = useState(branch);
  const [prevIsOpen, setPrevIsOpen] = useState(isOpen);
  if (branch !== prevBranch || isOpen !== prevIsOpen) {
    setPrevBranch(branch);
    setPrevIsOpen(isOpen);
    setName(branchName);
    setAddress(branchAddress);
    setPhone(branchPhone);
    setStatus(branchStatus);
    setFormError("");
  }

  if (!isOpen) return null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isSaving) return; // không khoá nút: khoá thì mất tiêu điểm bàn phím
    if (!name.trim() || !address.trim()) {
      setFormError("Vui lòng điền đầy đủ tên và địa chỉ cơ sở");
      return;
    }
    setFormError("");
    setIsSaving(true);
    try {
      await onSave({
        name: name.trim(),
        address: address.trim(),
        phone: phone.trim() || undefined,
        ...(branch && { status }),
      });
    } catch (error) {
      setFormError(
        error instanceof Error && error.message
          ? error.message
          : "Không lưu được cơ sở, vui lòng thử lại",
      );
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 bg-black/40 backdrop-blur-sm z-50 flex items-center justify-center px-3">
      <Card className="w-full max-w-md p-6 bg-white shadow-2xl border-0">
        <div className="mb-5">
          <ModalHeader icon={Building2} title={branch ? "Sửa cơ sở" : "Thêm cơ sở mới"} />
        </div>
        <form onSubmit={handleSubmit} className="space-y-4">
          <div className="space-y-2">
            <label className="text-sm font-medium text-gray-700">
              Tên cơ sở <span className="text-red-500">*</span>
            </label>
            <Input
              aria-label="Tên cơ sở"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="VD: Cơ sở Quận 1"
              className="rounded-xl border-gray-200"
              required
            />
          </div>
          <div className="space-y-2">
            <label className="text-sm font-medium text-gray-700">
              Địa chỉ <span className="text-red-500">*</span>
            </label>
            <Input
              aria-label="Địa chỉ"
              value={address}
              onChange={(e) => setAddress(e.target.value)}
              placeholder="VD: 123 Nguyễn Huệ, Quận 1, TPHCM"
              className="rounded-xl border-gray-200"
              required
            />
          </div>
          <div className="space-y-2">
            <label className="text-sm font-medium text-gray-700">
              Số điện thoại
            </label>
            <Input
              aria-label="Số điện thoại"
              value={phone}
              onChange={(e) => setPhone(e.target.value)}
              placeholder="VD: 0123 456 789"
              className="rounded-xl border-gray-200"
            />
          </div>
          {branch && (
            <div className="space-y-2">
              <label htmlFor="branch-status" className="text-sm font-medium text-gray-700">
                Trạng thái
              </label>
              <select
                id="branch-status"
                value={status}
                onChange={(e) => setStatus(e.target.value as Branch["status"])}
                className="min-h-10 w-full rounded-xl border border-gray-200 bg-white px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
              >
                <option value="active">Hoạt động</option>
                <option value="inactive">Tạm ngưng</option>
              </select>
            </div>
          )}
          {formError && (
            <p role="alert" className="text-sm text-red-600">
              {formError}
            </p>
          )}
          <div className="flex gap-3 pt-2">
            <Button
              type="submit"
              className="min-h-10 flex-1"
            >
              {isSaving ? "Đang lưu..." : branch ? "Lưu thay đổi" : "Thêm cơ sở"}
            </Button>
            <Button
              type="button"
              variant="outline"
              className="flex-1 rounded-xl"
              onClick={onClose}
            >
              Hủy
            </Button>
          </div>
        </form>
      </Card>
    </div>
  );
}
