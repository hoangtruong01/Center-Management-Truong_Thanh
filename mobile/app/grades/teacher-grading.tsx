import { useState, useEffect, useCallback, useMemo } from "react";
import { checkMaxScore, checkScore, parseScoreText } from "@/lib/grade-input";
import { goBack } from "@/lib/navigation/go-back";
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  TouchableOpacity,
  RefreshControl,
  Modal,
  TextInput,
  FlatList,
  Alert,
  ActivityIndicator,
  KeyboardAvoidingView,
  Platform,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { friendlyError } from "@/lib/errors";
import { formatDateVN } from "@/lib/format/date";
import { Ionicons } from "@expo/vector-icons";
import { useAuthStore, useClassesStore, Class } from "@/lib/stores";
import { showDone } from "@/lib/stores/done-store";
import { colors, tones, type Tone } from "@/lib/theme/colors";

import {
  gradingService,
  GradingSheet,
  GradingSheetWithStudents,
  StudentGrade,
  GradeCategory,
  GRADE_CATEGORY_LABELS,
  CreateGradingSheetDto,
} from "@/lib/services/grading.service";

const CATEGORY_TONE: Partial<Record<GradeCategory, Tone>> = {
  test_15p: "green",
  test_30p: "brand",
  giua_ky: "violet",
  cuoi_ky: "amber",
};
const categoryTone = (category: GradeCategory) => tones[CATEGORY_TONE[category] ?? "gray"];

// Format date
const formatDate = formatDateVN;

// Create Grading Sheet Modal
function CreateSheetModal({
  visible,
  onClose,
  onSubmit,
  classes,
  isLoading,
}: {
  visible: boolean;
  onClose: () => void;
  onSubmit: (data: CreateGradingSheetDto) => void;
  classes: Class[];
  isLoading: boolean;
}) {
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [selectedClass, setSelectedClass] = useState<string>("");
  const [category, setCategory] = useState<GradeCategory>("test_15p");
  const [maxScore, setMaxScore] = useState("10");
  const [showClassPicker, setShowClassPicker] = useState(false);
  const [showCategoryPicker, setShowCategoryPicker] = useState(false);

  const handleSubmit = () => {
    if (!title.trim() || !selectedClass) {
      Alert.alert("Lỗi", "Vui lòng nhập tiêu đề và chọn lớp");
      return;
    }
    // Previously an invalid value silently became 10; tell the teacher instead.
    const max = checkMaxScore(maxScore);
    if (!max.ok) {
      Alert.alert("Lỗi", max.error);
      return;
    }
    onSubmit({
      title: title.trim(),
      description: description.trim() || undefined,
      classId: selectedClass,
      category,
      maxScore: max.value as number,
    });
  };

  const resetForm = () => {
    setTitle("");
    setDescription("");
    setSelectedClass("");
    setCategory("test_15p");
    setMaxScore("10");
  };

  const handleClose = () => {
    resetForm();
    onClose();
  };

  const selectedClassName =
    classes.find((c) => c._id === selectedClass)?.name || "Chọn lớp";

  return (
    <Modal visible={visible} animationType="slide" transparent>
      <View style={styles.modalOverlay}>
        <KeyboardAvoidingView
          behavior={Platform.OS === "ios" ? "padding" : undefined}
          style={styles.createModalContainer}
        >
          <View style={styles.createModalHeader}>
            <Text style={styles.createModalTitle}>Tạo bảng điểm mới</Text>
            <TouchableOpacity onPress={handleClose} accessibilityRole="button" accessibilityLabel="Đóng">
              <Ionicons name="close" size={24} color={colors.muted} />
            </TouchableOpacity>
          </View>

          <ScrollView style={styles.createModalForm}>
            {/* Title */}
            <Text style={styles.label}>Tiêu đề *</Text>
            <TextInput
              style={styles.input}
              placeholder="VD: Kiểm tra 15p - Chương 1"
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

            {/* Class Picker */}
            <Text style={styles.label}>Lớp *</Text>
            <TouchableOpacity
              style={styles.pickerButton}
              onPress={() => setShowClassPicker(true)}
            >
              <Text
                style={[
                  styles.pickerButtonText,
                  !selectedClass && { color: colors.muted },
                ]}
              >
                {selectedClassName}
              </Text>
              <Ionicons name="chevron-down" size={20} color={colors.muted} />
            </TouchableOpacity>

            {/* Category Picker */}
            <Text style={styles.label}>Loại bài kiểm tra *</Text>
            <TouchableOpacity
              style={styles.pickerButton}
              onPress={() => setShowCategoryPicker(true)}
            >
              <Text style={styles.pickerButtonText}>
                {GRADE_CATEGORY_LABELS[category]}
              </Text>
              <Ionicons name="chevron-down" size={20} color={colors.muted} />
            </TouchableOpacity>

            {/* Max Score */}
            <Text style={styles.label}>Điểm tối đa</Text>
            <TextInput
              style={styles.input}
              placeholder="10"
              value={maxScore}
              onChangeText={setMaxScore}
              keyboardType="decimal-pad"
              placeholderTextColor={colors.muted}
            />
          </ScrollView>

          <TouchableOpacity
            style={[styles.submitButton, isLoading && { opacity: 0.7 }]}
            onPress={handleSubmit}
            disabled={isLoading}
          >
            {isLoading ? (
              <ActivityIndicator color={colors.white} />
            ) : (
              <Text style={styles.submitButtonText}>Tạo bảng điểm</Text>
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
                <FlatList
                  data={classes}
                  keyExtractor={(item) => item._id}
                  renderItem={({ item }) => (
                    <TouchableOpacity
                      style={styles.pickerItem}
                      onPress={() => {
                        setSelectedClass(item._id);
                        setShowClassPicker(false);
                      }}
                    >
                      <Text style={styles.pickerItemText}>{item.name}</Text>
                      {selectedClass === item._id && (
                        <Ionicons name="checkmark" size={20} color={colors.brand} />
                      )}
                    </TouchableOpacity>
                  )}
                />
              </View>
            </TouchableOpacity>
          </Modal>

          {/* Category Picker Modal */}
          <Modal visible={showCategoryPicker} transparent animationType="fade">
            <TouchableOpacity
              style={styles.pickerOverlay}
              activeOpacity={1}
              onPress={() => setShowCategoryPicker(false)}
            >
              <View style={styles.pickerList}>
                {(Object.keys(GRADE_CATEGORY_LABELS) as GradeCategory[]).map(
                  (key) => (
                    <TouchableOpacity
                      key={key}
                      style={styles.pickerItem}
                      onPress={() => {
                        setCategory(key);
                        setShowCategoryPicker(false);
                      }}
                    >
                      <Text style={styles.pickerItemText}>
                        {GRADE_CATEGORY_LABELS[key]}
                      </Text>
                      {category === key && (
                        <Ionicons name="checkmark" size={20} color={colors.brand} />
                      )}
                    </TouchableOpacity>
                  ),
                )}
              </View>
            </TouchableOpacity>
          </Modal>
        </KeyboardAvoidingView>
      </View>
    </Modal>
  );
}

// Grade Students Modal
function GradeStudentsModal({
  visible,
  onClose,
  sheetData,
  onSave,
  isLoading,
}: {
  visible: boolean;
  onClose: () => void;
  sheetData: GradingSheetWithStudents | null;
  onSave: (
    grades: { studentId: string; score: number; feedback?: string }[],
  ) => void;
  isLoading: boolean;
}) {
  const [studentGrades, setStudentGrades] = useState<
    Record<string, { score: string; feedback: string }>
  >({});

  useEffect(() => {
    if (sheetData?.students) {
      const initial: Record<string, { score: string; feedback: string }> = {};
      sheetData.students.forEach((s) => {
        initial[s._id] = {
          score: s.score !== null ? s.score.toString() : "",
          feedback: s.feedback || "",
        };
      });
      setStudentGrades(initial);
    }
  }, [sheetData]);

  const maxScoreOfSheet = sheetData?.gradingSheet.maxScore ?? 10;

  // Per-row validation, shown under each input as the teacher types
  const scoreErrors = useMemo(() => {
    const errors: Record<string, string> = {};
    Object.entries(studentGrades).forEach(([studentId, g]) => {
      const check = checkScore(g?.score ?? "", maxScoreOfSheet);
      if (!check.ok) errors[studentId] = check.error;
    });
    return errors;
  }, [studentGrades, maxScoreOfSheet]);

  const handleSave = () => {
    if (!sheetData) return;

    const invalidIds = Object.keys(scoreErrors);
    if (invalidIds.length > 0) {
      const names = sheetData.students
        .filter((s) => scoreErrors[s._id])
        .slice(0, 3)
        .map((s) => `• ${s.name}: ${scoreErrors[s._id]}`)
        .join("\n");
      const more =
        invalidIds.length > 3 ? `\n… và ${invalidIds.length - 3} học sinh khác` : "";
      Alert.alert(
        "Điểm chưa hợp lệ",
        `Vui lòng sửa ${invalidIds.length} ô điểm:\n${names}${more}`,
      );
      return;
    }

    const grades = Object.entries(studentGrades)
      .filter(([_, g]) => g.score.trim() !== "")
      .map(([studentId, g]) => ({
        studentId,
        score: parseScoreText(g.score),
        feedback: g.feedback || undefined,
      }));

    if (grades.length === 0) {
      Alert.alert("Lỗi", "Vui lòng nhập điểm cho ít nhất một học sinh");
      return;
    }

    onSave(grades);
  };

  if (!sheetData) return null;

  return (
    <Modal visible={visible} animationType="slide">
      <SafeAreaView style={styles.gradeModalContainer} edges={["top"]}>
        <View style={styles.gradeModalHeader}>
          <TouchableOpacity onPress={onClose} style={styles.backButton} accessibilityRole="button" accessibilityLabel="Quay lại">
            <Ionicons name="arrow-back" size={24} color={colors.ink} />
          </TouchableOpacity>
          <View style={{ flex: 1 }}>
            <Text style={styles.gradeModalTitle} numberOfLines={1}>
              {sheetData.gradingSheet.title}
            </Text>
            <Text style={styles.gradeModalSubtitle}>
              {sheetData.gradingSheet.classId.name} • {sheetData.summary.graded}
              /{sheetData.summary.total} đã chấm
            </Text>
          </View>
        </View>

        <FlatList
          data={sheetData.students}
          keyExtractor={(item) => item._id}
          contentContainerStyle={styles.studentsList}
          renderItem={({ item }) => (
            <View style={styles.studentGradeCard}>
              <View style={styles.studentInfo}>
                <View style={[styles.studentAvatar, { backgroundColor: tones[item.graded ? "green" : "gray"].soft }]}>
                  <Text style={[styles.studentAvatarText, { color: tones[item.graded ? "green" : "gray"].color }]}>
                    {item.name.charAt(0).toUpperCase()}
                  </Text>
                </View>
                <View style={{ flex: 1 }}>
                  <Text style={styles.studentName}>{item.name}</Text>
                  <Text style={styles.studentEmail}>{item.email}</Text>
                </View>
              </View>

              <View style={styles.gradeInputRow}>
                <View
                  style={[
                    styles.scoreInputContainer,
                    scoreErrors[item._id] && styles.scoreInputContainerError,
                  ]}
                >
                  <Text style={styles.scoreLabel}>Điểm</Text>
                  <TextInput
                    style={styles.scoreInput}
                    placeholder="--"
                    value={studentGrades[item._id]?.score || ""}
                    onChangeText={(v) =>
                      setStudentGrades((prev) => ({
                        ...prev,
                        [item._id]: { ...prev[item._id], score: v },
                      }))
                    }
                    keyboardType="decimal-pad"
                    placeholderTextColor={colors.muted}
                    accessibilityLabel={`Điểm của ${item.name}`}
                  />
                  <Text style={styles.maxScoreText}>
                    /{sheetData.gradingSheet.maxScore}
                  </Text>
                </View>

                <TextInput
                  style={styles.feedbackInput}
                  placeholder="Nhận xét..."
                  value={studentGrades[item._id]?.feedback || ""}
                  onChangeText={(v) =>
                    setStudentGrades((prev) => ({
                      ...prev,
                      [item._id]: { ...prev[item._id], feedback: v },
                    }))
                  }
                  placeholderTextColor={colors.muted}
                />
              </View>
              {scoreErrors[item._id] && (
                <Text style={styles.scoreErrorText}>
                  {scoreErrors[item._id]}
                </Text>
              )}
            </View>
          )}
        />

        <View style={styles.gradeModalFooter}>
          <TouchableOpacity
            style={[styles.saveButton, isLoading && { opacity: 0.7 }]}
            onPress={handleSave}
            disabled={isLoading}
          >
            {isLoading ? (
              <ActivityIndicator color={colors.white} />
            ) : (
              <>
                <Ionicons name="checkmark-circle" size={20} color={colors.white} />
                <Text style={styles.saveButtonText}>Lưu điểm</Text>
              </>
            )}
          </TouchableOpacity>
        </View>
      </SafeAreaView>
    </Modal>
  );
}

export default function TeacherGradingScreen() {
  const { user } = useAuthStore();
  const { classes, fetchClasses } = useClassesStore();
  const [sheets, setSheets] = useState<GradingSheet[]>([]);
  const [loading, setLoading] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [showCreateModal, setShowCreateModal] = useState(false);
  const [showGradeModal, setShowGradeModal] = useState(false);
  const [selectedSheet, setSelectedSheet] =
    useState<GradingSheetWithStudents | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  const fetchSheets = useCallback(async () => {
    try {
      if (!refreshing) setLoading(true);
      const data = await gradingService.getGradingSheets();
      setSheets(data);
    } catch (error) {
      console.error("Error fetching grading sheets:", error);
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [refreshing]);

  const isTeacher = user?.role === "teacher";
  useEffect(() => {
    if (!isTeacher) return;
    fetchClasses();
    fetchSheets();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isTeacher]);

  // Check if user is teacher
  if (!isTeacher) {
    return (
      <SafeAreaView style={styles.container} edges={["top", "left", "right"]}>
        <View style={styles.notTeacher}>
          <Ionicons name="close-circle" size={64} color={colors.red} />
          <Text style={styles.notTeacherText}>
            Chức năng này chỉ dành cho giáo viên
          </Text>
          <TouchableOpacity
            style={styles.goBackButton}
            onPress={() => goBack()}
          >
            <Text style={styles.goBackButtonText}>Quay lại</Text>
          </TouchableOpacity>
        </View>
      </SafeAreaView>
    );
  }

  const onRefresh = () => {
    setRefreshing(true);
    fetchSheets();
  };

  const handleCreateSheet = async (data: CreateGradingSheetDto) => {
    try {
      setIsSubmitting(true);
      await gradingService.createGradingSheet(data);
      setShowCreateModal(false);
      fetchSheets();
      showDone("Đã tạo bảng điểm mới");
    } catch (error: any) {
      Alert.alert("Lỗi", friendlyError(error, "Không thể tạo bảng điểm"));
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleOpenSheet = async (sheet: GradingSheet) => {
    try {
      setLoading(true);
      const data = await gradingService.getGradingSheetWithStudents(sheet._id);
      setSelectedSheet(data);
      setShowGradeModal(true);
    } catch (error: any) {
      Alert.alert("Lỗi", friendlyError(error, "Không thể mở bảng điểm"));
    } finally {
      setLoading(false);
    }
  };

  const handleSaveGrades = async (
    grades: { studentId: string; score: number; feedback?: string }[],
  ) => {
    if (!selectedSheet) return;

    try {
      setIsSubmitting(true);
      await gradingService.bulkGradeStudents(selectedSheet.gradingSheet._id, {
        grades,
      });
      setShowGradeModal(false);
      setSelectedSheet(null);
      fetchSheets();
      showDone("Đã lưu điểm");
    } catch (error: any) {
      Alert.alert("Lỗi", friendlyError(error, "Không thể lưu điểm"));
    } finally {
      setIsSubmitting(false);
    }
  };

  // Filter classes for teacher
  const teacherClasses = classes.filter((c) => {
    const teacherId =
      typeof c.teacherId === "object" && c.teacherId !== null
        ? (c.teacherId as any)._id
        : c.teacherId;
    return teacherId === user?._id || c.teacher?._id === user?._id;
  });

  return (
    <SafeAreaView style={styles.container} edges={["top", "left", "right"]}>
      {/* Header */}
      <View style={styles.header}>
        <TouchableOpacity
          onPress={() => goBack()}
          style={styles.backButton}
          accessibilityRole="button"
          accessibilityLabel="Quay lại"
        >
          <Ionicons name="arrow-back" size={24} color={colors.ink} />
        </TouchableOpacity>
        <Text style={styles.headerTitle}>Chấm điểm</Text>
        <TouchableOpacity
          style={styles.addButton}
          onPress={() => setShowCreateModal(true)}
          accessibilityRole="button"
          accessibilityLabel="Thêm mới"
        >
          <Ionicons name="add" size={24} color={colors.white} />
        </TouchableOpacity>
      </View>

      {/* Stats Summary */}
      <View style={styles.statsContainer}>
        <View style={styles.statCard}>
          <Text style={styles.statValue}>{sheets.length}</Text>
          <Text style={styles.statLabel}>Bảng điểm</Text>
        </View>
        <View style={styles.statCard}>
          <Text style={styles.statValue}>{teacherClasses.length}</Text>
          <Text style={styles.statLabel}>Lớp dạy</Text>
        </View>
      </View>

      {/* Sheets List */}
      {loading && !refreshing ? (
        <View style={styles.loadingContainer}>
          <ActivityIndicator size="large" color={colors.brand} />
        </View>
      ) : sheets.length === 0 ? (
        <View style={styles.emptyContainer}>
          <Ionicons name="document-text-outline" size={64} color={colors.muted} />
          <Text style={styles.emptyTitle}>Chưa có bảng điểm</Text>
          <Text style={styles.emptySubtitle}>Nhấn + để tạo bảng điểm mới</Text>
        </View>
      ) : (
        <ScrollView
          style={styles.scrollView}
          showsVerticalScrollIndicator={false}
          refreshControl={
            <RefreshControl refreshing={refreshing} onRefresh={onRefresh} />
          }
        >
          <View style={styles.listContainer}>
            {sheets.map((sheet) => (
              <TouchableOpacity
                key={sheet._id}
                style={styles.sheetCard}
                onPress={() => handleOpenSheet(sheet)}
                activeOpacity={0.7}
              >
                <View style={[styles.sheetIcon, { backgroundColor: categoryTone(sheet.category).soft }]}>
                  <Ionicons name="document-text" size={24} color={categoryTone(sheet.category).color} />
                </View>

                <View style={styles.sheetInfo}>
                  <Text style={styles.sheetTitle} numberOfLines={1}>
                    {sheet.title}
                  </Text>
                  <Text style={styles.sheetClass}>{sheet.classId.name}</Text>
                  <View style={styles.sheetMeta}>
                    <View style={styles.categoryBadge}>
                      <Text style={styles.categoryBadgeText}>
                        {GRADE_CATEGORY_LABELS[sheet.category]}
                      </Text>
                    </View>
                    <Text style={styles.sheetDate}>
                      {formatDate(sheet.createdAt)}
                    </Text>
                  </View>
                </View>

                <Ionicons name="chevron-forward" size={20} color={colors.muted} />
              </TouchableOpacity>
            ))}
          </View>
        </ScrollView>
      )}

      {/* Create Modal */}
      <CreateSheetModal
        visible={showCreateModal}
        onClose={() => setShowCreateModal(false)}
        onSubmit={handleCreateSheet}
        classes={teacherClasses}
        isLoading={isSubmitting}
      />

      {/* Grade Modal */}
      <GradeStudentsModal
        visible={showGradeModal}
        onClose={() => {
          setShowGradeModal(false);
          setSelectedSheet(null);
        }}
        sheetData={selectedSheet}
        onSave={handleSaveGrades}
        isLoading={isSubmitting}
      />
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: colors.page,
  },
  header: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: 16,
    paddingVertical: 12,
    backgroundColor: colors.white,
    borderBottomWidth: 1,
    borderBottomColor: colors.line,
  },
  backButton: {
    padding: 8,
    borderRadius: 8,
    backgroundColor: colors.page,
  },
  headerTitle: {
    fontSize: 18,
    fontWeight: "bold",
    color: colors.ink,
  },
  addButton: {
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: colors.brand,
    justifyContent: "center",
    alignItems: "center",
  },
  statsContainer: {
    flexDirection: "row",
    padding: 16,
    gap: 12,
  },
  statCard: {
    flex: 1,
    backgroundColor: colors.white,
    padding: 16,
    borderRadius: 12,
    alignItems: "center",
  },
  statValue: {
    fontSize: 24,
    fontWeight: "bold",
    color: colors.brandDark,
  },
  statLabel: {
    fontSize: 13,
    color: colors.muted,
    marginTop: 4,
  },
  loadingContainer: {
    flex: 1,
    justifyContent: "center",
    alignItems: "center",
  },
  emptyContainer: {
    flex: 1,
    justifyContent: "center",
    alignItems: "center",
    paddingHorizontal: 40,
  },
  emptyTitle: {
    fontSize: 18,
    fontWeight: "600",
    color: colors.muted,
    marginTop: 16,
  },
  emptySubtitle: {
    fontSize: 14,
    color: colors.muted,
    marginTop: 8,
    textAlign: "center",
  },
  scrollView: {
    flex: 1,
  },
  listContainer: {
    padding: 16,
    paddingTop: 0,
  },
  sheetCard: {
    flexDirection: "row",
    alignItems: "center",
    backgroundColor: colors.white,
    padding: 16,
    borderRadius: 12,
    marginBottom: 12,
    shadowColor: "#000",
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.05,
    shadowRadius: 4,
    elevation: 1,
  },
  sheetIcon: {
    width: 48,
    height: 48,
    borderRadius: 12,
    justifyContent: "center",
    alignItems: "center",
    marginRight: 12,
  },
  sheetInfo: {
    flex: 1,
  },
  sheetTitle: {
    fontSize: 15,
    fontWeight: "600",
    color: colors.ink,
    marginBottom: 2,
  },
  sheetClass: {
    fontSize: 13,
    color: colors.muted,
    marginBottom: 6,
  },
  sheetMeta: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
  },
  categoryBadge: {
    backgroundColor: colors.brandSoft,
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: 4,
  },
  categoryBadgeText: {
    fontSize: 11,
    color: colors.brandDark,
    fontWeight: "500",
  },
  sheetDate: {
    fontSize: 12,
    color: colors.muted,
  },
  notTeacher: {
    flex: 1,
    justifyContent: "center",
    alignItems: "center",
    padding: 40,
  },
  notTeacherText: {
    fontSize: 16,
    color: colors.muted,
    marginTop: 16,
    textAlign: "center",
  },
  goBackButton: {
    marginTop: 20,
    backgroundColor: colors.brand,
    paddingHorizontal: 24,
    paddingVertical: 12,
    borderRadius: 8,
  },
  goBackButtonText: {
    color: colors.white,
    fontWeight: "600",
  },

  // Modal styles
  modalOverlay: {
    flex: 1,
    backgroundColor: "rgba(0,0,0,0.5)",
    justifyContent: "flex-end",
  },
  createModalContainer: {
    backgroundColor: colors.white,
    borderTopLeftRadius: 20,
    borderTopRightRadius: 20,
    maxHeight: "90%",
    paddingBottom: 20,
  },
  createModalHeader: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    padding: 16,
    borderBottomWidth: 1,
    borderBottomColor: colors.line,
  },
  createModalTitle: {
    fontSize: 18,
    fontWeight: "600",
    color: colors.ink,
  },
  createModalForm: {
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
  pickerButton: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    backgroundColor: colors.page,
    borderWidth: 1,
    borderColor: colors.line,
    borderRadius: 8,
    padding: 12,
  },
  pickerButtonText: {
    fontSize: 15,
    color: colors.ink,
  },
  submitButton: {
    backgroundColor: colors.brand,
    margin: 16,
    padding: 16,
    borderRadius: 12,
    alignItems: "center",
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
    maxHeight: 300,
    padding: 8,
  },
  pickerItem: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    padding: 16,
    borderBottomWidth: 1,
    borderBottomColor: colors.line,
  },
  pickerItemText: {
    fontSize: 15,
    color: colors.ink,
  },

  // Grade Modal styles
  gradeModalContainer: {
    flex: 1,
    backgroundColor: colors.page,
  },
  gradeModalHeader: {
    flexDirection: "row",
    alignItems: "center",
    padding: 16,
    backgroundColor: colors.white,
    borderBottomWidth: 1,
    borderBottomColor: colors.line,
  },
  gradeModalTitle: {
    fontSize: 16,
    fontWeight: "600",
    color: colors.ink,
  },
  gradeModalSubtitle: {
    fontSize: 13,
    color: colors.muted,
  },
  studentsList: {
    padding: 16,
  },
  studentGradeCard: {
    backgroundColor: colors.white,
    padding: 16,
    borderRadius: 12,
    marginBottom: 12,
  },
  studentInfo: {
    flexDirection: "row",
    alignItems: "center",
    marginBottom: 12,
  },
  studentAvatar: {
    width: 40,
    height: 40,
    borderRadius: 20,
    justifyContent: "center",
    alignItems: "center",
    marginRight: 12,
  },
  studentAvatarText: {
    fontSize: 16,
    fontWeight: "bold",
  },
  studentName: {
    fontSize: 15,
    fontWeight: "600",
    color: colors.ink,
  },
  studentEmail: {
    fontSize: 13,
    color: colors.muted,
  },
  gradeInputRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
  },
  scoreInputContainer: {
    flexDirection: "row",
    alignItems: "center",
    backgroundColor: colors.page,
    borderRadius: 8,
    paddingHorizontal: 12,
    paddingVertical: 8,
  },
  scoreInputContainerError: {
    borderWidth: 1,
    borderColor: colors.red,
    backgroundColor: colors.redSoft,
  },
  scoreErrorText: {
    marginTop: 6,
    fontSize: 12,
    color: colors.red,
  },
  scoreLabel: {
    fontSize: 13,
    color: colors.muted,
    marginRight: 8,
  },
  scoreInput: {
    width: 50,
    fontSize: 18,
    fontWeight: "600",
    color: colors.ink,
    textAlign: "center",
  },
  maxScoreText: {
    fontSize: 14,
    color: colors.muted,
  },
  feedbackInput: {
    flex: 1,
    backgroundColor: colors.page,
    borderRadius: 8,
    padding: 10,
    fontSize: 14,
    color: colors.ink,
  },
  gradeModalFooter: {
    padding: 16,
    backgroundColor: colors.white,
    borderTopWidth: 1,
    borderTopColor: colors.line,
  },
  saveButton: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: colors.brand,
    padding: 16,
    borderRadius: 12,
    gap: 8,
  },
  saveButtonText: {
    color: colors.white,
    fontSize: 16,
    fontWeight: "600",
  },
});
