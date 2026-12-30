import { useRef, useState, type ChangeEvent } from "react";
import { ImagePlus, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { dropLeaveImage, LEAVE_IMAGES_MAX } from "@/lib/leave/api";
import { addPhotos, PHOTO_ACCEPT, type LeavePhoto } from "@/lib/leave/photos";
import { formatFileSize } from "@/lib/services/submission-files";

interface LeavePhotosProps {
  photos: LeavePhoto[];
  onChange: (photos: LeavePhoto[]) => void;
  disabled: boolean;
}

/** Ảnh kèm đơn, giữ trên máy tới lúc bấm gửi. */
export default function LeavePhotos({ photos, onChange, disabled }: LeavePhotosProps) {
  const input = useRef<HTMLInputElement>(null);
  const [problem, setProblem] = useState("");

  const pick = (e: ChangeEvent<HTMLInputElement>) => {
    const result = addPhotos(photos, [...(e.target.files ?? [])]);
    e.target.value = "";
    setProblem(result.problem);
    onChange(result.photos);
  };

  const remove = (photo: LeavePhoto) => {
    URL.revokeObjectURL(photo.preview);
    if (photo.id) void dropLeaveImage(photo.id);
    setProblem("");
    onChange(photos.filter((p) => p !== photo));
  };

  return (
    <div className="space-y-2">
      {photos.map((photo, i) => (
        <div key={photo.preview} className="flex items-center gap-3">
          {/* eslint-disable-next-line @next/next/no-img-element -- ảnh trên máy người dùng */}
          <img src={photo.preview} alt="" className="h-11 w-11 rounded-lg bg-gray-100 object-cover" />
          <span className="min-w-0 flex-1 truncate text-sm text-gray-900">
            {photo.file.name}, {formatFileSize(photo.file.size)}
          </span>
          <button
            type="button"
            aria-label={`Bỏ ảnh ${i + 1}`}
            disabled={disabled}
            onClick={() => remove(photo)}
            className="grid h-10 w-10 place-items-center rounded-lg text-gray-600 hover:bg-gray-100 disabled:opacity-60"
          >
            <X aria-hidden className="h-5 w-5" />
          </button>
        </div>
      ))}
      <input
        ref={input}
        type="file"
        accept={PHOTO_ACCEPT}
        multiple
        hidden
        aria-label="Chọn ảnh kèm đơn"
        onChange={pick}
      />
      {photos.length < LEAVE_IMAGES_MAX && (
        <Button
          type="button"
          variant="outline"
          className="min-h-10"
          disabled={disabled}
          onClick={() => input.current?.click()}
        >
          <ImagePlus aria-hidden className="h-4 w-4" />
          Thêm ảnh
        </Button>
      )}
      <p className="text-xs text-gray-600">
        Tối đa {LEAVE_IMAGES_MAX} ảnh, mỗi ảnh 5 MB. Chỉ giáo viên của lớp và trung tâm xem được.
      </p>
      {problem && (
        <p role="alert" className="text-sm text-red-700">
          {problem}
        </p>
      )}
    </div>
  );
}
