import { useCallback, useEffect, useRef, useState } from "react";
import { Alert, Linking } from "react-native";
import AsyncStorage from "@react-native-async-storage/async-storage";
import * as ImagePicker from "expo-image-picker";
import * as DocumentPicker from "expo-document-picker";
import { friendlyError } from "@/lib/errors";
import { SUBMISSION_MAX_FILES } from "./api";
import {
  deleteSubmissionFile,
  DOCUMENT_PICKER_TYPES,
  PickedFile,
  preparePickedFile,
  UploadedFile,
  uploadSubmissionFile,
} from "./files";

export interface AttachmentDraft {
  key: string;
  file: PickedFile;
  status: "uploading" | "done" | "failed";
  progress: number;
  uploaded?: UploadedFile;
  error?: string;
}

const storageKey = (userId: string, assignmentId: string) =>
  `assignment-files:${userId}:${assignmentId}`;

let counter = 0;
const newKey = () => `${Date.now()}-${++counter}`;

/**
 * Photos/files attached to a submission before it is sent. Each file is
 * uploaded as soon as it is picked (POST /submissions/upload); the uploaded
 * ones are kept on the phone with the text draft, so closing the app loses
 * nothing. Removing a file deletes it from the server too.
 */
export function useSubmissionAttachments(
  userId: string | undefined,
  assignmentId: string | undefined,
  enabled: boolean,
) {
  const [items, setItems] = useState<AttachmentDraft[]>([]);
  const itemsRef = useRef<AttachmentDraft[]>([]);
  const removed = useRef(new Set<string>());
  const restored = useRef(false);

  const update = useCallback(
    (fn: (list: AttachmentDraft[]) => AttachmentDraft[]) => {
      setItems((list) => {
        const next = fn(list);
        itemsRef.current = next;
        return next;
      });
    },
    [],
  );

  // Restore files uploaded earlier (not submitted yet)
  useEffect(() => {
    restored.current = false;
    update(() => []);
    if (!enabled || !userId || !assignmentId) return;
    AsyncStorage.getItem(storageKey(userId, assignmentId))
      .then((saved) => {
        if (!saved) return;
        const list: AttachmentDraft[] = JSON.parse(saved);
        if (Array.isArray(list)) {
          update((current) => [
            ...list.filter((d) => d?.status === "done" && d.uploaded?.fileUrl),
            ...current,
          ]);
        }
      })
      .catch(() => {})
      .finally(() => {
        restored.current = true;
      });
  }, [enabled, userId, assignmentId, update]);

  // Keep the uploaded ones on the phone
  useEffect(() => {
    if (!enabled || !userId || !assignmentId || !restored.current) return;
    const key = storageKey(userId, assignmentId);
    const done = items.filter((d) => d.status === "done");
    (done.length
      ? AsyncStorage.setItem(key, JSON.stringify(done))
      : AsyncStorage.removeItem(key)
    ).catch(() => {});
  }, [items, enabled, userId, assignmentId]);

  const startUpload = useCallback(
    (draft: AttachmentDraft) => {
      if (!assignmentId) return;
      uploadSubmissionFile(assignmentId, draft.file, (progress) =>
        update((list) => list.map((d) => (d.key === draft.key ? { ...d, progress } : d))),
      )
        .then((uploaded) => {
          if (removed.current.has(draft.key)) {
            deleteSubmissionFile(uploaded._id).catch(() => {});
            return;
          }
          update((list) =>
            list.map((d) =>
              d.key === draft.key ? { ...d, status: "done", progress: 1, uploaded } : d,
            ),
          );
        })
        .catch((e) => {
          update((list) =>
            list.map((d) =>
              d.key === draft.key
                ? { ...d, status: "failed", error: friendlyError(e, "Chưa tải lên được.") }
                : d,
            ),
          );
        });
    },
    [assignmentId, update],
  );

  const addPicked = useCallback(
    (
      assets: {
        uri: string;
        name?: string | null;
        mimeType?: string | null;
        size?: number | null;
      }[],
      fallbackBase: string,
    ) => {
      const room = SUBMISSION_MAX_FILES - itemsRef.current.length;
      if (room <= 0) {
        Alert.alert("Đã đủ số tệp", `Mỗi bài nộp có tối đa ${SUBMISSION_MAX_FILES} ảnh hoặc file.`);
        return;
      }
      const taken = assets.slice(0, room);
      const problems: string[] = [];
      const drafts: AttachmentDraft[] = [];
      taken.forEach((asset, i) => {
        const prepared = preparePickedFile(
          asset,
          `${fallbackBase}-${itemsRef.current.length + i + 1}`,
        );
        if ("error" in prepared) {
          problems.push(`${asset.name || "Tệp"}: ${prepared.error}`);
        } else {
          drafts.push({ key: newKey(), file: prepared, status: "uploading", progress: 0 });
        }
      });
      if (assets.length > room) {
        problems.push(
          `Chỉ thêm được ${room} tệp nữa (tối đa ${SUBMISSION_MAX_FILES} ảnh hoặc file).`,
        );
      }
      if (drafts.length) {
        update((list) => [...list, ...drafts]);
        drafts.forEach(startUpload);
      }
      if (problems.length) Alert.alert("Có tệp chưa thêm được", problems.join("\n"));
    },
    [startUpload, update],
  );

  const takePhoto = useCallback(async () => {
    const permission = await ImagePicker.requestCameraPermissionsAsync();
    if (!permission.granted) {
      Alert.alert(
        "Chưa có quyền dùng camera",
        "Hãy cho phép ứng dụng dùng camera trong Cài đặt để chụp bài làm.",
        [
          { text: "Để sau", style: "cancel" },
          { text: "Mở Cài đặt", onPress: () => Linking.openSettings() },
        ],
      );
      return;
    }
    const result = await ImagePicker.launchCameraAsync({ mediaTypes: ["images"], quality: 0.7 });
    if (result.canceled) return;
    addPicked(
      result.assets.map((a) => ({
        uri: a.uri,
        name: a.fileName,
        mimeType: a.mimeType,
        size: a.fileSize,
      })),
      "anh-bai-lam",
    );
  }, [addPicked]);

  const pickPhotos = useCallback(async () => {
    const room = SUBMISSION_MAX_FILES - itemsRef.current.length;
    if (room <= 0) return addPicked([], "anh-bai-lam");
    const result = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: ["images"],
      allowsMultipleSelection: true,
      selectionLimit: room,
      quality: 0.7,
    });
    if (result.canceled) return;
    addPicked(
      result.assets.map((a) => ({
        uri: a.uri,
        name: a.fileName,
        mimeType: a.mimeType,
        size: a.fileSize,
      })),
      "anh-bai-lam",
    );
  }, [addPicked]);

  const pickFiles = useCallback(async () => {
    if (SUBMISSION_MAX_FILES - itemsRef.current.length <= 0) return addPicked([], "tep");
    const result = await DocumentPicker.getDocumentAsync({
      type: DOCUMENT_PICKER_TYPES,
      multiple: true,
      copyToCacheDirectory: true,
    });
    if (result.canceled) return;
    addPicked(
      result.assets.map((a) => ({
        uri: a.uri,
        name: a.name,
        mimeType: a.mimeType,
        size: a.size,
      })),
      "tep",
    );
  }, [addPicked]);

  const remove = useCallback(
    (key: string) => {
      const draft = itemsRef.current.find((d) => d.key === key);
      if (!draft) return;
      removed.current.add(key);
      if (draft.uploaded) deleteSubmissionFile(draft.uploaded._id).catch(() => {});
      update((list) => list.filter((d) => d.key !== key));
    },
    [update],
  );

  const retry = useCallback(
    (key: string) => {
      const draft = itemsRef.current.find((d) => d.key === key);
      if (!draft || draft.status !== "failed") return;
      const again = { ...draft, status: "uploading" as const, progress: 0, error: undefined };
      update((list) => list.map((d) => (d.key === key ? again : d)));
      startUpload(again);
    },
    [startUpload, update],
  );

  /** After a successful submission: the files now belong to it. */
  const clear = useCallback(() => {
    update(() => []);
    if (userId && assignmentId) {
      AsyncStorage.removeItem(storageKey(userId, assignmentId)).catch(() => {});
    }
  }, [userId, assignmentId, update]);

  const run = (fn: () => Promise<unknown>) => () => {
    fn().catch(() => Alert.alert("Không mở được", "Vui lòng thử lại."));
  };

  return {
    items,
    uploading: items.some((d) => d.status === "uploading"),
    failed: items.filter((d) => d.status === "failed").length,
    fileUrls: items.flatMap((d) => (d.uploaded ? [d.uploaded.fileUrl] : [])),
    full: items.length >= SUBMISSION_MAX_FILES,
    takePhoto: run(takePhoto),
    pickPhotos: run(pickPhotos),
    pickFiles: run(pickFiles),
    remove,
    retry,
    clear,
  };
}

export type SubmissionAttachments = ReturnType<typeof useSubmissionAttachments>;
