import { useState } from "react";
import {
  ActivityIndicator,
  Alert,
  Image,
  Modal,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { Ionicons } from "@expo/vector-icons";
import * as Sharing from "expo-sharing";
import { fileNameOf } from "@/lib/assignments/api";
import {
  extensionOf,
  formatSize,
  openSubmissionFile,
  privateFileId,
} from "@/lib/assignments/files";
import type {
  AttachmentDraft,
  SubmissionAttachments,
} from "@/lib/assignments/use-attachments";
import { COLORS } from "./ui";
import { colors } from "@/lib/theme/colors";

const IMAGE_EXTS = new Set(["jpg", "jpeg", "png", "webp", "heic", "heif"]);

/**
 * One attachment (assignment file or submission file). Files uploaded in the
 * app are private: they are downloaded with the session token, photos open
 * in the viewer below, other files open with an app on the phone.
 * The server does not send their names yet, so they are numbered until opened.
 */
export function AttachmentRow({
  url,
  index,
  name: knownName,
  size,
}: {
  url: string;
  index: number;
  name?: string;
  /** bytes, shown next to the name when known */
  size?: number;
}) {
  const isPrivate = !!privateFileId(url);
  const [learnedName, setLearnedName] = useState<string | undefined>();
  const [opening, setOpening] = useState(false);
  const [image, setImage] = useState<{ uri: string; name: string } | null>(null);

  const name =
    knownName || learnedName || (isPrivate ? `Tệp đính kèm ${index + 1}` : fileNameOf(url));
  const isImage = IMAGE_EXTS.has(extensionOf(name));

  const open = async () => {
    if (opening) return;
    setOpening(true);
    try {
      const result = await openSubmissionFile(url, knownName || learnedName);
      if (result.kind === "image") {
        setLearnedName(result.name);
        setImage({ uri: result.uri, name: result.name });
      } else if (result.name) {
        setLearnedName(result.name);
      }
    } catch (e: any) {
      Alert.alert("Không mở được tệp", e?.message || "Vui lòng thử lại sau.");
    } finally {
      setOpening(false);
    }
  };

  return (
    <>
      <TouchableOpacity
        onPress={open}
        disabled={opening}
        style={styles.row}
        accessibilityRole="button"
        accessibilityLabel={`Mở tệp ${name}`}
        accessibilityState={{ busy: opening }}
      >
        <Ionicons
          name={isImage ? "image-outline" : "document-attach-outline"}
          size={20}
          color={isImage ? COLORS.primary : colors.red}
        />
        <Text style={styles.name} numberOfLines={1}>
          {name}
        </Text>
        {size ? <Text style={styles.detail}>{formatSize(size)}</Text> : null}
        {opening ? (
          <ActivityIndicator size="small" color={COLORS.primary} />
        ) : (
          <Text style={styles.open}>Mở</Text>
        )}
      </TouchableOpacity>
      <ImageViewer image={image} onClose={() => setImage(null)} />
    </>
  );
}

/** Photo / file buttons and the list of attached files (student, before submitting). */
export function AttachmentPicker({
  attachments,
  disabled,
}: {
  attachments: SubmissionAttachments;
  disabled?: boolean;
}) {
  const off = disabled || attachments.full;
  const buttons: { label: string; icon: keyof typeof Ionicons.glyphMap; onPress: () => void }[] = [
    { label: "Chụp ảnh", icon: "camera-outline", onPress: attachments.takePhoto },
    { label: "Chọn ảnh", icon: "images-outline", onPress: attachments.pickPhotos },
    { label: "Chọn file", icon: "document-outline", onPress: attachments.pickFiles },
  ];
  return (
    <View style={{ gap: 8 }}>
      <View style={styles.buttons}>
        {buttons.map((b) => (
          <TouchableOpacity
            key={b.label}
            onPress={b.onPress}
            disabled={off}
            style={[styles.pickButton, off && styles.pickDisabled]}
            accessibilityRole="button"
            accessibilityState={{ disabled: off }}
          >
            <Ionicons name={b.icon} size={18} color={colors.brandDark} />
            <Text style={styles.pickText}>{b.label}</Text>
          </TouchableOpacity>
        ))}
      </View>
      {attachments.items.map((d) => (
        <DraftRow
          key={d.key}
          draft={d}
          onRemove={() => attachments.remove(d.key)}
          onRetry={() => attachments.retry(d.key)}
        />
      ))}
    </View>
  );
}

function DraftRow({
  draft,
  onRemove,
  onRetry,
}: {
  draft: AttachmentDraft;
  onRemove: () => void;
  onRetry: () => void;
}) {
  const { file } = draft;
  const isImage = file.mimeType.startsWith("image/") && !/hei[cf]/.test(file.mimeType);
  const detail =
    draft.status === "uploading"
      ? `Đang tải lên ${Math.round(draft.progress * 100)}%`
      : draft.status === "failed"
        ? draft.error || "Chưa tải lên được."
        : formatSize(draft.uploaded?.size || file.size);
  return (
    <View style={styles.draft}>
      {isImage ? (
        <Image source={{ uri: file.uri }} style={styles.thumb} accessibilityIgnoresInvertColors />
      ) : (
        <View style={[styles.thumb, styles.thumbIcon]}>
          <Ionicons name="document-text-outline" size={20} color={colors.muted} />
        </View>
      )}
      <View style={{ flex: 1 }}>
        <Text style={styles.name} numberOfLines={1}>
          {file.name}
        </Text>
        <Text
          style={[styles.detail, draft.status === "failed" && styles.detailError]}
          numberOfLines={2}
        >
          {detail}
        </Text>
      </View>
      {draft.status === "uploading" ? (
        <ActivityIndicator size="small" color={COLORS.primary} />
      ) : null}
      {draft.status === "failed" ? (
        <TouchableOpacity
          onPress={onRetry}
          style={styles.iconButton}
          accessibilityRole="button"
          accessibilityLabel={`Tải lại ${file.name}`}
        >
          <Ionicons name="refresh" size={20} color={COLORS.primary} />
        </TouchableOpacity>
      ) : null}
      <TouchableOpacity
        onPress={onRemove}
        style={styles.iconButton}
        accessibilityRole="button"
        accessibilityLabel={`Bỏ tệp ${file.name}`}
      >
        <Ionicons name="close" size={22} color={colors.muted} />
      </TouchableOpacity>
    </View>
  );
}

/** Full-screen photo viewer for a downloaded (local) image. */
export function ImageViewer({
  image,
  onClose,
}: {
  image: { uri: string; name: string } | null;
  onClose: () => void;
}) {
  const share = async () => {
    if (!image) return;
    try {
      if (await Sharing.isAvailableAsync()) await Sharing.shareAsync(image.uri);
    } catch {
      // closed by the user
    }
  };

  return (
    <Modal visible={!!image} animationType="fade" onRequestClose={onClose} transparent={false}>
      <SafeAreaView style={styles.viewer} edges={["top", "bottom", "left", "right"]}>
        <View style={styles.viewerBar}>
          <TouchableOpacity
            onPress={onClose}
            style={styles.viewerButton}
            accessibilityRole="button"
            accessibilityLabel="Đóng ảnh"
          >
            <Ionicons name="close" size={26} color={colors.white} />
          </TouchableOpacity>
          <Text style={styles.viewerTitle} numberOfLines={1}>
            {image?.name}
          </Text>
          <TouchableOpacity
            onPress={share}
            style={styles.viewerButton}
            accessibilityRole="button"
            accessibilityLabel="Chia sẻ hoặc lưu ảnh"
          >
            <Ionicons name="share-outline" size={24} color={colors.white} />
          </TouchableOpacity>
        </View>
        {image ? (
          <Image
            source={{ uri: image.uri }}
            style={styles.viewerImage}
            resizeMode="contain"
            accessibilityLabel={image.name}
          />
        ) : null}
      </SafeAreaView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  row: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    backgroundColor: colors.page,
    borderRadius: 10,
    paddingHorizontal: 10,
    minHeight: 44,
  },
  name: { flex: 1, fontSize: 13, color: COLORS.text },
  open: { fontSize: 13, fontWeight: "600", color: COLORS.primary },
  buttons: { flexDirection: "row", gap: 8 },
  pickButton: {
    flex: 1,
    minHeight: 44,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: colors.brandSoft,
    backgroundColor: colors.brandSoft,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 6,
  },
  pickDisabled: { opacity: 0.5 },
  pickText: { color: colors.brandDark, fontWeight: "600", fontSize: 13 },
  draft: { flexDirection: "row", alignItems: "center", gap: 10, minHeight: 44 },
  thumb: { width: 36, height: 36, borderRadius: 8, backgroundColor: colors.line },
  thumbIcon: { alignItems: "center", justifyContent: "center" },
  detail: { fontSize: 12, color: COLORS.muted },
  detailError: { color: colors.red },
  iconButton: { width: 44, height: 44, alignItems: "center", justifyContent: "center" },
  viewer: { flex: 1, backgroundColor: "black" },
  viewerBar: {
    flexDirection: "row",
    alignItems: "center",
    paddingHorizontal: 4,
    minHeight: 52,
  },
  viewerButton: {
    width: 48,
    height: 48,
    alignItems: "center",
    justifyContent: "center",
  },
  viewerTitle: { flex: 1, color: colors.white, fontSize: 15, fontWeight: "600" },
  viewerImage: { flex: 1, width: "100%" },
});
