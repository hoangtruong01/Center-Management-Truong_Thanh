"use client";

import { useState } from "react";
import { Download, Printer } from "lucide-react";
import ReceiptPaper from "@/components/payment/receipt-paper";
import { LoadFailed, OverviewLoading } from "@/components/overview/overview-ui";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { useGet } from "@/lib/paging/use-get";
import { downloadReceipt, receiptPath, type Receipt } from "@/lib/payments/receipt";

interface ReceiptDialogProps {
  paymentId: string;
  receiptNo: string;
  onClose: () => void;
}

/** Trình duyệt lấy tên trang làm tên file khi chọn "Lưu dưới dạng PDF". */
function printReceipt(receiptNo: string) {
  const title = document.title;
  window.addEventListener("afterprint", () => (document.title = title), { once: true });
  document.title = receiptNo;
  window.print();
}

/** Xem, in và tải một biên lai. Dùng chung cho quản trị, phụ huynh và học sinh. */
export default function ReceiptDialog({ paymentId, receiptNo, onClose }: ReceiptDialogProps) {
  const { data, error, retry } = useGet<Receipt>(receiptPath(paymentId), {});
  const [isSaving, setIsSaving] = useState(false);
  const [saveError, setSaveError] = useState("");

  const save = async () => {
    setIsSaving(true);
    setSaveError("");
    try {
      await downloadReceipt(paymentId, receiptNo);
    } catch (err) {
      setSaveError((err as Error).message);
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <Dialog open onOpenChange={onClose}>
      <DialogContent className="receipt-dialog max-w-md">
        <DialogHeader className="mb-4 pr-8 text-left">
          <DialogTitle>Biên lai</DialogTitle>
          <DialogDescription className="text-gray-600">{receiptNo}</DialogDescription>
        </DialogHeader>
        {data ? (
          <ReceiptPaper receipt={data} />
        ) : error ? (
          <LoadFailed onRetry={retry}>Chưa tải được biên lai.</LoadFailed>
        ) : (
          <OverviewLoading>Đang tải biên lai...</OverviewLoading>
        )}
        {saveError && (
          <p role="alert" className="mt-3 text-sm text-red-700">
            {saveError}
          </p>
        )}
        <DialogFooter className="sticky -bottom-6 -mx-6 -mb-6 mt-5 border-t border-gray-200 bg-white px-6 py-3">
          <Button variant="outline" className="min-h-11" disabled={!data} onClick={() => printReceipt(receiptNo)}>
            <Printer className="h-4 w-4" aria-hidden /> In
          </Button>
          <Button className="min-h-11" disabled={!data || isSaving} onClick={() => void save()}>
            <Download className="h-4 w-4" aria-hidden /> {isSaving ? "Đang tải..." : "Tải PDF"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
