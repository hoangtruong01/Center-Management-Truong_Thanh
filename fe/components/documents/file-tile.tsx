import {
  FileArchive,
  FileAudio,
  FileImage,
  FileSpreadsheet,
  FileText,
  FileVideo,
  Presentation,
  type LucideIcon,
} from "lucide-react";
import { IconTile, type IconTone } from "@/components/ui/icon";
import type { Document } from "@/lib/stores/documents-store";

const KINDS: { exts: string[]; icon: LucideIcon; tone: IconTone }[] = [
  { exts: ["pdf"], icon: FileText, tone: "red" },
  { exts: ["doc", "docx"], icon: FileText, tone: "blue" },
  { exts: ["ppt", "pptx"], icon: Presentation, tone: "amber" },
  { exts: ["xls", "xlsx"], icon: FileSpreadsheet, tone: "green" },
  { exts: ["jpg", "jpeg", "png", "gif", "webp"], icon: FileImage, tone: "violet" },
  { exts: ["mp4", "webm", "avi"], icon: FileVideo, tone: "teal" },
  { exts: ["mp3", "wav"], icon: FileAudio, tone: "teal" },
  { exts: ["zip", "rar"], icon: FileArchive, tone: "gray" },
];

/** Đuôi file viết thường, vd. "pdf"; không có thì chuỗi rỗng. */
export function documentExt(doc: Pick<Document, "originalFileName" | "fileUrl">): string {
  const name = doc.originalFileName || doc.fileUrl.split("/").pop() || "";
  return name.includes(".") ? name.split(".").pop()!.toLowerCase() : "";
}

export function FileTile({ ext }: { ext: string }) {
  const kind = KINDS.find(({ exts }) => exts.includes(ext));
  return <IconTile icon={kind?.icon ?? FileText} tone={kind?.tone ?? "gray"} />;
}
