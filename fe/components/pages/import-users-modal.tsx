"use client";
import { useState, useRef } from "react";
import { Card } from "@/components/ui/card";
import {
  CircleCheck,
  Download,
  FileUp,
  FolderOpen,
  GraduationCap,
  UserRound,
  UsersRound,
  type LucideIcon,
} from "lucide-react";
import { Icon } from "@/components/ui/icon";
import { ModalHeader } from "@/components/ui/modal-header";
import { Button } from "@/components/ui/button";
import {
  IMPORT_FILE_PASSWORD_WARNING,
  TEMP_PASSWORD_WARNING,
} from "@/components/pages/temp-password-notice";
import { decimal } from "@/lib/decimal";

type UserRole = "student" | "teacher" | "parent";

const ROLE_ICON: Record<UserRole, LucideIcon> = {
  student: GraduationCap,
  teacher: UserRound,
  parent: UsersRound,
};

interface ImportResult {
  success: boolean;
  row: number;
  email?: string;
  name?: string;
  error?: string;
  tempPassword?: string;
}

interface ImportResponse {
  total: number;
  successful: number;
  failed: number;
  results: ImportResult[];
}

interface Branch {
  _id: string;
  name: string;
}

interface ImportUsersModalProps {
  isOpen: boolean;
  onClose: () => void;
  branches: Branch[];
  onImport: (
    file: File,
    role: UserRole,
    branchId: string
  ) => Promise<ImportResponse>;
  onDownloadTemplate: (role: UserRole) => void;
}

/**
 * BE chỉ đọc được file .xlsx (kiểm cả nội dung file). File .xls/.csv bị từ chối với mã
 * IMPORT_FILE_CONTENT_MISMATCH / IMPORT_FILE_CSV_UNSUPPORTED, nên chặn ngay khi chọn file.
 */
const IMPORT_FILE_HINT =
  "Hỗ trợ: .xlsx (tối đa 5MB). File .xls hoặc .csv: mở bằng Excel rồi lưu lại dạng .xlsx.";
const IMPORT_FILE_ONLY_XLSX =
  "Chỉ nhận file .xlsx. File .xls hoặc .csv: mở bằng Excel rồi lưu lại dạng .xlsx.";

const roleLabels: Record<UserRole, string> = {
  student: "Học sinh",
  teacher: "Giáo viên",
  parent: "Phụ huynh",
};

export default function ImportUsersModal({
  isOpen,
  onClose,
  branches,
  onImport,
  onDownloadTemplate,
}: ImportUsersModalProps) {
  const [selectedRole, setSelectedRole] = useState<UserRole>("student");
  const [selectedBranch, setSelectedBranch] = useState<string>("");
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [isLoading, setIsLoading] = useState(false);
  const [importResult, setImportResult] = useState<ImportResponse | null>(null);
  const [error, setError] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  if (!isOpen) return null;

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) {
      if (!/\.xlsx$/i.test(file.name)) {
        setError(IMPORT_FILE_ONLY_XLSX);
        setSelectedFile(null);
        e.target.value = "";
        return;
      }
      setSelectedFile(file);
      setError(null);
      setImportResult(null);
    }
  };

  const handleImport = async () => {
    if (!selectedFile) {
      setError("Vui lòng chọn file");
      return;
    }
    if (!selectedBranch) {
      setError("Vui lòng chọn cơ sở");
      return;
    }

    setIsLoading(true);
    setError(null);

    try {
      const result = await onImport(selectedFile, selectedRole, selectedBranch);
      setImportResult(result);
    } catch (err: unknown) {
      setError(
        (err instanceof Error && err.message) || "Không nhập được file, vui lòng thử lại",
      );
    } finally {
      setIsLoading(false);
    }
  };

  const handleClose = () => {
    setSelectedFile(null);
    setImportResult(null);
    setError(null);
    setSelectedRole("student");
    setSelectedBranch("");
    onClose();
  };

  const handleDownloadResults = () => {
    if (!importResult) return;

    // Tạo CSV content từ kết quả
    const headers = [
      "Dòng",
      "Họ tên",
      "Email",
      "Trạng thái",
      "Mật khẩu tạm",
      "Lỗi",
    ];
    const rows = importResult.results.map((r) => [
      r.row,
      r.name || "",
      r.email || "",
      r.success ? "Thành công" : "Thất bại",
      r.tempPassword || "",
      r.error || "",
    ]);

    // Escape dấu " và chặn công thức khi mở bằng Excel (ô bắt đầu bằng = + - @).
    const csvCell = (cell: unknown) => {
      let text = String(cell ?? "");
      if (/^[=+\-@\t\r]/.test(text)) text = `'${text}`;
      return `"${text.replace(/"/g, '""')}"`;
    };
    const csvContent = [
      headers.join(","),
      ...rows.map((row) => row.map(csvCell).join(",")),
    ].join("\n");

    const blob = new Blob(["\ufeff" + csvContent], {
      type: "text/csv;charset=utf-8",
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `ket_qua_import_${selectedRole}_${Date.now()}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-50 p-4">
      <Card className="w-full max-w-2xl p-6 max-h-[90vh] overflow-y-auto">
        <div className="mb-6">
          <ModalHeader icon={FileUp} title="Nhập người dùng từ Excel" onClose={handleClose} />
        </div>

        {!importResult ? (
          <>
            {/* Step 1: Chọn loại người dùng */}
            <div className="space-y-4 mb-6">
              <div>
                <label className="block text-sm font-medium text-gray-700 mb-2">
                  1. Chọn loại người dùng
                </label>
                <div className="flex gap-2">
                  {(["student", "teacher", "parent"] as UserRole[]).map(
                    (role) => (
                      <button
                        key={role}
                        onClick={() => setSelectedRole(role)}
                        aria-pressed={selectedRole === role}
                        className={`flex min-h-10 flex-1 flex-col items-center justify-center gap-x-2 rounded-lg border-2 px-2 py-2 text-sm font-semibold transition-colors sm:flex-row ${
                          selectedRole === role
                            ? "border-blue-500 bg-blue-50 text-blue-700"
                            : "border-gray-200 hover:border-gray-300"
                        }`}
                      >
                        <Icon icon={ROLE_ICON[role]} />
                        {roleLabels[role]}
                      </button>
                    )
                  )}
                </div>
              </div>

              {/* Step 2: Chọn cơ sở */}
              <div>
                <label className="block text-sm font-medium text-gray-700 mb-2">
                  2. Chọn cơ sở
                </label>
                <select
                  aria-label="Chọn cơ sở"
                  value={selectedBranch}
                  onChange={(e) => setSelectedBranch(e.target.value)}
                  className="w-full rounded-lg border border-gray-300 px-3 py-2"
                >
                  <option value="">-- Chọn cơ sở --</option>
                  {branches.map((branch) => (
                    <option key={branch._id} value={branch._id}>
                      {branch.name}
                    </option>
                  ))}
                </select>
              </div>

              {/* Step 3: Tải template */}
              <div>
                <label className="block text-sm font-medium text-gray-700 mb-2">
                  3. Tải file mẫu
                </label>
                <Button
                  variant="outline"
                  onClick={() => onDownloadTemplate(selectedRole)}
                  className="w-full"
                >
                  <Download className="h-4 w-4" aria-hidden /> Tải file mẫu {roleLabels[selectedRole]}
                </Button>
                <p className="text-xs text-gray-500 mt-1">
                  Tải file mẫu, điền thông tin rồi chọn lại ở bước 4
                </p>
              </div>

              {/* Step 4: Upload file */}
              <div>
                <label className="block text-sm font-medium text-gray-700 mb-2">
                  4. Chọn file đã điền
                </label>
                <div
                  onClick={() => fileInputRef.current?.click()}
                  className={`border-2 border-dashed rounded-lg p-6 text-center cursor-pointer transition-all ${
                    selectedFile
                      ? "border-green-400 bg-green-50"
                      : "border-gray-300 hover:border-blue-400"
                  }`}
                >
                  <input
                    ref={fileInputRef}
                    type="file"
                    accept=".xlsx"
                    onChange={handleFileChange}
                    className="hidden"
                  />
                  {selectedFile ? (
                    <div className="text-green-700">
                      <CircleCheck className="mx-auto h-8 w-8" aria-hidden />
                      <p className="font-medium mt-2">{selectedFile.name}</p>
                      <p className="text-sm text-gray-500">
                        {decimal(selectedFile.size / 1024)} KB
                      </p>
                    </div>
                  ) : (
                    <div className="text-gray-500">
                      <FolderOpen className="mx-auto h-8 w-8" aria-hidden />
                      <p className="mt-2">
                        Bấm để chọn file hoặc kéo thả vào đây
                      </p>
                      <p className="text-sm">
                        {IMPORT_FILE_HINT}
                      </p>
                    </div>
                  )}
                </div>
              </div>
            </div>

            {/* Error message */}
            {error && (
              <div className="mb-4 p-3 bg-red-50 border border-red-200 rounded-lg text-red-600 text-sm">
                {error}
              </div>
            )}

            {/* Actions */}
            <div className="flex gap-3">
              <Button
                variant="outline"
                className="flex-1"
                onClick={handleClose}
              >
                Hủy
              </Button>
              <Button
                className="flex-1 bg-blue-600 hover:bg-blue-700"
                onClick={handleImport}
                disabled={!selectedFile || !selectedBranch || isLoading}
              >
                {isLoading ? "Đang nhập..." : "Nhập người dùng"}
              </Button>
            </div>
          </>
        ) : (
          /* Import Result */
          <div className="space-y-4">
            {/* Summary */}
            <div className="grid grid-cols-3 gap-4">
              <div className="bg-blue-50 rounded-lg p-4 text-center">
                <p className="text-2xl font-bold text-blue-600">
                  {importResult.total}
                </p>
                <p className="text-sm text-gray-600">Tổng số</p>
              </div>
              <div className="bg-green-50 rounded-lg p-4 text-center">
                <p className="text-2xl font-bold text-green-600">
                  {importResult.successful}
                </p>
                <p className="text-sm text-gray-600">Thành công</p>
              </div>
              <div className="bg-red-50 rounded-lg p-4 text-center">
                <p className="text-2xl font-bold text-red-600">
                  {importResult.failed}
                </p>
                <p className="text-sm text-gray-600">Thất bại</p>
              </div>
            </div>

            {/* Results table */}
            <div className="border rounded-lg overflow-hidden">
              <div className="max-h-64 overflow-auto" tabIndex={0} role="region" aria-label="Kết quả từng dòng">
                <table className="w-full text-sm">
                  <thead className="bg-gray-50 sticky top-0">
                    <tr>
                      <th className="px-3 py-2 text-left">Dòng</th>
                      <th className="px-3 py-2 text-left">Họ tên</th>
                      <th className="px-3 py-2 text-left">Email</th>
                      <th className="px-3 py-2 text-left">Trạng thái</th>
                      <th className="px-3 py-2 text-left">Ghi chú</th>
                    </tr>
                  </thead>
                  <tbody>
                    {importResult.results.map((result, idx) => (
                      <tr
                        key={idx}
                        className={result.success ? "bg-green-50" : "bg-red-50"}
                      >
                        <td className="px-3 py-2">{result.row}</td>
                        <td className="px-3 py-2">{result.name}</td>
                        <td className="px-3 py-2">{result.email}</td>
                        <td className="px-3 py-2">
                          {result.success ? (
                            <span className="font-semibold text-green-700">OK</span>
                          ) : (
                            <span className="font-semibold text-red-700">Lỗi</span>
                          )}
                        </td>
                        <td className="px-3 py-2 text-xs">
                          {result.success ? (
                            <span className="text-gray-500">
                              MK:{" "}
                              <code className="bg-gray-100 px-1">
                                {result.tempPassword}
                              </code>
                            </span>
                          ) : (
                            <span className="text-red-600">{result.error}</span>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>

            {/* SEC-03 (3.1): mật khẩu tạm chỉ có trong kết quả này */}
            {importResult.successful > 0 && (
              <div className="p-3 bg-amber-50 border border-amber-200 rounded-lg text-amber-800 text-sm space-y-1">
                <p>{TEMP_PASSWORD_WARNING}</p>
                <p className="font-medium">{IMPORT_FILE_PASSWORD_WARNING}</p>
              </div>
            )}

            {/* Actions */}
            <div className="flex gap-3">
              <Button
                variant="outline"
                className="flex-1"
                onClick={handleDownloadResults}
              >
                <Download className="h-4 w-4" aria-hidden /> Tải kết quả (CSV)
              </Button>
              <Button
                className="flex-1 bg-blue-600 hover:bg-blue-700"
                onClick={handleClose}
              >
                Đóng
              </Button>
            </div>
          </div>
        )}
      </Card>
    </div>
  );
}
