"use client";

import { useEffect, useId, useRef, type CSSProperties, type ReactNode } from "react";
import { GraduationCap } from "lucide-react";
import { cn } from "@/lib/utils";
import styles from "./done-screen.module.css";

const COLORS = ["#ff9000", "#0090e4", "#0c2c66"];
/** Mảnh giấy bay ra quanh mũ. Làm tròn để server và trình duyệt cho ra cùng một chuỗi. */
const BITS = Array.from({ length: 10 }, (_, i) => {
  const angle = (i / 10) * 2 * Math.PI;
  return {
    background: COLORS[i % 3],
    "--x": `${Math.round(Math.cos(angle) * 125)}px`,
    "--y": `${Math.round(Math.sin(angle) * 105 - 20)}px`,
    "--r": `${i * 40 - 160}deg`,
  } as CSSProperties;
});

interface DoneScreenProps {
  title: string;
  text: string;
  /** Các nút bấm tiếp. */
  children: ReactNode;
  /** Nộp muộn: không tung mũ, không có giấy màu. */
  quiet?: boolean;
  /** Đã xem rồi, vd. tải lại trang: đứng yên. */
  still?: boolean;
  as?: "h1" | "h2" | "h3";
}

/** Màn hoàn thành: vòng cung cam và mũ tốt nghiệp, vẽ một lần, không chặn thao tác. */
export default function DoneScreen({ title, text, children, quiet, still, as: Heading = "h2" }: DoneScreenProps) {
  const textId = useId();
  const root = useRef<HTMLDivElement>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const isTossed = !quiet && !still;

  // Nút vừa bấm đã biến mất: đưa con trỏ vào tiêu đề để trình đọc màn hình đọc kết quả.
  useEffect(() => {
    heading.current?.focus({ preventScroll: true });
    root.current?.scrollIntoView({ block: "nearest" });
  }, []);

  return (
    <div ref={root} className="grid scroll-mt-24 justify-items-center gap-2.5 overflow-hidden px-4 py-10 text-center">
      <div
        aria-hidden
        className={cn("mb-1.5", styles.badge, !still && styles.moving, isTossed && styles.tossed)}
      >
        <svg viewBox="0 0 190 140" className={styles.bow}>
          <path pathLength={1} d="M14 112A82 82 0 0 1 176 112" />
        </svg>
        {isTossed && BITS.map((style, i) => <i key={i} className={styles.bit} style={style} />)}
        <GraduationCap className={styles.cap} strokeWidth={1.5} />
      </div>
      <Heading
        ref={heading}
        tabIndex={-1}
        aria-describedby={textId}
        className="text-[26px] font-extrabold leading-tight text-gray-900 focus:outline-none"
      >
        {title}
      </Heading>
      <p id={textId} className="wrap-break-word w-full max-w-xs text-gray-600">
        {text}
      </p>
      <div className="mt-3.5 flex w-full flex-wrap justify-center gap-2.5">{children}</div>
    </div>
  );
}
