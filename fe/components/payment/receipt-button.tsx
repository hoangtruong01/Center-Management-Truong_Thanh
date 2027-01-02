"use client";

import { useState } from "react";
import { ReceiptText } from "lucide-react";
import ReceiptDialog from "@/components/payment/receipt-dialog";
import { Button } from "@/components/ui/button";
import type { ReceiptInfo } from "@/lib/payments/receipt";
import { cn } from "@/lib/utils";

interface ReceiptButtonProps {
  payment: { _id: string } & ReceiptInfo;
  label?: string;
  className?: string;
}

/** Nút mở biên lai. Giao dịch chưa có số biên lai thì không hiện gì. */
export default function ReceiptButton({ payment, label = "Biên lai", className }: ReceiptButtonProps) {
  const [isOpen, setIsOpen] = useState(false);
  const { _id, receiptNo } = payment;
  if (!receiptNo) return null;
  return (
    <>
      <Button
        type="button"
        variant="outline"
        aria-label={`${label} ${receiptNo}`}
        className={cn("min-h-10 shrink-0", className)}
        onClick={() => setIsOpen(true)}
      >
        <ReceiptText className="h-4 w-4" aria-hidden /> {label}
      </Button>
      {isOpen && <ReceiptDialog paymentId={_id} receiptNo={receiptNo} onClose={() => setIsOpen(false)} />}
    </>
  );
}
