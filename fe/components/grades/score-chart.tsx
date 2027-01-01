"use client";

import { CartesianGrid, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { subjectChartColors } from "@/lib/constants/subjects";
import { decimal } from "@/lib/decimal";
import type { GradePoint } from "@/lib/grades/progress";
import { useReducedMotion } from "@/lib/motion";

/** Mỗi lớp một hình, để không phải phân biệt chỉ bằng màu. */
const SHAPES = [
  "M-5 0A5 5 0 1 0 5 0A5 5 0 1 0 -5 0Z",
  "M-4.5 -4.5H4.5V4.5H-4.5Z",
  "M0 -6L6 5H-6Z",
  "M0 -6.5L6.5 0L0 6.5L-6.5 0Z",
];

interface DotProps {
  cx?: number;
  cy?: number;
  payload?: GradePoint;
}

/** Điểm thang 10 của từng bài, mỗi lớp một đường. `points` đã xếp theo ngày chấm. */
export default function ScoreChart({ points }: { points: GradePoint[] }) {
  const animated = !useReducedMotion();
  const names = [...new Set(points.map((point) => point.className))];
  const colors = subjectChartColors(names);
  const shape = (index: number) => SHAPES[index % SHAPES.length];

  return (
    <figure aria-label="Biểu đồ điểm qua các bài đã chấm">
      <div aria-hidden className="h-64">
        <ResponsiveContainer width="100%" height="100%">
          <LineChart data={points} margin={{ top: 10, right: 16, left: -20, bottom: 0 }}>
            <CartesianGrid vertical={false} stroke="var(--color-gray-200)" />
            <XAxis
              dataKey="id"
              tickFormatter={(id: string) =>
                points.find((point) => point.id === id)?.date.replace(/\/\d+$/, "") ?? ""
              }
              tick={{ fontSize: 12, fill: "var(--color-gray-600)" }}
              tickLine={false}
              minTickGap={12}
            />
            <YAxis
              domain={[0, 10]}
              ticks={[0, 2, 4, 6, 8, 10]}
              tick={{ fontSize: 12, fill: "var(--color-gray-600)" }}
              tickLine={false}
              axisLine={false}
            />
            <Tooltip content={<ScoreTooltip />} />
            {names.map((name, index) => (
              <Line
                key={name}
                name={name}
                dataKey={(point: GradePoint) => (point.className === name ? point.score : null)}
                connectNulls
                isAnimationActive={animated}
                stroke={colors[index]}
                strokeWidth={2}
                dot={({ cx, cy, payload }: DotProps) =>
                  payload?.className === name && cx !== undefined && cy !== undefined ? (
                    <path
                      key={payload.id}
                      d={shape(index)}
                      transform={`translate(${cx} ${cy})`}
                      fill={colors[index]}
                      stroke="#fff"
                      strokeWidth={2}
                    />
                  ) : (
                    <g key={payload?.id} />
                  )
                }
              />
            ))}
          </LineChart>
        </ResponsiveContainer>
      </div>
      <figcaption className="mt-3 flex flex-wrap gap-x-4 gap-y-1 text-[13px] text-gray-700">
        {names.map((name, index) => (
          <span key={name} className="inline-flex items-center gap-1.5">
            <svg aria-hidden viewBox="-8 -8 16 16" className="h-4 w-4 shrink-0">
              <path d={shape(index)} fill={colors[index]} />
            </svg>
            {name}
          </span>
        ))}
      </figcaption>
    </figure>
  );
}

function ScoreTooltip({ active, payload }: { active?: boolean; payload?: { payload: GradePoint }[] }) {
  const point = active ? payload?.[0]?.payload : undefined;
  if (!point) return null;
  return (
    <div className="max-w-64 rounded-xl border border-gray-200 bg-white px-3 py-2 text-[13px] text-gray-600 shadow-lg">
      <p className="font-bold text-gray-900">{decimal(point.score)} điểm</p>
      <p>{point.title}</p>
      <p>
        {point.className} · {point.date}
      </p>
    </div>
  );
}
