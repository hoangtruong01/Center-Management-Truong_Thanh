import { Linking, Platform } from "react-native";
import * as FileSystem from "expo-file-system/legacy";
import * as Sharing from "expo-sharing";
import * as IntentLauncher from "expo-intent-launcher";
import api, {
  API_BASE_URL,
  getAccessToken,
  refreshAccessTokenForDownload,
} from "@/lib/api";
import { isMaintenanceError, reportMaintenance } from "@/lib/app-config/gate-store";

/**
 * Submission files (BE/src/submissions: upload, private download, delete).
 *
 * - POST /submissions/upload (student, multipart: assignmentId + file) gives
 *   back a private path "/submissions/files/<id>", sent later in fileUrls.
 * - GET on that path needs the Bearer header, so files are downloaded into
 *   the app cache, then shown in the app (photos) or opened with an app on
 *   the phone (PDF, Word…). Opening the path in a browser would get 401.
 * - DELETE removes a file uploaded but not submitted yet.
 */

export const SUBMISSION_FILE_MAX_MB = 10;
export const SUBMISSION_FILE_MAX_BYTES = SUBMISSION_FILE_MAX_MB * 1024 * 1024;

/** Same list as BE submission-file-types.ts (extension → MIME sent). */
const EXTENSION_MIME: Record<string, string> = {
  pdf: "application/pdf",
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  png: "image/png",
  webp: "image/webp",
  heic: "image/heic",
  heif: "image/heif",
  doc: "application/msword",
  docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  xls: "application/vnd.ms-excel",
  xlsx: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  ppt: "application/vnd.ms-powerpoint",
  pptx: "application/vnd.openxmlformats-officedocument.presentationml.presentation",
  txt: "text/plain",
};

/** Other types a downloaded file may have (class documents), only to pick an app to open it. */
const EXTRA_OPEN_MIME: Record<string, string> = {
  gif: "image/gif",
  mp4: "video/mp4",
  webm: "video/webm",
  mp3: "audio/mpeg",
  wav: "audio/wav",
  zip: "application/zip",
  rar: "application/x-rar-compressed",
};

/** MIME types offered by the document picker. */
export const DOCUMENT_PICKER_TYPES = Array.from(new Set(Object.values(EXTENSION_MIME)));

/** Photos whose real format is known from the MIME type. */
const IMAGE_EXTENSION: Record<string, string[]> = {
  "image/jpeg": ["jpg", "jpeg"],
  "image/png": ["png"],
  "image/webp": ["webp"],
  "image/heic": ["heic", "heif"],
  "image/heif": ["heif", "heic"],
};

/** Shown inside the app once downloaded. */
const VIEWABLE_IMAGES = new Set(["image/jpeg", "image/png", "image/webp"]);

export const MSG_FILE_TYPE =
  "Loại file này chưa được nhận. Chỉ nhận ảnh (JPG, PNG, WEBP, HEIC), PDF, Word, Excel, PowerPoint và TXT.";
export const MSG_FILE_TOO_BIG = `File quá lớn. Tối đa ${SUBMISSION_FILE_MAX_MB} MB.`;

const PRIVATE_REF = /^\/submissions\/files\/([a-f0-9]{24})$/i;

/** Id of a file uploaded through the app, or null for an ordinary link. */
export const privateFileId = (url: string): string | null =>
  PRIVATE_REF.exec(url)?.[1] ?? null;

export const extensionOf = (name: string): string => {
  const clean = name.split("?")[0];
  const dot = clean.lastIndexOf(".");
  return dot >= 0 ? clean.slice(dot + 1).toLowerCase() : "";
};

/** "1,2 MB", "340 KB" */
export const formatSize = (bytes?: number): string => {
  if (!bytes || bytes <= 0) return "";
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1).replace(".", ",")} MB`;
};

export interface PickedFile {
  uri: string;
  name: string;
  mimeType: string;
  size?: number;
}

/**
 * Normalizes a picked photo/file before upload: a name whose extension
 * matches the real format (the server checks extension, MIME and content
 * together; e.g. an iPhone photo converted to JPEG may still be called
 * IMG_0001.HEIC), a known MIME type, and the size/type limits.
 */
export function preparePickedFile(
  input: {
    uri: string;
    name?: string | null;
    mimeType?: string | null;
    size?: number | null;
  },
  fallbackBase: string,
): PickedFile | { error: string } {
  let mimeType = (input.mimeType || "").toLowerCase().split(";")[0].trim();
  if (mimeType === "image/jpg") mimeType = "image/jpeg";

  const rawName = (input.name || input.uri.split("/").pop() || "").trim();
  let ext = extensionOf(rawName);
  let base = ext ? rawName.slice(0, -(ext.length + 1)) : rawName;
  if (!base) base = fallbackBase;

  const imageExts = IMAGE_EXTENSION[mimeType];
  if (imageExts && !imageExts.includes(ext)) ext = imageExts[0];
  if (!mimeType || mimeType === "application/octet-stream") {
    mimeType = EXTENSION_MIME[ext] || "";
  }

  if (!EXTENSION_MIME[ext]) return { error: MSG_FILE_TYPE };
  if (!mimeType) mimeType = EXTENSION_MIME[ext];
  if (input.size && input.size > SUBMISSION_FILE_MAX_BYTES) {
    return { error: MSG_FILE_TOO_BIG };
  }
  return {
    uri: input.uri,
    name: `${base}.${ext}`,
    mimeType,
    size: input.size || undefined,
  };
}

export interface UploadedFile {
  _id: string;
  fileUrl: string;
  fileName: string;
  mimeType: string;
  size: number;
}

export async function uploadSubmissionFile(
  assignmentId: string,
  file: PickedFile,
  onProgress?: (fraction: number) => void,
): Promise<UploadedFile> {
  const form = new FormData();
  form.append("assignmentId", assignmentId);
  form.append("file", { uri: file.uri, name: file.name, type: file.mimeType } as any);
  const res = await api.post("/submissions/upload", form, {
    headers: { "Content-Type": "multipart/form-data" },
    timeout: 120000,
    onUploadProgress: (e) => {
      if (onProgress && e.total) onProgress(Math.min(1, e.loaded / e.total));
    },
  });
  const d = res.data || {};
  return {
    _id: String(d._id),
    fileUrl: String(d.fileUrl),
    fileName: d.fileName || file.name,
    mimeType: d.mimeType || file.mimeType,
    size: Number(d.size) || file.size || 0,
  };
}

export async function deleteSubmissionFile(fileId: string): Promise<void> {
  await api.delete(`/submissions/files/${fileId}`);
}

// ---------- Opening files ----------

export type OpenResult =
  | { kind: "image"; uri: string; name: string }
  | { kind: "opened"; name?: string };

const header = (headers: Record<string, string> | undefined, key: string) => {
  if (!headers) return undefined;
  const found = Object.keys(headers).find((k) => k.toLowerCase() === key);
  return found ? headers[found] : undefined;
};

/** File name from Content-Disposition (filename* in UTF-8 first). */
export const nameFromDisposition = (value?: string): string | null => {
  if (!value) return null;
  const star = /filename\*\s*=\s*UTF-8''([^;]+)/i.exec(value);
  if (star) {
    try {
      return decodeURIComponent(star[1].trim());
    } catch {
      // fall through
    }
  }
  const plain = /filename\s*=\s*"?([^";]+)"?/i.exec(value);
  return plain ? plain[1].trim() : null;
};

const safeFileName = (name: string) =>
  name.replace(/[\\/:*?"<>|\u0000-\u001f]/g, "_").slice(0, 120) || "tep";

/** The refusal was saved as the file: covers the app as any other request does. */
async function isMaintenance(saved: string): Promise<boolean> {
  try {
    const data = JSON.parse(await FileSystem.readAsStringAsync(saved));
    if (!isMaintenanceError({ response: { status: 503, data } })) return false;
    reportMaintenance(data);
    return true;
  } catch {
    return false;
  }
}

async function download(url: string, target: string) {
  let token = await getAccessToken();
  const run = (t: string | null) =>
    FileSystem.downloadAsync(`${API_BASE_URL}${url}`, target, {
      headers: t ? { Authorization: `Bearer ${t}` } : {},
    });
  let res = await run(token);
  if (res.status === 401) {
    token = await refreshAccessTokenForDownload();
    if (!token) throw new Error("Phiên đăng nhập đã hết hạn. Vui lòng đăng nhập lại.");
    res = await run(token);
  }
  return res;
}

/**
 * Opens a submission file. Private files are downloaded with the session
 * token; photos come back as { kind: "image" } for the in-app viewer, other
 * files are handed to an app on the phone. Ordinary http(s) links open in
 * the browser. Throws an Error with a Vietnamese message on failure.
 */
export async function openSubmissionFile(url: string, nameHint?: string): Promise<OpenResult> {
  const id = privateFileId(url);
  if (!id) {
    const can = /^https?:\/\//i.test(url);
    if (!can) throw new Error("Không mở được tệp này.");
    await Linking.openURL(url).catch(() => {
      throw new Error("Không mở được tệp. Vui lòng thử lại sau.");
    });
    return { kind: "opened" };
  }
  return openPrivateFile(url, { cacheFolder: "submission-files", key: id, nameHint, inlineImages: true });
}

export interface PrivateFileOptions {
  /** Folder under the app cache, e.g. "submission-files". */
  cacheFolder: string;
  /** Safe unique key of the file (an id): its own sub-folder in the cache. */
  key: string;
  /** Name used when the server sends no Content-Disposition. */
  nameHint?: string;
  /** Photos come back as { kind: "image" } for an in-app viewer; otherwise opened like other files. */
  inlineImages?: boolean;
}

/** Downloads a private file (below), then opens it. */
export async function openPrivateFile(path: string, options: PrivateFileOptions): Promise<OpenResult> {
  const { uri, name, mimeType } = await downloadPrivateFile(path, options);
  if (options.inlineImages && VIEWABLE_IMAGES.has(mimeType)) return { kind: "image", uri, name };
  await openLocalFile(uri, mimeType);
  return { kind: "opened", name };
}

/**
 * Downloads an API path that needs the Bearer header (never a token in the
 * URL) into the app cache. Name from Content-Disposition, else nameHint.
 * Throws an Error with a Vietnamese message on failure.
 */
export async function downloadPrivateFile(
  path: string,
  options: PrivateFileOptions,
): Promise<{ uri: string; name: string; mimeType: string }> {
  const { key, nameHint } = options;
  const root = `${FileSystem.cacheDirectory}${options.cacheFolder}/`;
  const folder = `${root}${key}/`;
  const temp = `${root}${key}.download`;
  const url = path;
  let res: FileSystem.FileSystemDownloadResult;
  try {
    await FileSystem.makeDirectoryAsync(folder, { intermediates: true });
    res = await download(url, temp);
  } catch (e: any) {
    await FileSystem.deleteAsync(temp, { idempotent: true }).catch(() => {});
    if (typeof e?.message === "string" && e.message.startsWith("Phiên đăng nhập")) throw e;
    throw new Error("Không tải được tệp. Vui lòng kiểm tra mạng rồi thử lại.");
  }

  if (res.status !== 200) {
    const maintenance = res.status === 503 && (await isMaintenance(temp));
    await FileSystem.deleteAsync(temp, { idempotent: true }).catch(() => {});
    throw new Error(
      maintenance
        ? "Hệ thống đang bảo trì nên chưa tải được tệp. Vui lòng tải lại sau khi bảo trì xong."
        : res.status === 404
        ? "Không tìm thấy tệp, hoặc bạn không có quyền xem tệp này."
        : "Không tải được tệp. Vui lòng thử lại.",
    );
  }

  const name = safeFileName(
    nameFromDisposition(header(res.headers, "content-disposition")) || nameHint || key,
  );
  const mimeType = (
    res.mimeType ||
    header(res.headers, "content-type") ||
    EXTENSION_MIME[extensionOf(name)] ||
    EXTRA_OPEN_MIME[extensionOf(name)] ||
    "application/octet-stream"
  )
    .split(";")[0]
    .trim()
    .toLowerCase();

  const target = `${folder}${name}`;
  try {
    await FileSystem.deleteAsync(target, { idempotent: true });
    await FileSystem.moveAsync({ from: temp, to: target });
  } catch {
    await FileSystem.deleteAsync(temp, { idempotent: true }).catch(() => {});
    throw new Error(MSG_SAVE_FAILED);
  }

  return { uri: target, name, mimeType };
}

async function openLocalFile(uri: string, mimeType: string) {
  if (Platform.OS === "android") {
    try {
      const contentUri = await FileSystem.getContentUriAsync(uri);
      await IntentLauncher.startActivityAsync("android.intent.action.VIEW", {
        data: contentUri,
        type: mimeType,
        flags: 1, // FLAG_GRANT_READ_URI_PERMISSION
      });
      return;
    } catch {
      // No app for this type: offer the share sheet below.
    }
  }
  if (!(await Sharing.isAvailableAsync().catch(() => false))) {
    throw new Error(MSG_NO_APP);
  }
  try {
    await Sharing.shareAsync(uri, { mimeType });
  } catch {
    throw new Error(MSG_NO_APP);
  }
}

/** Phone storage full or unwritable while saving a downloaded file. */
export const MSG_SAVE_FAILED = "Không lưu được tệp vào máy. Kiểm tra bộ nhớ trống rồi thử lại.";
export const MSG_NO_APP = "Máy chưa có ứng dụng mở được loại tệp này.";
