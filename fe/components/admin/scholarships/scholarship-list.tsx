"use client";

import { useState } from "react";
import GrantDialog from "@/components/admin/scholarships/grant-dialog";
import { FIELD, Pill } from "@/components/admin/scholarships/parts";
import ScholarshipDetailDialog from "@/components/admin/scholarships/scholarship-detail";
import type { Outcome } from "@/components/admin/scholarships/scholarships-view";
import PagedList from "@/components/paged-list";
import { Button } from "@/components/ui/button";
import { money } from "@/lib/overview/text";
import {
  isRecordId,
  MAX_SEARCH,
  setUrlFilter,
  useUrlFilter,
  useUrlPage,
  useUrlSearch,
} from "@/lib/paging/url-query";
import { useGet } from "@/lib/paging/use-get";
import { usePagedList } from "@/lib/paging/use-paged-list";
import type { Scholarship, ScholarshipSettings, ScholarshipSummary } from "@/lib/scholarships/api";
import { levelText, periodText, rangeText, statusOf } from "@/lib/scholarships/text";
import { cn } from "@/lib/utils";

const STATUSES = {
  active: "Đang áp dụng",
  upcoming: "Sắp áp dụng",
  expiring: "Sắp hết hạn",
  ended: "Hết hạn hoặc đã dừng",
};
const isStatus = (value: string): value is keyof typeof STATUSES => value in STATUSES;

const COLUMNS = "lg:grid lg:grid-cols-[2.2fr_1.2fr_1.4fr_1.6fr_1.5fr_auto] lg:items-center lg:gap-4";

interface ScholarshipListProps {
  settings: ReturnType<typeof useGet<ScholarshipSettings>>;
  version: number;
  onDone: (outcome: Outcome) => void;
}

export default function ScholarshipList({ settings, version, onDone }: ScholarshipListProps) {
  const { q, text, setText } = useUrlSearch();
  const status = useUrlFilter("status", isStatus);
  const typeId = useUrlFilter("typeId", isRecordId);
  const page = useUrlPage();
  const list = usePagedList<Scholarship>("/scholarships", { q, status, typeId, page }, version);
  const [granting, setGranting] = useState(false);
  const [openId, setOpenId] = useState<string | null>(null);
  const isFiltered = !!(q || status || typeId);

  return (
    <div className="space-y-4">
      <Totals version={version} />

      <div className="flex flex-wrap gap-2">
        <input
          type="search"
          value={text}
          onChange={(e) => setText(e.target.value)}
          maxLength={MAX_SEARCH}
          aria-label="Tìm học sinh"
          placeholder="Tìm tên hoặc mã học sinh"
          className={cn(FIELD, "w-auto min-w-0 flex-1 basis-52 max-sm:basis-full")}
        />
        <select
          aria-label="Loại học bổng"
          value={typeId}
          onChange={(e) => setUrlFilter({ typeId: e.target.value })}
          className={cn(FIELD, "w-auto min-w-0 max-sm:flex-1")}
        >
          <option value="">Mọi loại</option>
          {settings.data?.types.map((type) => (
            <option key={type._id} value={type._id}>
              {type.name}
            </option>
          ))}
        </select>
        <select
          aria-label="Trạng thái"
          value={status}
          onChange={(e) => setUrlFilter({ status: e.target.value })}
          className={cn(FIELD, "w-auto min-w-0 max-sm:flex-1")}
        >
          <option value="">Mọi trạng thái</option>
          {Object.entries(STATUSES).map(([value, label]) => (
            <option key={value} value={value}>
              {label}
            </option>
          ))}
        </select>
        <Button type="button" className="min-h-10 max-sm:w-full" onClick={() => setGranting(true)}>
          Cấp học bổng
        </Button>
      </div>

      <section aria-label="Danh sách học bổng" className="rounded-[20px] bg-white px-4 py-2 lg:px-5">
        <PagedList
          list={list}
          page={page}
          empty={isFiltered ? "Không có học sinh phù hợp." : "Chưa có học sinh nào được cấp học bổng."}
          container={(rows) => (
            <>
              <div
                aria-hidden
                className={cn("hidden border-b border-gray-200 py-2.5 text-xs font-bold text-gray-600", COLUMNS)}
              >
                <span>Học sinh</span>
                <span>Loại</span>
                <span>Mức giảm</span>
                <span>Từ kỳ, đến kỳ</span>
                <span>Trạng thái</span>
                <span className="w-20" />
              </div>
              <ul className="divide-y divide-gray-200">{rows}</ul>
            </>
          )}
        >
          {(item) => <Row key={item._id} item={item} onOpen={() => setOpenId(item._id)} />}
        </PagedList>
      </section>

      {granting && (
        <GrantDialog
          settings={settings}
          onClose={() => setGranting(false)}
          onDone={(outcome) => {
            setGranting(false);
            onDone(outcome);
          }}
        />
      )}
      {openId && (
        <ScholarshipDetailDialog
          key={openId}
          id={openId}
          onClose={() => setOpenId(null)}
          onDone={(outcome) => {
            setOpenId(null);
            onDone(outcome);
          }}
        />
      )}
    </div>
  );
}

function Totals({ version }: { version: number }) {
  const { data, error, retry } = useGet<ScholarshipSummary>("/scholarships/summary", {}, version);
  if (error) {
    return (
      <div role="alert" className="flex flex-wrap items-center gap-3 text-sm text-red-700">
        Chưa tải được các số tổng.
        <Button variant="outline" size="sm" className="min-h-10" onClick={retry}>
          Tải lại số tổng
        </Button>
      </div>
    );
  }
  const totals: [string, string | undefined][] = [
    ["Học sinh đang có học bổng", data?.activeCount.toLocaleString("vi-VN")],
    [data ? `Giảm trong kỳ ${periodText(data.period)}` : "Giảm trong kỳ này", data ? money(data.discountTotal) : undefined],
    ["Sắp hết hạn", data?.expiringCount.toLocaleString("vi-VN")],
  ];
  return (
    <dl className="flex flex-wrap gap-x-7 gap-y-3 text-sm text-gray-600">
      {totals.map(([label, value]) => (
        <div key={label}>
          <dt>{label}</dt>
          <dd className="text-xl font-bold text-gray-900">{value ?? "…"}</dd>
        </div>
      ))}
    </dl>
  );
}

function Row({ item, onOpen }: { item: Scholarship; onOpen: () => void }) {
  const { student, classes, type } = item;
  const { label, tone } = statusOf(item);
  return (
    <li className={cn("relative space-y-0.5 py-3 text-sm text-gray-900 lg:space-y-0", COLUMNS)}>
      <div className="min-w-0 max-lg:pr-20">
        <p className="wrap-break-word font-bold">{student.name}</p>
        <p className="wrap-break-word text-[13px] text-gray-600">
          {[student.studentCode, classes.join(", ") || "Chưa có lớp"].filter(Boolean).join(" · ")}
        </p>
      </div>
      <p className="wrap-break-word min-w-0">{type?.name ?? "Chưa ghi loại"}</p>
      <p>
        <span className="lg:hidden">Giảm </span>
        {levelText(item)}
      </p>
      <p>
        <span className="lg:hidden">Từ kỳ </span>
        {rangeText(item)}
      </p>
      <p className="max-lg:pt-1">
        <Pill tone={tone}>{label}</Pill>
      </p>
      <button
        type="button"
        onClick={onOpen}
        aria-label={`Chi tiết học bổng của ${student.name}`}
        className="min-h-10 w-20 rounded-lg text-sm font-semibold text-blue-700 underline underline-offset-2 hover:text-blue-800 focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 max-lg:absolute max-lg:right-0 max-lg:top-2"
      >
        Chi tiết
      </button>
    </li>
  );
}
