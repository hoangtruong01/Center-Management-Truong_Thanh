"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { flushSync } from "react-dom";
import { TriangleAlert } from "lucide-react";
import { FILTER_SELECT } from "@/components/admin/filters";
import { OverviewLoading } from "@/components/overview/overview-ui";
import { Button } from "@/components/ui/button";
import { useConfirm } from "@/components/ui/confirm-dialog";
import { InlineIcon } from "@/components/ui/icon";
import RejectDialog from "@/components/ui/reject-dialog";
import { notify } from "@/lib/notify";
import { focusOn, removeRows } from "@/lib/remove-row";
import {
  useClassesStore,
  type ClassTransferRequest,
} from "@/lib/stores/classes-store";
import { formatDateTime } from "@/lib/date";

type LogAction = NonNullable<NonNullable<ClassTransferRequest["metadata"]>["auditLogs"]>[number]["action"];

const LOG_LABEL: Record<LogAction, string> = {
  requested: "Gửi yêu cầu",
  approved: "Đã duyệt",
  rejected: "Đã từ chối",
  executed: "Đã chuyển lớp",
};

interface ClassTransferRequestsPanelProps {
  onAfterDecision?: () => Promise<void> | void;
  onRequestsLoaded?: (requests: ClassTransferRequest[]) => void;
}

export default function ClassTransferRequestsPanel({
  onAfterDecision,
  onRequestsLoaded,
}: ClassTransferRequestsPanelProps) {
  const {
    fetchClassTransferRequests,
    approveClassTransferRequest,
    rejectClassTransferRequest,
    bulkApproveClassTransferRequests,
    bulkRejectClassTransferRequests,
    isLoading,
  } = useClassesStore();

  const [requests, setRequests] = useState<ClassTransferRequest[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [rejectingId, setRejectingId] = useState<string | null>(null);
  const [rejectReason, setRejectReason] = useState("");
  const [statusFilter, setStatusFilter] = useState<
    "all" | "pending" | "approved" | "rejected"
  >("pending");
  const [searchQuery, setSearchQuery] = useState("");
  const [pageSize, setPageSize] = useState<10 | 20 | 50>(10);
  const [currentPage, setCurrentPage] = useState(1);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [isBulkRejecting, setIsBulkRejecting] = useState(false);
  const listRef = useRef<HTMLDivElement>(null);
  const confirm = useConfirm();

  const filteredRequests = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return requests.filter((item) => {
      if (statusFilter !== "all" && item.status !== statusFilter) {
        return false;
      }

      if (!q) return true;

      const studentName = item.metadata?.studentName?.toLowerCase() || "";
      const fromClass = item.metadata?.fromClassName?.toLowerCase() || "";
      const toClass = item.metadata?.toClassName?.toLowerCase() || "";

      return (
        studentName.includes(q) || fromClass.includes(q) || toClass.includes(q)
      );
    });
  }, [requests, searchQuery, statusFilter]);

  const prioritizedRequests = useMemo(() => {
    const SLA_HOURS = 24;
    return [...filteredRequests].sort((a, b) => {
      const aPending = a.status === "pending";
      const bPending = b.status === "pending";

      if (aPending !== bPending) {
        return aPending ? -1 : 1;
      }

      if (aPending && bPending) {
        const aCreated = new Date(
          a.createdAt || a.metadata?.requestedAt || 0,
        ).getTime();
        const bCreated = new Date(
          b.createdAt || b.metadata?.requestedAt || 0,
        ).getTime();
        const aDeadline = aCreated + SLA_HOURS * 60 * 60 * 1000;
        const bDeadline = bCreated + SLA_HOURS * 60 * 60 * 1000;
        const aOverdue = Date.now() > aDeadline;
        const bOverdue = Date.now() > bDeadline;

        if (aOverdue !== bOverdue) {
          return aOverdue ? -1 : 1;
        }

        return aCreated - bCreated;
      }

      const aUpdated = new Date(a.updatedAt || a.createdAt || 0).getTime();
      const bUpdated = new Date(b.updatedAt || b.createdAt || 0).getTime();
      return bUpdated - aUpdated;
    });
  }, [filteredRequests]);

  const paginated = useMemo(() => {
    const totalPages = Math.max(
      1,
      Math.ceil(prioritizedRequests.length / pageSize),
    );
    const safePage = Math.min(currentPage, totalPages);
    const start = (safePage - 1) * pageSize;
    const items = prioritizedRequests.slice(start, start + pageSize);

    return {
      items,
      totalPages,
      page: safePage,
      total: prioritizedRequests.length,
      start: prioritizedRequests.length === 0 ? 0 : start + 1,
      end: Math.min(start + pageSize, prioritizedRequests.length),
    };
  }, [prioritizedRequests, currentPage, pageSize]);

  /** `quiet`: vừa xử lý xong, giữ danh sách trên màn trong lúc tải lại. */
  const reload = async (quiet = false) => {
    if (!quiet) setLoading(true);
    setError(null);
    try {
      const data = await fetchClassTransferRequests();
      setRequests(data);
      onRequestsLoaded?.(data);
      return data;
    } catch (err: unknown) {
      setError(
        (err as Error).message || "Không tải được danh sách yêu cầu chuyển lớp",
      );
      return requests;
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    reload();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    setCurrentPage(1);
    setSelectedIds([]);
  }, [statusFilter, searchQuery, pageSize]);

  useEffect(() => {
    if (currentPage > paginated.totalPages) {
      setCurrentPage(paginated.totalPages);
    }
  }, [currentPage, paginated.totalPages]);

  /** Các yêu cầu đã có kết quả trượt khỏi hàng chờ, rồi đọc lại danh sách. */
  const closeRequests = async (ids: string[]) => {
    const rows = [...(listRef.current?.querySelectorAll<HTMLElement>("[data-transfer]") ?? [])];
    const closing = rows.filter((row) => ids.includes(row.dataset.transfer ?? ""));
    if (statusFilter === "pending") {
      await removeRows(
        closing,
        () => {
          setRequests((list) => list.filter((r) => !ids.includes(r._id)));
          setSelectedIds((list) => list.filter((id) => !ids.includes(id)));
        },
        { rest: () => listRef.current },
      );
      return reload(true);
    }
    const latest = await reload(true);
    if (document.activeElement === document.body) focusOn(closing[0]);
    return latest;
  };

  const handleApprove = async ({ _id, metadata }: ClassTransferRequest) => {
    const confirmed = await confirm({
      title: `Chuyển lớp cho ${metadata?.studentName || "học sinh này"}?`,
      description: `${metadata?.fromClassName || "Lớp nguồn"} → ${metadata?.toClassName || "Lớp đích"}`,
      confirmLabel: "Duyệt chuyển lớp",
    });
    if (!confirmed) return;

    try {
      await approveClassTransferRequest(_id);
      notify.success(`Đã duyệt chuyển lớp cho ${metadata?.studentName || "học sinh"}`);
      await closeRequests([_id]);
      await onAfterDecision?.();
    } catch (err: unknown) {
      setError((err as Error).message || "Có lỗi khi duyệt yêu cầu");
    }
  };

  const handleReject = async ({ _id, metadata }: ClassTransferRequest) => {
    try {
      await rejectClassTransferRequest(_id, rejectReason || undefined);
      notify.success(`Đã từ chối chuyển lớp của ${metadata?.studentName || "học sinh"}`);
      // Thu ô lý do trước, để đo đúng chiều cao dòng sắp trượt ra.
      flushSync(() => {
        setRejectingId(null);
        setRejectReason("");
      });
      await closeRequests([_id]);
      await onAfterDecision?.();
    } catch (err: unknown) {
      setError((err as Error).message || "Có lỗi khi từ chối yêu cầu");
    }
  };

  const pendingIdsOnPage = useMemo(
    () =>
      paginated.items.filter((r) => r.status === "pending").map((r) => r._id),
    [paginated.items],
  );

  const allPendingOnPageSelected =
    pendingIdsOnPage.length > 0 &&
    pendingIdsOnPage.every((id) => selectedIds.includes(id));

  const toggleSelectAllPendingOnPage = () => {
    if (allPendingOnPageSelected) {
      setSelectedIds((prev) =>
        prev.filter((id) => !pendingIdsOnPage.includes(id)),
      );
      return;
    }

    setSelectedIds((prev) =>
      Array.from(new Set([...prev, ...pendingIdsOnPage])),
    );
  };

  const toggleSelectOne = (id: string) => {
    setSelectedIds((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id],
    );
  };

  /** Sau khi xử lý hàng loạt: báo số đã xong, các dòng đó trượt ra, dòng lỗi ở lại. */
  const closeBulk = async (
    action: "duyệt" | "từ chối",
    result: Awaited<ReturnType<typeof bulkApproveClassTransferRequests>>,
  ) => {
    const failedIds = result.failures.map((item) => item.requestId);
    const closed = selectedIds.filter((id) => !failedIds.includes(id));
    if (closed.length > 0) notify.success(`Đã ${action} ${closed.length} yêu cầu chuyển lớp`);
    showBulkFailures(action, result, await closeRequests(closed));
  };

  /** Gọi sau reload(): reload xoá thông báo lỗi đang hiện. Yêu cầu lỗi còn chờ duyệt thì vẫn được chọn. */
  const showBulkFailures = (
    action: string,
    result: Awaited<ReturnType<typeof bulkApproveClassTransferRequests>>,
    latest: ClassTransferRequest[],
  ) => {
    const failedIds = new Set(result.failures.map((item) => item.requestId));
    setSelectedIds(
      latest
        .filter((item) => item.status === "pending" && failedIds.has(item._id))
        .map((item) => item._id),
    );
    if (result.failed === 0) return;
    const details = result.failures.map(({ requestId, error: reason }) => {
      const request = requests.find((item) => item._id === requestId);
      return `${request?.metadata?.studentName || "Học sinh"}: ${reason}`;
    });
    setError(
      [
        `Có ${result.failed}/${result.total} yêu cầu ${action} thất bại.`,
        ...details,
      ].join("\n"),
    );
  };

  const handleBulkApprove = async () => {
    if (selectedIds.length === 0) return;
    const confirmed = await confirm({
      title: `Duyệt ${selectedIds.length} yêu cầu chuyển lớp?`,
      description: "Các học sinh đã chọn sẽ được chuyển sang lớp mới.",
      confirmLabel: `Duyệt ${selectedIds.length} yêu cầu`,
    });
    if (!confirmed) return;

    try {
      const result = await bulkApproveClassTransferRequests(selectedIds);
      await closeBulk("duyệt", result);
      await onAfterDecision?.();
    } catch (err: unknown) {
      setError((err as Error).message || "Có lỗi khi duyệt hàng loạt");
    }
  };

  const handleBulkReject = async (reason?: string) => {
    setIsBulkRejecting(false);
    try {
      const result = await bulkRejectClassTransferRequests(selectedIds, reason);
      await closeBulk("từ chối", result);
      await onAfterDecision?.();
    } catch (err: unknown) {
      setError((err as Error).message || "Có lỗi khi từ chối hàng loạt");
    }
  };

  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between gap-2">
        <div>
          <p className="text-[17px] font-extrabold text-gray-900">
            Duyệt yêu cầu chuyển lớp
          </p>
          <p className="text-[13px] text-gray-600">
            Admin cần duyệt trước khi hệ thống chuyển học sinh sang lớp mới.
          </p>
        </div>
        <Button
          size="sm"
          variant="outline"
          onClick={() => reload()}
          disabled={loading || isLoading}
          className="min-h-10 shrink-0"
        >
          Làm mới
        </Button>
      </div>

      <div className="flex flex-col gap-2 md:flex-row md:items-center">
        <select
          aria-label="Lọc theo trạng thái"
          value={statusFilter}
          onChange={(e) =>
            setStatusFilter(
              e.target.value as "all" | "pending" | "approved" | "rejected",
            )
          }
          className={FILTER_SELECT}
        >
          <option value="pending">Chờ duyệt</option>
          <option value="approved">Đã duyệt</option>
          <option value="rejected">Đã từ chối</option>
          <option value="all">Tất cả</option>
        </select>

        <input
          value={searchQuery}
          onChange={(e) => setSearchQuery(e.target.value)}
          className="min-h-10 flex-1 rounded-lg border border-gray-300 bg-white px-3 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
          aria-label="Tìm theo học sinh hoặc lớp"
          placeholder="Tìm theo học sinh hoặc lớp"
        />

        <select
          aria-label="Số dòng mỗi trang"
          value={pageSize}
          onChange={(e) => setPageSize(Number(e.target.value) as 10 | 20 | 50)}
          className={FILTER_SELECT}
        >
          <option value={10}>10 / trang</option>
          <option value={20}>20 / trang</option>
          <option value={50}>50 / trang</option>
        </select>
      </div>

      <div className="rounded-lg border border-gray-200 bg-white px-3 py-2 text-xs text-gray-700">
        Tổng yêu cầu phù hợp: <strong>{paginated.total}</strong>
        {paginated.total > 0 && (
          <span>
            {" "}
            • Đang hiển thị <strong>{paginated.start}</strong>-
            <strong>{paginated.end}</strong>
          </span>
        )}
        {paginated.total > 80 && (
          <span className="ml-2 text-amber-700">
            <InlineIcon icon={TriangleAlert} />
            Số lượng lớn, nên giữ bộ lọc “Chờ duyệt” và xử lý theo trang.
          </span>
        )}
      </div>

      {pendingIdsOnPage.length > 0 && (
        <div className="rounded-lg border border-gray-200 bg-white px-3 py-2 flex flex-col gap-2 md:flex-row md:items-center md:justify-between">
          <label className="text-xs text-gray-700 flex items-center gap-2">
            <input
              type="checkbox"
              checked={allPendingOnPageSelected}
              onChange={toggleSelectAllPendingOnPage}
            />
            Chọn tất cả yêu cầu chờ duyệt trong trang ({pendingIdsOnPage.length}
            )
          </label>
          <div className="flex items-center gap-2">
            <Button
              size="sm"
              onClick={handleBulkApprove}
              disabled={selectedIds.length === 0 || isLoading}
            >
              Duyệt đã chọn ({selectedIds.length})
            </Button>
            <Button
              size="sm"
              variant="outline"
              onClick={() => setIsBulkRejecting(true)}
              disabled={selectedIds.length === 0 || isLoading}
              className="border-red-300 text-red-700 hover:bg-red-50"
            >
              Từ chối đã chọn
            </Button>
          </div>
        </div>
      )}

      {error && (
        <div role="alert" className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700 whitespace-pre-line">
          {error}
        </div>
      )}

      <div ref={listRef} className="overflow-x-clip outline-none [overflow-clip-margin:4px]">
      {loading ? (
        <OverviewLoading>Đang tải yêu cầu...</OverviewLoading>
      ) : prioritizedRequests.length === 0 ? (
        <div className="text-sm text-gray-600">
          {statusFilter === "pending" && !searchQuery.trim() && !error
            ? "Đã xử lý hết yêu cầu chuyển lớp."
            : "Không có yêu cầu phù hợp với bộ lọc hiện tại."}
        </div>
      ) : (
        <div className="space-y-2">
          {paginated.items.map((request) => (
            <div
              key={request._id}
              data-transfer={request._id}
              className="rounded-xl border border-gray-200 bg-white px-3 py-3 outline-none focus-visible:ring-2 focus-visible:ring-blue-500"
            >
              <div className="flex flex-col gap-2 md:flex-row md:items-center md:justify-between">
                <div className="text-sm text-gray-800">
                  {request.status === "pending" && (
                    <label className="inline-flex items-center gap-2 text-xs text-gray-600 mb-1">
                      <input
                        type="checkbox"
                        checked={selectedIds.includes(request._id)}
                        onChange={() => toggleSelectOne(request._id)}
                      />
                      Chọn xử lý hàng loạt
                    </label>
                  )}
                  <p className="font-semibold">
                    {request.metadata?.studentName || "Học sinh"}
                  </p>
                  <p>
                    {request.metadata?.fromClassName || "Lớp nguồn"} →{" "}
                    {request.metadata?.toClassName || "Lớp đích"}
                  </p>
                  <p className="text-xs text-gray-700 mt-1">
                    Trạng thái:{" "}
                    {request.status === "pending"
                      ? "Chờ duyệt"
                      : request.status === "approved"
                        ? "Đã duyệt"
                        : "Đã từ chối"}
                  </p>
                  {request.metadata?.reason && (
                    <p className="text-xs text-gray-500 mt-1">
                      Lý do: {request.metadata.reason}
                    </p>
                  )}
                  {request.status === "pending" && (
                    <p className="text-xs mt-1 text-amber-700">
                      Yêu cầu chờ lâu nhất được xếp lên đầu.
                    </p>
                  )}
                  {request.metadata?.rejectReason && (
                    <p className="text-xs text-red-600 mt-1">
                      Lý do từ chối: {request.metadata.rejectReason}
                    </p>
                  )}
                </div>

                {request.status === "pending" && (
                  <div className="flex items-center gap-2">
                    <Button
                      size="sm"
                      onClick={() => handleApprove(request)}
                      disabled={isLoading}
                    >
                      Duyệt
                    </Button>
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={() => {
                        setRejectingId(request._id);
                        setRejectReason("");
                      }}
                      disabled={isLoading}
                      className="border-red-300 text-red-700 hover:bg-red-50"
                    >
                      Từ chối
                    </Button>
                  </div>
                )}
              </div>

              {request.metadata?.auditLogs &&
                request.metadata.auditLogs.length > 0 && (
                  <div className="mt-3 rounded-lg border border-gray-200 bg-gray-50 p-2">
                    <p className="text-xs font-semibold text-gray-700 mb-1">
                      Lịch sử xử lý
                    </p>
                    <div className="space-y-1">
                      {request.metadata.auditLogs.map((log, idx) => (
                        <p
                          key={`${request._id}-${idx}`}
                          className="text-xs text-gray-600"
                        >
                          • {formatDateTime(log.at)}:{" "}
                          {LOG_LABEL[log.action] ?? "Cập nhật"}
                          {log.note ? ` - ${log.note}` : ""}
                        </p>
                      ))}
                    </div>
                  </div>
                )}

              {request.status === "pending" && rejectingId === request._id && (
                <div className="mt-3 space-y-2">
                  <textarea
                    rows={2}
                    value={rejectReason}
                    onChange={(e) => setRejectReason(e.target.value)}
                    className="w-full rounded-lg border border-gray-200 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-red-500"
                    placeholder="Nhập lý do từ chối (tuỳ chọn)"
                  />
                  <div className="flex justify-end gap-2">
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={() => {
                        setRejectingId(null);
                        setRejectReason("");
                      }}
                    >
                      Hủy
                    </Button>
                    <Button
                      size="sm"
                      disabled={isLoading}
                      onClick={() => handleReject(request)}
                      className="bg-red-600 hover:bg-red-700"
                    >
                      Xác nhận từ chối
                    </Button>
                  </div>
                </div>
              )}
            </div>
          ))}

          {paginated.totalPages > 1 && (
            <div className="flex items-center justify-between rounded-lg border border-gray-200 bg-white px-3 py-2">
              <p className="text-xs text-gray-600">
                Trang <strong>{paginated.page}</strong> /{" "}
                <strong>{paginated.totalPages}</strong>
              </p>
              <div className="flex items-center gap-2">
                <Button
                  size="sm"
                  variant="outline"
                  disabled={paginated.page <= 1}
                  onClick={() => setCurrentPage((p) => Math.max(1, p - 1))}
                >
                  Trước
                </Button>
                <Button
                  size="sm"
                  variant="outline"
                  disabled={paginated.page >= paginated.totalPages}
                  onClick={() =>
                    setCurrentPage((p) => Math.min(paginated.totalPages, p + 1))
                  }
                >
                  Sau
                </Button>
              </div>
            </div>
          )}
        </div>
      )}
      </div>

      {isBulkRejecting && (
        <RejectDialog
          title={`Từ chối ${selectedIds.length} yêu cầu chuyển lớp?`}
          confirmLabel={`Từ chối ${selectedIds.length} yêu cầu`}
          onClose={() => setIsBulkRejecting(false)}
          onReject={handleBulkReject}
        />
      )}
    </div>
  );
}
