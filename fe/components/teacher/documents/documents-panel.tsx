"use client";

import { useState } from "react";
import { toast } from "react-toastify";
import { Download, FolderOpen, Globe, Lock, Trash2, Upload } from "lucide-react";
import { documentExt, FileTile } from "@/components/documents/file-tile";
import { OverviewLoading, StatStrip, Tag } from "@/components/overview/overview-ui";
import UploadDocumentDialog from "@/components/teacher/documents/upload-document-dialog";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { useConfirm } from "@/components/ui/confirm-dialog";
import { Icon, IconTile } from "@/components/ui/icon";
import { documentErrorMessage, openDocumentFile } from "@/lib/services/document-files";
import type { Class } from "@/lib/stores/classes-store";
import { useDocumentsStore, type Document } from "@/lib/stores/documents-store";
import { cn } from "@/lib/utils";

/** Màn Tài liệu của giáo viên. Danh sách do màn chính tải sẵn vào store. */
export default function DocumentsPanel({ classes }: { classes: Class[] }) {
  const { documents, isLoading, uploadDocument, deleteDocument, shareToCommunity, restrictToClass, markDownloaded } =
    useDocumentsStore();
  const confirm = useConfirm();
  const [downloadingId, setDownloadingId] = useState<string | null>(null);
  /** null: đang đóng. Có `file` khi thả tệp thẳng vào màn. */
  const [upload, setUpload] = useState<{ file?: File } | null>(null);
  const [isDragging, setIsDragging] = useState(false);

  // Tải tài liệu kèm header đăng nhập (không gắn token lên URL); server tự đếm lượt tải.
  const download = async (doc: Document) => {
    if (downloadingId) return;
    setDownloadingId(doc._id);
    try {
      await openDocumentFile(doc);
      markDownloaded(doc._id);
    } catch (error) {
      toast.error((error as Error).message);
    } finally {
      setDownloadingId(null);
    }
  };

  // Chia sẻ, giới hạn, xóa: chờ server trả lời rồi mới báo thành công.
  const run = async (action: () => Promise<unknown>, successText: string) => {
    try {
      await action();
      toast.success(successText);
    } catch (error) {
      toast.error(
        await documentErrorMessage(error, "Không thực hiện được, vui lòng thử lại", {
          forbidden: "Bạn không có quyền với tài liệu này",
          notFound: "Không tìm thấy tài liệu, hoặc bạn không có quyền sửa",
        }),
      );
    }
  };

  const remove = async (doc: Document) => {
    const confirmed = await confirm({
      title: `Xóa tài liệu "${doc.title}"?`,
      description: "Học sinh sẽ không xem và tải được tài liệu này nữa. Xóa rồi không khôi phục được.",
      confirmLabel: "Xóa tài liệu",
      danger: true,
    });
    if (confirmed) void run(() => deleteDocument(doc._id), "Đã xóa tài liệu!");
  };

  return (
    <div className="space-y-4">
      <div className="flex justify-end">
        <Button className="min-h-10" onClick={() => setUpload({})}>
          <Icon icon={Upload} flat className="mr-2" />
          Tải lên tài liệu mới
        </Button>
      </div>

      <StatStrip
        stats={[
          { label: "Tổng tài liệu", value: documents.length },
          { label: "Lượt tải xuống", value: documents.reduce((sum, doc) => sum + doc.downloadCount, 0) },
          {
            label: "Lớp được chia sẻ",
            value: new Set(documents.flatMap((doc) => doc.classIds.map(({ _id }) => _id))).size,
          },
          { label: "Chia sẻ cộng đồng", value: documents.filter((doc) => doc.visibility === "community").length },
        ]}
      />

      <Card className="overflow-hidden">
        {isLoading ? (
          <OverviewLoading>Đang tải tài liệu...</OverviewLoading>
        ) : documents.length === 0 ? (
          <div className="flex flex-col items-center gap-2 px-4 py-10 text-center text-sm text-gray-600">
            <IconTile icon={FolderOpen} />
            Chưa có tài liệu nào. Hãy tải lên tài liệu đầu tiên!
          </div>
        ) : (
          <ul className="divide-y divide-gray-200">
            {documents.map((doc) => (
              <li key={doc._id} className="flex flex-wrap items-center gap-3 px-4 py-3">
                <FileTile ext={documentExt(doc)} />
                <div className="min-w-0 flex-1 basis-52">
                  <p className="wrap-break-word font-bold text-gray-900">{doc.title}</p>
                  <p className="wrap-break-word text-[13px] text-gray-600">
                    {[
                      documentExt(doc).toUpperCase() || "FILE",
                      doc.classIds.map(({ name }) => name).join(", ") || "Tất cả lớp",
                      new Date(doc.createdAt).toLocaleDateString("vi-VN"),
                      `${doc.downloadCount} lượt tải`,
                    ].join(" · ")}
                  </p>
                  {doc.visibility === "community" && (
                    <p className="mt-1 flex">
                      <Tag tone="violet">Cộng đồng</Tag>
                    </p>
                  )}
                </div>
                <div className="flex flex-wrap gap-2">
                  <Button
                    variant="outline"
                    size="sm"
                    className="min-h-10 lg:min-h-9"
                    aria-label={`${downloadingId === doc._id ? "Đang tải" : "Tải"} ${doc.title}`}
                    disabled={downloadingId === doc._id}
                    onClick={() => download(doc)}
                  >
                    <Icon icon={Download} flat className="mr-1.5 h-4 w-4" />
                    {downloadingId === doc._id ? "Đang tải..." : "Tải"}
                  </Button>
                  {doc.visibility === "class" ? (
                    <Button
                      variant="outline"
                      size="sm"
                      className="min-h-10 lg:min-h-9"
                      aria-label={`Chia sẻ ${doc.title} ra cộng đồng`}
                      onClick={() => run(() => shareToCommunity(doc._id), "Đã chia sẻ ra cộng đồng!")}
                    >
                      <Icon icon={Globe} className="mr-1.5 h-4 w-4" />
                      Chia sẻ
                    </Button>
                  ) : (
                    <Button
                      variant="outline"
                      size="sm"
                      className="min-h-10 lg:min-h-9"
                      aria-label={`Giới hạn ${doc.title} chỉ trong lớp`}
                      onClick={() => run(() => restrictToClass(doc._id), "Đã giới hạn chỉ lớp học!")}
                    >
                      <Icon icon={Lock} className="mr-1.5 h-4 w-4" />
                      Giới hạn
                    </Button>
                  )}
                  <Button
                    variant="outline"
                    size="sm"
                    className="min-h-10 text-red-600 hover:bg-red-50 lg:min-h-9"
                    aria-label={`Xóa ${doc.title}`}
                    onClick={() => remove(doc)}
                  >
                    <Icon icon={Trash2} className="mr-1.5 h-4 w-4" />
                    Xóa
                  </Button>
                </div>
              </li>
            ))}
          </ul>
        )}
      </Card>

      <button
        type="button"
        className={cn(
          "flex w-full flex-col items-center gap-1 rounded-[20px] border-2 border-dashed px-4 py-8 text-center text-sm text-gray-600 transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-500",
          isDragging ? "border-blue-500 bg-blue-50" : "border-gray-300 bg-white hover:bg-gray-50",
        )}
        onClick={() => setUpload({})}
        onDragOver={(e) => {
          e.preventDefault();
          setIsDragging(true);
        }}
        onDragLeave={() => setIsDragging(false)}
        onDrop={(e) => {
          e.preventDefault();
          setIsDragging(false);
          const file = e.dataTransfer.files[0];
          if (file) setUpload({ file });
        }}
      >
        <IconTile icon={Upload} flat className="mb-1" />
        <span className="font-bold text-gray-900">Kéo thả tài liệu vào đây</span>
        <span>hoặc bấm để chọn file từ máy tính</span>
        <span className="text-[13px]">Hỗ trợ: PDF, DOCX, PPTX, XLSX (tối đa 50 MB)</span>
      </button>

      {upload && (
        <UploadDocumentDialog
          classes={classes}
          initialFile={upload.file}
          onClose={() => setUpload(null)}
          onUpload={async (file, data) => {
            try {
              await uploadDocument(file, data);
              toast.success("Tải lên tài liệu thành công!");
              setUpload(null);
            } catch (error) {
              toast.error(await documentErrorMessage(error, "Lỗi khi tải lên tài liệu"));
            }
          }}
        />
      )}
    </div>
  );
}
