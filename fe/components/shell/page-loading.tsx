import { Loader2 } from "lucide-react";

export default function PageLoading() {
  return (
    <div role="status" className="grid min-h-dvh place-items-center bg-gray-50">
      <Loader2 className="h-8 w-8 animate-spin text-blue-600" aria-hidden />
      <span className="sr-only">Đang tải...</span>
    </div>
  );
}
