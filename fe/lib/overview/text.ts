import { decimal } from "@/lib/decimal";

export const money = (amount: number) => `${amount.toLocaleString("vi-VN")}đ`;

/** "86,5 tr"; dưới một triệu thì ghi đủ "500.000đ". */
export const shortMoney = (amount: number, unit = "tr") =>
  amount >= 1_000_000 ? `${decimal(amount / 1_000_000)} ${unit}` : money(amount);

/** Như shortMoney, nhận cả số âm: "-5 tr". Dùng cho lãi lỗ. */
export const signedMoney = (amount: number) =>
  amount < 0 ? `-${shortMoney(-amount)}` : shortMoney(amount);

/** Ghép các phần có chữ: "Hôm nay · P.305". */
export const joinText = (...parts: Array<string | false | null | undefined>) =>
  parts.filter(Boolean).join(" · ");
