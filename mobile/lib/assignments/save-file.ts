import { Platform } from "react-native";
import * as FileSystem from "expo-file-system/legacy";
import * as Sharing from "expo-sharing";
import { downloadPrivateFile, MSG_SAVE_FAILED, type PrivateFileOptions } from "./files";

const MSG_NO_SHARE = "Máy này chưa gửi được tệp.";

/** Downloads a private file and opens the phone's share sheet (Zalo, mail, Files…). */
export async function sharePrivateFile(path: string, options: PrivateFileOptions): Promise<void> {
  const { uri, mimeType } = await downloadPrivateFile(path, options);
  if (!(await Sharing.isAvailableAsync().catch(() => false))) throw new Error(MSG_NO_SHARE);
  try {
    await Sharing.shareAsync(uri, { mimeType, UTI: mimeType === "application/pdf" ? "com.adobe.pdf" : undefined });
  } catch {
    throw new Error(MSG_NO_SHARE);
  }
}

/**
 * Keeps a private file in a folder the user picks (Android). False when no
 * folder was picked. An iPhone has no such picker: its share sheet saves.
 */
export async function savePrivateFile(path: string, options: PrivateFileOptions): Promise<boolean> {
  if (Platform.OS !== "android") {
    await sharePrivateFile(path, options);
    return false;
  }
  const file = await downloadPrivateFile(path, options);
  const { StorageAccessFramework: folders } = FileSystem;
  let picked: Awaited<ReturnType<typeof folders.requestDirectoryPermissionsAsync>>;
  try {
    picked = await folders.requestDirectoryPermissionsAsync(folders.getUriForDirectoryInRoot("Download"));
  } catch {
    // A phone without the folder picker
    await sharePrivateFile(path, options);
    return false;
  }
  if (!picked.granted) return false;
  try {
    const content = await FileSystem.readAsStringAsync(file.uri, { encoding: FileSystem.EncodingType.Base64 });
    // The phone adds the extension from the type
    const target = await folders.createFileAsync(picked.directoryUri, file.name.replace(/\.[^.]+$/, ""), file.mimeType);
    await FileSystem.writeAsStringAsync(target, content, { encoding: FileSystem.EncodingType.Base64 });
    return true;
  } catch {
    throw new Error(MSG_SAVE_FAILED);
  }
}
