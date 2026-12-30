"use client";

import { Cell, Pie, PieChart, ResponsiveContainer, Tooltip } from "recharts";
import { subjectChartColors } from "@/lib/constants/subjects";
import { useReducedMotion } from "@/lib/motion";

interface SubjectDonutProps {
  items: { name: string; value: number }[];
  /** 1500000 → "1.500.000đ", 12 → "12 học sinh" */
  format: (value: number) => string;
}

const percentText = (part: number) =>
  part > 0 && part < 0.01 ? "dưới 1%" : `${Math.round(part * 100)}%`;

/** Vòng tròn chia theo môn học, tên và số ghi ở bên cạnh nên không phải dựa vào màu. */
export default function SubjectDonut({ items, format }: SubjectDonutProps) {
  const isAnimated = !useReducedMotion();
  const total = items.reduce((sum, { value }) => sum + value, 0);
  const colors = subjectChartColors(items.map(({ name }) => name));

  if (total <= 0) return <p className="py-10 text-center text-sm text-gray-600">Chưa có dữ liệu</p>;
  return (
    <div className="flex flex-wrap items-center justify-center gap-x-6 gap-y-4">
      <div aria-hidden className="h-48 w-48 shrink-0">
        <ResponsiveContainer width="100%" height="100%">
          <PieChart accessibilityLayer={false}>
            <Pie
              isAnimationActive={isAnimated}
              rootTabIndex={-1}
              data={items}
              dataKey="value"
              nameKey="name"
              outerRadius="100%"
              innerRadius="60%"
              stroke="white"
              strokeWidth={2}
            >
              {items.map(({ name }, index) => (
                <Cell key={name} fill={colors[index]} />
              ))}
            </Pie>
            <Tooltip formatter={(value: number) => format(value)} />
          </PieChart>
        </ResponsiveContainer>
      </div>
      <ul className="min-w-0 flex-1 basis-52 space-y-2 text-sm">
        {items.map(({ name, value }, index) => (
          <li key={name} className="flex flex-wrap items-baseline gap-x-2">
            <span
              aria-hidden
              className="h-3 w-3 shrink-0 translate-y-px rounded-[4px]"
              style={{ backgroundColor: colors[index] }}
            />
            <span className="min-w-0 flex-1 basis-18 wrap-break-word font-semibold text-gray-900">{name}</span>
            <span className="ml-auto text-right tabular-nums text-gray-600">
              {format(value)}, {percentText(value / total)}
            </span>
          </li>
        ))}
      </ul>
    </div>
  );
}
