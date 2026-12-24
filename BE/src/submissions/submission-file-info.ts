import { Model, Types } from 'mongoose';
import {
  SubmissionFile,
  SubmissionFileDocument,
  SUBMISSION_FILE_REF,
} from './schemas/submission-file.schema';
import { SUBMISSION_FILE_KINDS, fileExtension } from './submission-file-types';

/** Mô tả một file của bài nộp, trả kèm fileUrls để client hiện tên thật. */
export interface SubmissionFileInfo {
  fileUrl: string;
  fileName: string;
  mimeType: string | null;
  size: number | null;
}

/** Link ngoài (http/https): tên lấy theo phần cuối URL, loại đoán theo đuôi. */
export function externalFileInfo(url: string, index: number): SubmissionFileInfo {
  let name = '';
  try {
    const path = new URL(url).pathname;
    name = decodeURIComponent(path.substring(path.lastIndexOf('/') + 1));
  } catch {
    name = '';
  }
  const ext = fileExtension(name);
  return {
    fileUrl: url,
    fileName: name || `File ${index + 1}`,
    mimeType: SUBMISSION_FILE_KINDS[ext]?.contentType ?? null,
    size: null,
  };
}

/**
 * Tra thông tin các file đã tải lên (/submissions/files/<id>) trong một lần truy vấn.
 * Trả map theo fileUrl. File không còn bản ghi thì không có trong map.
 */
export async function loadUploadedFileInfos(
  model: Model<SubmissionFileDocument>,
  urls: Iterable<string>,
): Promise<Map<string, SubmissionFileInfo>> {
  const ids = new Map<string, string>(); // id -> url
  for (const url of urls) {
    const id = SUBMISSION_FILE_REF.exec(url)?.[1];
    if (id) ids.set(id.toLowerCase(), url);
  }
  const result = new Map<string, SubmissionFileInfo>();
  if (ids.size === 0) return result;
  const rows = await model
    .find(
      { _id: { $in: [...ids.keys()].map((id) => new Types.ObjectId(id)) } },
      { originalName: 1, mimeType: 1, size: 1 },
    )
    .lean<(Pick<SubmissionFile, 'originalName' | 'mimeType' | 'size'> & { _id: Types.ObjectId })[]>()
    .exec();
  for (const row of rows) {
    const url = ids.get(row._id.toString());
    if (!url) continue;
    result.set(url, {
      fileUrl: url,
      fileName: row.originalName,
      mimeType: row.mimeType,
      size: row.size,
    });
  }
  return result;
}

/** files[] theo đúng thứ tự fileUrls. */
export function describeFiles(
  fileUrls: string[],
  uploaded: Map<string, SubmissionFileInfo>,
): SubmissionFileInfo[] {
  return fileUrls.map(
    (url, i) =>
      uploaded.get(url) ??
      (SUBMISSION_FILE_REF.test(url)
        ? { fileUrl: url, fileName: `File ${i + 1}`, mimeType: null, size: null }
        : externalFileInfo(url, i)),
  );
}
