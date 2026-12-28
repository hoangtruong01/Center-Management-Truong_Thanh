import { useEffect, useState, useCallback } from "react";
import { Redirect } from "expo-router";
import { SafeAreaView } from "react-native-safe-area-context";
import { friendlyError } from "@/lib/errors";
import {
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
  ActivityIndicator,
  Alert,
  Linking,
  Modal,
  TextInput,
  FlatList,
  Platform,
  RefreshControl,
} from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { IconText } from "@/components/ui/IconText";
import * as DocumentPicker from "expo-document-picker";
import { useAuthStore, useClassesStore, Class } from "@/lib/stores";
import documentsApi, {
  Document,
  documentErrorMessage,
  documentTarget,
} from "@/lib/api/documents";
import { formatDateVN } from "@/lib/format/date";
import { openPrivateFile } from "@/lib/assignments/files";
import { colors, tones } from "@/lib/theme/colors";

// Upload Modal Component
function UploadModal({
  visible,
  onClose,
  onSubmit,
  classes,
  isLoading,
}: {
  visible: boolean;
  onClose: () => void;
  onSubmit: (data: {
    file: DocumentPicker.DocumentPickerAsset;
    title: string;
    description?: string;
    classIds?: string[];
    visibility: "class" | "community";
  }) => void;
  classes: Class[];
  isLoading: boolean;
}) {
  const [file, setFile] = useState<DocumentPicker.DocumentPickerAsset | null>(null);
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [selectedClasses, setSelectedClasses] = useState<string[]>([]);
  const [visibility, setVisibility] = useState<"class" | "community">("class");
  const [showClassPicker, setShowClassPicker] = useState(false);

  const handlePickFile = async () => {
    try {
      const result = await DocumentPicker.getDocumentAsync({
        type: [
          "application/pdf",
          "application/msword",
          "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
          "application/vnd.ms-powerpoint",
          "application/vnd.openxmlformats-officedocument.presentationml.presentation",
          "application/vnd.ms-excel",
          "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        ],
        copyToCacheDirectory: true,
      });

      if (!result.canceled && result.assets && result.assets[0]) {
        setFile(result.assets[0]);
        // Auto-fill title from filename
        if (!title) {
          const fileName = result.assets[0].name || "";
          setTitle(fileName.replace(/\.[^/.]+$/, "")); // Remove extension
        }
      }
    } catch (error) {
      console.error("Error picking document:", error);
      Alert.alert("Lỗi", "Không thể chọn file");
    }
  };

  const handleSubmit = () => {
    if (!file) {
      Alert.alert("Lỗi", "Vui lòng chọn file");
      return;
    }
    if (!title.trim()) {
      Alert.alert("Lỗi", "Vui lòng nhập tiêu đề");
      return;
    }
    if (visibility === "class" && selectedClasses.length === 0) {
      Alert.alert("Lỗi", "Vui lòng chọn ít nhất một lớp");
      return;
    }

    onSubmit({
      file,
      title: title.trim(),
      description: description.trim() || undefined,
      classIds: visibility === "class" ? selectedClasses : undefined,
      visibility,
    });
  };

  const resetForm = () => {
    setFile(null);
    setTitle("");
    setDescription("");
    setSelectedClasses([]);
    setVisibility("class");
  };

  const handleClose = () => {
    resetForm();
    onClose();
  };

  const toggleClass = (classId: string) => {
    setSelectedClasses((prev) =>
      prev.includes(classId)
        ? prev.filter((id) => id !== classId)
        : [...prev, classId]
    );
  };

  return (
    <Modal visible={visible} animationType="slide" transparent>
      <View style={styles.modalOverlay}>
        <View style={styles.modalContainer}>
          <View style={styles.modalHeader}>
            <Text style={styles.modalTitle}>Tải lên tài liệu</Text>
            <TouchableOpacity onPress={handleClose} accessibilityRole="button" accessibilityLabel="Đóng">
              <Ionicons name="close" size={24} color={colors.muted} />
            </TouchableOpacity>
          </View>

          <ScrollView style={styles.modalForm}>
            {/* File Picker */}
            <Text style={styles.label}>File tài liệu *</Text>
            <TouchableOpacity style={styles.fileButton} onPress={handlePickFile}>
              <Ionicons
                name={file ? "document-attach" : "cloud-upload-outline"}
                size={24}
                color={file ? colors.green : colors.brand}
              />
              <Text style={[styles.fileButtonText, file && { color: colors.green }]}>
                {file ? file.name : "Chọn file..."}
              </Text>
            </TouchableOpacity>

            {/* Title */}
            <Text style={styles.label}>Tiêu đề *</Text>
            <TextInput
              style={styles.input}
              placeholder="Nhập tiêu đề tài liệu"
              value={title}
              onChangeText={setTitle}
              placeholderTextColor={colors.muted}
            />

            {/* Description */}
            <Text style={styles.label}>Mô tả</Text>
            <TextInput
              style={[styles.input, styles.textArea]}
              placeholder="Nhập mô tả (tùy chọn)"
              value={description}
              onChangeText={setDescription}
              multiline
              numberOfLines={3}
              placeholderTextColor={colors.muted}
            />

            {/* Visibility Toggle */}
            <Text style={styles.label}>Phạm vi chia sẻ</Text>
            <View style={styles.visibilityToggle}>
              <TouchableOpacity
                style={[
                  styles.visibilityOption,
                  visibility === "class" && styles.visibilityOptionActive,
                ]}
                onPress={() => setVisibility("class")}
              >
                <Ionicons
                  name="school-outline"
                  size={18}
                  color={visibility === "class" ? colors.white : colors.muted}
                />
                <Text
                  style={[
                    styles.visibilityText,
                    visibility === "class" && styles.visibilityTextActive,
                  ]}
                >
                  Lớp học
                </Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={[
                  styles.visibilityOption,
                  visibility === "community" && styles.visibilityOptionActive,
                ]}
                onPress={() => setVisibility("community")}
              >
                <Ionicons
                  name="globe-outline"
                  size={18}
                  color={visibility === "community" ? colors.white : colors.muted}
                />
                <Text
                  style={[
                    styles.visibilityText,
                    visibility === "community" && styles.visibilityTextActive,
                  ]}
                >
                  Cộng đồng
                </Text>
              </TouchableOpacity>
            </View>

            {/* Class Selection (only for class visibility) */}
            {visibility === "class" && (
              <>
                <Text style={styles.label}>Chọn lớp *</Text>
                <TouchableOpacity
                  style={styles.classPickerButton}
                  onPress={() => setShowClassPicker(true)}
                >
                  <Text style={styles.classPickerText}>
                    {selectedClasses.length > 0
                      ? `Đã chọn ${selectedClasses.length} lớp`
                      : "Chọn lớp..."}
                  </Text>
                  <Ionicons name="chevron-down" size={20} color={colors.muted} />
                </TouchableOpacity>
              </>
            )}
          </ScrollView>

          <TouchableOpacity
            style={[styles.submitButton, isLoading && { opacity: 0.7 }]}
            onPress={handleSubmit}
            disabled={isLoading}
          >
            {isLoading ? (
              <ActivityIndicator color={colors.white} />
            ) : (
              <>
                <Ionicons name="cloud-upload" size={20} color={colors.white} />
                <Text style={styles.submitButtonText}>Tải lên</Text>
              </>
            )}
          </TouchableOpacity>

          {/* Class Picker Modal */}
          <Modal visible={showClassPicker} transparent animationType="fade">
            <TouchableOpacity
              style={styles.pickerOverlay}
              activeOpacity={1}
              onPress={() => setShowClassPicker(false)}
            >
              <View style={styles.pickerList}>
                <Text style={styles.pickerTitle}>Chọn lớp</Text>
                <FlatList
                  data={classes}
                  keyExtractor={(item) => item._id}
                  renderItem={({ item }) => (
                    <TouchableOpacity
                      style={styles.pickerItem}
                      onPress={() => toggleClass(item._id)}
                    >
                      <Text style={styles.pickerItemText}>{item.name}</Text>
                      <Ionicons
                        name={
                          selectedClasses.includes(item._id)
                            ? "checkbox"
                            : "square-outline"
                        }
                        size={22}
                        color={
                          selectedClasses.includes(item._id)
                            ? colors.brand
                            : colors.muted
                        }
                      />
                    </TouchableOpacity>
                  )}
                />
                <TouchableOpacity
                  style={styles.pickerDone}
                  onPress={() => setShowClassPicker(false)}
                >
                  <Text style={styles.pickerDoneText}>Xong</Text>
                </TouchableOpacity>
              </View>
            </TouchableOpacity>
          </Modal>
        </View>
      </View>
    </Modal>
  );
}

// Role gate lives in its own component: returning early inside the screen,
// before its useEffect/useCallback, broke the Rules of Hooks (hook count
// changes when the role changes, e.g. after switching accounts).
export default function MaterialsScreen() {
  const role = useAuthStore((s) => s.user?.role);
  if (role !== "teacher" && role !== "student") {
    return <Redirect href="/(tabs)" />;
  }
  return <MaterialsContent />;
}

function MaterialsContent() {
  const { user } = useAuthStore();
  const [openingId, setOpeningId] = useState<string | null>(null);
  const { classes, fetchClasses } = useClassesStore();
  const [documents, setDocuments] = useState<Document[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [filter, setFilter] = useState<"all" | "class" | "community">("all");
  const [showUploadModal, setShowUploadModal] = useState(false);
  const [isUploading, setIsUploading] = useState(false);

  const isTeacher = user?.role === "teacher";
  const isStudent = user?.role === "student";

  useEffect(() => {
    if (isTeacher) {
      fetchClasses();
    }
    loadDocuments();
  }, []);

  const loadDocuments = async () => {
    try {
      if (!refreshing) setLoading(true);
      setError(null);
      const data = isTeacher
        ? await documentsApi.getMyDocuments()
        : await documentsApi.getForStudent();
      setDocuments(data);
    } catch (err: any) {
      console.error("Error loading documents:", err);
      setError(friendlyError(err, "Không tải được tài liệu"));
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  };

  const onRefresh = useCallback(() => {
    setRefreshing(true);
    loadDocuments();
  }, []);

  const handleUpload = async (data: {
    file: DocumentPicker.DocumentPickerAsset;
    title: string;
    description?: string;
    classIds?: string[];
    visibility: "class" | "community";
  }) => {
    try {
      setIsUploading(true);
      await documentsApi.uploadDocument(data);
      setShowUploadModal(false);
      loadDocuments();
      Alert.alert("Thành công", "Đã tải lên tài liệu");
    } catch (err: any) {
      Alert.alert(
        "Chưa tải lên được tài liệu",
        documentErrorMessage(err) ?? friendlyError(err, "Không thể tải lên tài liệu"),
      );
    } finally {
      setIsUploading(false);
    }
  };

  const handleDelete = (doc: Document) => {
    Alert.alert(
      "Xác nhận xóa",
      `Bạn có chắc muốn xóa tài liệu "${doc.title}"?`,
      [
        { text: "Hủy", style: "cancel" },
        {
          text: "Xóa",
          style: "destructive",
          onPress: async () => {
            try {
              await documentsApi.deleteDocument(doc._id);
              loadDocuments();
              Alert.alert("Thành công", "Đã xóa tài liệu");
            } catch (err: any) {
              Alert.alert("Lỗi", friendlyError(err, "Không thể xóa tài liệu"));
            }
          },
        },
      ]
    );
  };

  /**
   * Uploaded files are downloaded with the Bearer header into the app cache
   * (the server counts the download), then opened with an app on the phone.
   * External http(s) links open in the browser.
   */
  const handleDownload = async (doc: Document) => {
    if (openingId) return;
    const target = documentTarget(doc);
    if (!target) {
      Alert.alert("Không mở được tài liệu", "Tài liệu này không có file hoặc link hợp lệ.");
      return;
    }
    setOpeningId(doc._id);
    try {
      if (target.kind === "link") {
        await Linking.openURL(target.url).catch(() => {
          // RN's own English text ("Could not open URL …") is not for users
          throw new Error("Không mở được link tài liệu. Kiểm tra máy đã có trình duyệt rồi thử lại.");
        });
        documentsApi.incrementDownload(doc._id).catch(() => {});
      } else {
        await openPrivateFile(target.path, {
          cacheFolder: "documents",
          key: target.key,
          nameHint: target.nameHint,
        });
      }
      // The server counted this download: show it without reloading the list
      setDocuments((list) =>
        list.map((d) => (d._id === doc._id ? { ...d, downloadCount: (d.downloadCount || 0) + 1 } : d)),
      );
    } catch (err: any) {
      Alert.alert(
        "Không mở được tài liệu",
        // Keeps our Vietnamese messages; any English text → the fallback
        friendlyError(err, "Không mở được tài liệu. Vui lòng thử lại."),
      );
    } finally {
      setOpeningId(null);
    }
  };

  const getFileType = (fileName: string): string => {
    const ext = fileName?.split(".").pop()?.toUpperCase() || "FILE";
    return ext;
  };

  const getFileTone = (type: string) => {
    switch (type) {
      case "PDF":
        return tones.red;
      case "DOCX":
      case "DOC":
        return tones.brand;
      case "PPTX":
      case "PPT":
        return tones.amber;
      case "XLSX":
      case "XLS":
        return tones.green;
      default:
        return tones.gray;
    }
  };

  const formatDate = formatDateVN;

  const filteredDocuments = documents.filter((doc) => {
    if (filter === "all") return true;
    return doc.visibility === filter;
  });

  // Get teacher's classes
  const teacherClasses = classes.filter(
    (c: any) =>
      c.teacherId?._id === user?._id ||
      c.teacherId === user?._id
  );

  return (
    <SafeAreaView style={styles.container} edges={["left", "right"]}>
      {/* FAB for Teacher Upload */}
      {isTeacher && (
        <TouchableOpacity
          style={styles.fab}
          onPress={() => setShowUploadModal(true)}
          accessibilityRole="button"
          accessibilityLabel="Thêm mới"
        >
          <Ionicons name="add" size={28} color={colors.white} />
        </TouchableOpacity>
      )}

      <ScrollView
        style={styles.scroll}
        contentContainerStyle={styles.scrollContent}
        showsVerticalScrollIndicator={false}
        refreshControl={
          <RefreshControl refreshing={refreshing} onRefresh={onRefresh} />
        }
      >
        <View style={styles.header}>
          <View style={styles.headerIconBg}>
            <Ionicons name="document-text" size={22} color={colors.brand} />
          </View>
          <View style={styles.headerText}>
            <Text style={styles.title}>Tài liệu học tập</Text>
            <Text style={styles.subtitle}>
              {isTeacher
                ? "Quản lý tài liệu giảng dạy"
                : "Tài liệu từ giáo viên"}
            </Text>
          </View>
        </View>

        {/* Filter Tabs */}
        {!loading && documents.length > 0 && (
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            style={styles.filterContainer}
            contentContainerStyle={styles.filterContent}
          >
            <TouchableOpacity
              style={[
                styles.filterTab,
                filter === "all" && styles.filterTabActive,
              ]}
              onPress={() => setFilter("all")}
            >
              <Text
                style={[
                  styles.filterTabText,
                  filter === "all" && styles.filterTabTextActive,
                ]}
              >
                Tất cả ({documents.length})
              </Text>
            </TouchableOpacity>

            <TouchableOpacity
              style={[
                styles.filterTab,
                filter === "class" && styles.filterTabActive,
              ]}
              onPress={() => setFilter("class")}
            >
              <IconText
                icon="lock-closed"
                size={14}
                style={[
                  styles.filterTabText,
                  filter === "class" && styles.filterTabTextActive,
                ]}
              >
                Lớp học (
                {documents.filter((d) => d.visibility === "class").length})
              </IconText>
            </TouchableOpacity>

            <TouchableOpacity
              style={[
                styles.filterTab,
                filter === "community" && styles.filterTabActive,
              ]}
              onPress={() => setFilter("community")}
            >
              <IconText
                icon="globe"
                size={14}
                style={[
                  styles.filterTabText,
                  filter === "community" && styles.filterTabTextActive,
                ]}
              >
                Cộng đồng (
                {documents.filter((d) => d.visibility === "community").length})
              </IconText>
            </TouchableOpacity>
          </ScrollView>
        )}

        {loading && !refreshing ? (
          <View style={styles.centerContainer}>
            <ActivityIndicator size="large" color={colors.brand} />
            <Text style={styles.loadingText}>Đang tải tài liệu...</Text>
          </View>
        ) : error ? (
          <View style={styles.centerContainer}>
            <Ionicons name="alert-circle" size={48} color={colors.red} />
            <Text style={styles.errorText}>{error}</Text>
            <TouchableOpacity
              style={styles.retryButton}
              onPress={loadDocuments}
            >
              <Text style={styles.retryButtonText}>Thử lại</Text>
            </TouchableOpacity>
          </View>
        ) : filteredDocuments.length === 0 ? (
          <View style={styles.centerContainer}>
            <Ionicons name="folder-open-outline" size={64} color={colors.muted} />
            <Text style={styles.emptyText}>
              {filter === "all"
                ? isTeacher
                  ? "Chưa có tài liệu nào. Nhấn + để tải lên!"
                  : "Chưa có tài liệu nào"
                : "Không tìm thấy tài liệu trong mục này"}
            </Text>
          </View>
        ) : (
          filteredDocuments.map((doc) => {
            const fileType = getFileType(
              doc.originalFileName || doc.fileUrl
            );
            const tone = getFileTone(fileType);

            return (
              <View key={doc._id} style={styles.documentCard}>
                <TouchableOpacity
                  style={styles.documentContent}
                  activeOpacity={0.7}
                  onPress={() => handleDownload(doc)}
                >
                  <View
                    style={[styles.documentIcon, { backgroundColor: tone.soft }]}
                  >
                    <Text style={[styles.documentIconText, { color: tone.color }]}>
                      {fileType}
                    </Text>
                  </View>
                  <View style={styles.documentInfo}>
                    <Text style={styles.documentName} numberOfLines={1}>
                      {doc.title}
                    </Text>
                    <Text style={styles.documentMeta} numberOfLines={1}>
                      {doc.downloadCount} lượt tải • {formatDate(doc.createdAt)}
                    </Text>
                    {doc.classIds && doc.classIds.length > 0 && (
                      <Text style={styles.documentClass} numberOfLines={1}>
                        {doc.classIds.map((c) => c.name).join(", ")}
                      </Text>
                    )}
                    {doc.visibility === "community" && (
                      <IconText icon="globe" size={12} style={styles.communityBadge}>
                        Cộng đồng
                      </IconText>
                    )}
                  </View>
                </TouchableOpacity>

                <View style={styles.documentActions}>
                  <TouchableOpacity
                    style={styles.downloadButton}
                    onPress={() => handleDownload(doc)}
                    disabled={!!openingId}
                    accessibilityRole="button"
                    accessibilityLabel="Tải xuống"
                    accessibilityState={{ busy: openingId === doc._id }}
                  >
                    {openingId === doc._id ? (
                      <ActivityIndicator size="small" color={colors.brand} />
                    ) : (
                      <Ionicons name="download-outline" size={20} color={colors.brand} />
                    )}
                  </TouchableOpacity>
                  {isTeacher && (
                    <TouchableOpacity
                      style={styles.deleteButton}
                      onPress={() => handleDelete(doc)}
                      accessibilityRole="button"
                      accessibilityLabel="Xóa"
                    >
                      <Ionicons name="trash-outline" size={20} color={colors.red} />
                    </TouchableOpacity>
                  )}
                </View>
              </View>
            );
          })
        )}
      </ScrollView>

      {/* Upload Modal */}
      {isTeacher && (
        <UploadModal
          visible={showUploadModal}
          onClose={() => setShowUploadModal(false)}
          onSubmit={handleUpload}
          classes={teacherClasses}
          isLoading={isUploading}
        />
      )}
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: colors.page,
  },
  scroll: {
    flex: 1,
  },
  scrollContent: {
    padding: 16,
    paddingBottom: 32,
  },
  header: {
    flexDirection: "row",
    alignItems: "center",
    marginBottom: 20,
    backgroundColor: colors.white,
    borderRadius: 16,
    padding: 16,
    shadowColor: "#000",
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.05,
    shadowRadius: 8,
    elevation: 2,
  },
  headerIconBg: {
    width: 44,
    height: 44,
    borderRadius: 12,
    backgroundColor: colors.brandSoft,
    justifyContent: "center",
    alignItems: "center",
    marginRight: 12,
  },
  headerText: {
    flex: 1,
  },
  title: {
    fontSize: 18,
    fontWeight: "700",
    color: colors.ink,
    marginBottom: 4,
  },
  subtitle: {
    fontSize: 13,
    color: colors.muted,
  },
  centerContainer: {
    flex: 1,
    justifyContent: "center",
    alignItems: "center",
    paddingVertical: 60,
  },
  loadingText: {
    marginTop: 12,
    fontSize: 14,
    color: colors.muted,
  },
  errorText: {
    marginTop: 12,
    fontSize: 14,
    color: colors.red,
    textAlign: "center",
  },
  retryButton: {
    marginTop: 16,
    paddingHorizontal: 24,
    paddingVertical: 10,
    backgroundColor: colors.brand,
    borderRadius: 8,
  },
  retryButtonText: {
    color: colors.white,
    fontSize: 14,
    fontWeight: "600",
  },
  emptyText: {
    marginTop: 12,
    fontSize: 14,
    color: colors.muted,
    textAlign: "center",
  },
  documentCard: {
    flexDirection: "row",
    alignItems: "center",
    backgroundColor: colors.white,
    borderRadius: 16,
    padding: 16,
    marginBottom: 12,
    shadowColor: "#000",
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.05,
    shadowRadius: 8,
    elevation: 2,
  },
  documentIcon: {
    width: 48,
    height: 48,
    borderRadius: 12,
    justifyContent: "center",
    alignItems: "center",
    marginRight: 16,
  },
  documentIconText: {
    fontSize: 11,
    fontWeight: "bold",
  },
  documentInfo: {
    flex: 1,
    marginRight: 12,
  },
  documentName: {
    fontSize: 15,
    fontWeight: "600",
    color: colors.ink,
    marginBottom: 4,
  },
  documentMeta: {
    fontSize: 12,
    color: colors.muted,
    marginBottom: 2,
  },
  documentClass: {
    fontSize: 12,
    color: colors.brandDark,
    fontWeight: "500",
  },
  communityBadge: {
    fontSize: 11,
    color: colors.violet,
    marginTop: 2,
  },
  downloadButton: {
    padding: 8,
    borderRadius: 8,
    backgroundColor: colors.brandSoft,
  },
  filterContainer: {
    maxHeight: 54,
    marginBottom: 12,
  },
  filterContent: {
    paddingHorizontal: 16,
    paddingBottom: 8,
  },
  filterTab: {
    minHeight: 44,
    justifyContent: "center",
    paddingHorizontal: 16,
    paddingVertical: 8,
    backgroundColor: colors.page,
    borderRadius: 20,
    marginRight: 8,
    borderWidth: 1,
    borderColor: colors.line,
  },
  filterTabActive: {
    backgroundColor: colors.brand,
    borderColor: colors.brand,
  },
  filterTabText: {
    fontSize: 13,
    fontWeight: "500",
    color: colors.muted,
  },
  filterTabTextActive: {
    color: colors.white,
    fontWeight: "600",
  },

  // FAB
  fab: {
    position: "absolute",
    right: 20,
    bottom: 80,
    width: 56,
    height: 56,
    borderRadius: 28,
    backgroundColor: colors.brand,
    justifyContent: "center",
    alignItems: "center",
    zIndex: 100,
    shadowColor: colors.brand,
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.3,
    shadowRadius: 8,
    elevation: 6,
  },

  // Document card updates
  documentContent: {
    flex: 1,
    flexDirection: "row",
    alignItems: "center",
  },
  documentActions: {
    flexDirection: "row",
    gap: 8,
  },
  deleteButton: {
    padding: 8,
    borderRadius: 8,
    backgroundColor: colors.redSoft,
  },

  // Modal styles
  modalOverlay: {
    flex: 1,
    backgroundColor: "rgba(0,0,0,0.5)",
    justifyContent: "flex-end",
  },
  modalContainer: {
    backgroundColor: colors.white,
    borderTopLeftRadius: 20,
    borderTopRightRadius: 20,
    maxHeight: "90%",
    paddingBottom: 20,
  },
  modalHeader: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    padding: 16,
    borderBottomWidth: 1,
    borderBottomColor: colors.line,
  },
  modalTitle: {
    fontSize: 18,
    fontWeight: "600",
    color: colors.ink,
  },
  modalForm: {
    padding: 16,
    maxHeight: 400,
  },
  label: {
    fontSize: 14,
    fontWeight: "500",
    color: colors.ink,
    marginBottom: 6,
    marginTop: 12,
  },
  input: {
    backgroundColor: colors.page,
    borderWidth: 1,
    borderColor: colors.line,
    borderRadius: 8,
    padding: 12,
    fontSize: 15,
    color: colors.ink,
  },
  textArea: {
    height: 80,
    textAlignVertical: "top",
  },
  fileButton: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    backgroundColor: colors.page,
    borderWidth: 1,
    borderColor: colors.line,
    borderRadius: 8,
    padding: 16,
    borderStyle: "dashed",
  },
  fileButtonText: {
    fontSize: 14,
    color: colors.muted,
    flex: 1,
  },
  visibilityToggle: {
    flexDirection: "row",
    gap: 12,
  },
  visibilityOption: {
    flex: 1,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
    padding: 12,
    borderRadius: 8,
    backgroundColor: colors.page,
    borderWidth: 1,
    borderColor: colors.line,
  },
  visibilityOptionActive: {
    backgroundColor: colors.brand,
    borderColor: colors.brand,
  },
  visibilityText: {
    fontSize: 14,
    fontWeight: "500",
    color: colors.muted,
  },
  visibilityTextActive: {
    color: colors.white,
  },
  classPickerButton: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    backgroundColor: colors.page,
    borderWidth: 1,
    borderColor: colors.line,
    borderRadius: 8,
    padding: 12,
  },
  classPickerText: {
    fontSize: 15,
    color: colors.muted,
  },
  submitButton: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
    backgroundColor: colors.brand,
    margin: 16,
    padding: 16,
    borderRadius: 12,
  },
  submitButtonText: {
    color: colors.white,
    fontSize: 16,
    fontWeight: "600",
  },
  pickerOverlay: {
    flex: 1,
    backgroundColor: "rgba(0,0,0,0.5)",
    justifyContent: "center",
    padding: 20,
  },
  pickerList: {
    backgroundColor: colors.white,
    borderRadius: 12,
    maxHeight: 350,
    padding: 8,
  },
  pickerTitle: {
    fontSize: 16,
    fontWeight: "600",
    color: colors.ink,
    padding: 12,
    borderBottomWidth: 1,
    borderBottomColor: colors.line,
  },
  pickerItem: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    padding: 14,
    borderBottomWidth: 1,
    borderBottomColor: colors.line,
  },
  pickerItemText: {
    fontSize: 15,
    color: colors.ink,
  },
  pickerDone: {
    padding: 14,
    alignItems: "center",
    borderTopWidth: 1,
    borderTopColor: colors.line,
    marginTop: 8,
  },
  pickerDoneText: {
    fontSize: 15,
    fontWeight: "600",
    color: colors.brandDark,
  },
});

