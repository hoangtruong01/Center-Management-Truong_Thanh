import type { ReactNode } from "react";
import { formatDateTime } from "@/lib/date";
import { vnd } from "@/lib/payments/charge";
import { receiptMethod, refundText, type Receipt } from "@/lib/payments/receipt";

/** "0943 459 221" không bị ngắt giữa số khi xuống dòng. */
const keepNumbers = (text: string) => text.replace(/(\d) (?=\d)/g, "$1\u00a0");

/** Tờ biên lai. Khi in chỉ phần này lên giấy (xem `.receipt-paper` trong globals.css). */
export default function ReceiptPaper({ receipt }: { receipt: Receipt }) {
  const { student, items, amount } = receipt;
  const refunded = refundText(receipt);
  const only = items.length === 1 ? items[0] : null;
  return (
    <article className="receipt-paper rounded-[14px] border border-gray-200 p-5 text-sm text-gray-900">
      <header className="flex items-center gap-3">
        {/* eslint-disable-next-line @next/next/no-img-element -- ảnh tĩnh nhỏ, cần có ngay khi in */}
        <img src="/logo-bieu-tuong.png" alt="" className="size-13 shrink-0 object-contain" />
        <div className="wrap-break-word min-w-0">
          <p className="text-base font-extrabold">{receipt.centerName}</p>
          {[receipt.branchName, receipt.address, receipt.hotline && `Hotline: ${keepNumbers(receipt.hotline)}`]
            .filter(Boolean)
            .map((line) => (
              <p key={line} className="text-[13px] text-gray-600">
                {line}
              </p>
            ))}
        </div>
      </header>

      <h3 className="mt-4 text-center text-xl font-extrabold">Biên lai thu học phí</h3>
      <p className="mb-3.5 text-center text-gray-600">
        Số: <b className="text-gray-900">{receipt.receiptNo}</b>
      </p>
      {refunded && (
        <p className="mb-3 rounded-lg bg-amber-100 p-1.5 text-center text-[13px] font-bold text-amber-800">
          {refunded}
        </p>
      )}

      <dl className="grid grid-cols-[92px_minmax(0,1fr)] gap-x-3 gap-y-2">
        {(student.name || student.code) && (
          <Row label="Học sinh">
            {student.name}
            {student.code && ` (${student.code})`}
          </Row>
        )}
        {only ? (
          <>
            {only.className && <Row label="Lớp">{only.className}</Row>}
            <Row label="Nội dung">{only.title}</Row>
          </>
        ) : (
          <Row label="Nội dung">
            <ul className="space-y-1.5">
              {items.map((item, index) => (
                <li key={index} className="flex justify-between gap-3">
                  <span className="wrap-break-word min-w-0">
                    {item.title}
                    {item.className && <span className="block font-normal text-gray-600">{item.className}</span>}
                  </span>
                  <span className="whitespace-nowrap tabular-nums">{vnd(item.amount)}</span>
                </li>
              ))}
            </ul>
          </Row>
        )}
        <Row label="Hình thức">{receiptMethod(receipt.method)}</Row>
        {receipt.paidAt && <Row label="Thời gian">{formatDateTime(receipt.paidAt)}</Row>}
        {receipt.collectedBy && <Row label="Người thu">{receipt.collectedBy}</Row>}
      </dl>

      <p className="mt-3.5 flex flex-wrap items-baseline justify-between gap-x-3 border-t border-dashed border-gray-300 pt-3">
        <span>Số tiền</span>
        <b className="text-[22px] font-extrabold tabular-nums">{vnd(amount)}</b>
      </p>
      {receipt.amountInWords && <p className="text-[13px] text-gray-600">Bằng chữ: {receipt.amountInWords}</p>}
      <p className="mt-3 text-center text-[13px] text-gray-600">Biên lai nội bộ, không thay hóa đơn thuế.</p>
    </article>
  );
}

function Row({ label, children }: { label: string; children: ReactNode }) {
  return (
    <>
      <dt className="text-gray-600">{label}</dt>
      <dd className="wrap-break-word font-semibold">{children}</dd>
    </>
  );
}
