"use client";

import { useState } from "react";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { errorText } from "@/lib/approvals/requests";
import { toLocalDateString } from "@/lib/date";
import { amountError } from "@/lib/validation";

interface ExpenseModalProps {
  isOpen: boolean;
  branchId: string;
  onClose: () => void;
  onSubmit: (data: {
    amount: number;
    description: string;
    expenseDate: string;
  }) => Promise<void>;
}

export default function ExpenseModal({
  isOpen,
  branchId,
  onClose,
  onSubmit,
}: ExpenseModalProps) {
  const [formData, setFormData] = useState({
    amount: "",
    description: "",
    expenseDate: toLocalDateString(),
  });
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [error, setError] = useState("");

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError("");

    // Validation
    const amount = Number(formData.amount);
    const amountErr = amountError(formData.amount === "" ? "" : amount);
    if (amountErr) {
      setError(amountErr);
      return;
    }

    if (!formData.description.trim()) {
      setError("Vui lòng nhập nội dung chi phí");
      return;
    }

    setIsSubmitting(true);
    try {
      await onSubmit({
        amount,
        description: formData.description.trim(),
        expenseDate: formData.expenseDate,
      });
      
      // Reset form
      setFormData({
        amount: "",
        description: "",
        expenseDate: toLocalDateString(),
      });
      onClose();
    } catch (err) {
      setError(errorText(err, "Chưa lưu được chi phí. Vui lòng thử lại."));
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleClose = () => {
    if (isSubmitting) return;
    setFormData({
      amount: "",
      description: "",
      expenseDate: toLocalDateString(),
    });
    setError("");
    onClose();
  };

  if (!isOpen) return null;

  return (
    <Dialog open onOpenChange={handleClose}>
      <DialogContent className="max-w-md">
        <DialogHeader className="mb-4 pr-10 text-left">
          <DialogTitle>Thêm chi phí</DialogTitle>
        </DialogHeader>

        <form onSubmit={handleSubmit} className="space-y-4">
          {/* Amount */}
          <div>
            <label htmlFor="expense-amount" className="block text-sm font-medium text-gray-700 mb-1">
              Số tiền (VND) <span className="text-red-500">*</span>
            </label>
            <Input
              id="expense-amount"
              type="number"
              value={formData.amount}
              onChange={(e) =>
                setFormData({ ...formData, amount: e.target.value })
              }
              placeholder="Ví dụ: 5000000"
              className="rounded-xl"
              min="1"
              required
            />
          </div>

          {/* Description */}
          <div>
            <label htmlFor="expense-description" className="block text-sm font-medium text-gray-700 mb-1">
              Nội dung chi phí <span className="text-red-500">*</span>
            </label>
            <Input
              id="expense-description"
              type="text"
              value={formData.description}
              onChange={(e) =>
                setFormData({ ...formData, description: e.target.value })
              }
              placeholder="Ví dụ: Thuê văn phòng tháng 1"
              className="rounded-xl"
              required
            />
          </div>

          {/* Expense Date */}
          <div>
            <label htmlFor="expense-date" className="block text-sm font-medium text-gray-700 mb-1">
              Ngày chi
            </label>
            <Input
              id="expense-date"
              type="date"
              value={formData.expenseDate}
              onChange={(e) =>
                setFormData({ ...formData, expenseDate: e.target.value })
              }
              className="rounded-xl"
            />
          </div>

          {/* Error message */}
          {error && (
            <div className="p-3 bg-red-50 border border-red-200 rounded-xl">
              <p role="alert" className="text-sm text-red-700">{error}</p>
            </div>
          )}

          {/* Buttons */}
          <div className="flex gap-3 pt-2">
            <Button
              type="button"
              onClick={handleClose}
              variant="outline"
              className="flex-1 rounded-xl"
              disabled={isSubmitting}
            >
              Hủy
            </Button>
            <Button
              type="submit"
              className="flex-1 rounded-xl bg-blue-600 hover:bg-blue-700"
              disabled={isSubmitting}
            >
              {isSubmitting ? "Đang lưu..." : "Lưu chi phí"}
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}
