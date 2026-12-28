import { toLocalDateString } from "@/lib/date";
import { useEffect, useState } from "react";
import {
  View,
  Text,
  StyleSheet,
  FlatList,
  TouchableOpacity,
  RefreshControl,
  Dimensions,
  Modal,
  ScrollView,
  Alert,
  TextInput,
  ActivityIndicator,
  KeyboardAvoidingView,
  Platform,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { friendlyError } from "@/lib/errors";
import { classFillPercent, classSizeText, hasClassLimit } from "@/lib/format/numbers";
import {
  classEditBody,
  MSG_CLASS_NAME_REQUIRED,
  MSG_CLASS_UPDATE_FAILED,
} from "@/lib/classes/edit";
import { ClassFilter, classSize, useAdminClassList } from "@/lib/classes/admin-class-list";
import { countText } from "@/lib/admin/overview";
import { LinearGradient } from "expo-linear-gradient";
import { Ionicons } from "@expo/vector-icons";
import {
  useClassesStore,
  useAuthStore,
  Class,
  useBranchesStore,
  useUsersStore,
  useChildrenStore,
} from "@/lib/stores";
import { getSubjectLabel, getSubjectStyle, SUBJECTS } from "@/lib/constants/subjects";
import { SubjectIcon, SubjectTile } from "@/components/ui/icons";
import { IconText } from "@/components/ui/IconText";
import api from "@/lib/api";
import ChildSelector from "@/components/ChildSelector";
import LoadMoreFooter from "@/components/LoadMoreFooter";
import SearchBar from "@/components/SearchBar";
import { colors } from "@/lib/theme/colors";
import DateTimePicker, {
  DateTimePickerEvent,
} from "@react-native-community/datetimepicker";

const { width } = Dimensions.get("window");

const DAYS_OF_WEEK = ["CN", "T2", "T3", "T4", "T5", "T6", "T7"];
const DAYS_OF_WEEK_FULL = [
  "Chủ nhật",
  "Thứ 2",
  "Thứ 3",
  "Thứ 4",
  "Thứ 5",
  "Thứ 6",
  "Thứ 7",
];

const GRADE_LEVELS = [
  { value: "10", label: "Lớp 10" },
  { value: "11", label: "Lớp 11" },
  { value: "12", label: "Lớp 12" },
  { value: "9", label: "Lớp 9" },
  { value: "8", label: "Lớp 8" },
  { value: "7", label: "Lớp 7" },
  { value: "6", label: "Lớp 6" },
];

export default function ClassesScreen() {
  const { classes, isLoading, fetchClasses, createClass } =
    useClassesStore();
  const { branches, fetchBranches } = useBranchesStore();
  const { users, fetchUsers } = useUsersStore();
  const { user } = useAuthStore();
  const [activeFilter, setActiveFilter] = useState<ClassFilter>("all");
  const [searchQuery, setSearchQuery] = useState("");
  const [selectedClass, setSelectedClass] = useState<Class | null>(null);
  const [isDetailVisible, setIsDetailVisible] = useState(false);
  const [isEditing, setIsEditing] = useState(false);
  const [editForm, setEditForm] = useState({
    name: "",
    maxStudents: "",
    description: "",
  });

  // Create Class Modal states
  const [isCreateVisible, setIsCreateVisible] = useState(false);
  const [isCreating, setIsCreating] = useState(false);
  const [createForm, setCreateForm] = useState({
    name: "",
    subject: "",
    grade: "",
    branchId: "",
    teacherId: "",
    description: "",
    maxStudents: "30",
    startDate: "",
    endDate: "",
  });
  const [showStartDatePicker, setShowStartDatePicker] = useState(false);
  const [showEndDatePicker, setShowEndDatePicker] = useState(false);
  const [showAddStudentModal, setShowAddStudentModal] = useState(false);
  const [addStudentSearch, setAddStudentSearch] = useState("");
  const [isAddingStudent, setIsAddingStudent] = useState(false);
  const [allStudents, setAllStudents] = useState<
    Array<{ _id: string; fullName?: string; name?: string; email: string }>
  >([]);
  const [isLoadingAllStudents, setIsLoadingAllStudents] = useState(false);
  const [schedules, setSchedules] = useState<
    Array<{
      daysOfWeek: number[];
      startTime: string;
      endTime: string;
    }>
  >([]);
  const [activeCreatePicker, setActiveCreatePicker] = useState<
    "subject" | "grade" | "branch" | "teacher" | null
  >(null);
  const [showSchedulePicker, setShowSchedulePicker] = useState(false);
  const [showStudentsList, setShowStudentsList] = useState(false);
  const [studentSearchQuery, setStudentSearchQuery] = useState("");
  const [loadingStudents, setLoadingStudents] = useState(false);
  const [studentsList, setStudentsList] = useState<
    Array<{ _id: string; fullName?: string; name?: string; /** staff only; HS/PH get name only */ email?: string }>
  >([]);

  const isAdmin = user?.role === "admin";
  const isParent = user?.role === "parent";
  const teachers = users.filter((u) => u.role === "teacher");
  // Admin: loaded page by page. Other roles: the full list of the store.
  const adminList = useAdminClassList(isAdmin, activeFilter, searchQuery);

  // Multi-child support for parent
  const { children, selectedChild, fetchChildren } = useChildrenStore();

  useEffect(() => {
    const loadData = async () => {
      if (isParent && user?._id) {
        await fetchChildren(user._id);
        const child = useChildrenStore.getState().selectedChild;
        if (child) {
          await fetchClasses(undefined, child._id);
        } else {
          await fetchClasses();
        }
      } else if (!isAdmin) {
        await fetchClasses();
      }
      fetchBranches();
      // Only the admin's "create class" form needs the teacher list. Teachers
      // do not need it, and students/parents get a 403 from GET /users.
      if (isAdmin) fetchUsers({ role: "teacher" });
    };
    loadData();
  }, []);

  // Re-fetch classes when selected child changes
  useEffect(() => {
    if (isParent && selectedChild?._id) {
      fetchClasses(undefined, selectedChild._id);
    }
  }, [selectedChild?._id]);

  const reloadAdminList = async () => {
    if (!(await adminList.reload())) Alert.alert("Lỗi", "Không thể tải danh sách lớp học");
  };

  const onRefresh = async () => {
    if (isAdmin) {
      await reloadAdminList();
    } else if (isParent && selectedChild?._id) {
      await fetchClasses(undefined, selectedChild._id);
    } else {
      await fetchClasses();
    }
  };

  /** After a change: this list, and the full list other admin screens show. */
  const reloadClasses = () => {
    if (isAdmin) void reloadAdminList();
    if (!isAdmin || classes.length > 0) fetchClasses();
  };

  const filteredClasses = isAdmin ? adminList.items : classes.filter((c) => {
    if (activeFilter === "active") return c.isActive;
    if (activeFilter === "inactive") return !c.isActive;
    return true;
  });

  const getScheduleText = (
    schedule: { dayOfWeek: number; startTime: string; endTime: string }[],
  ) => {
    return schedule
      .map((s) => `${DAYS_OF_WEEK[s.dayOfWeek]} ${s.startTime}-${s.endTime}`)
      .join(", ");
  };

  const openDetail = (classItem: Class) => {
    setSelectedClass(classItem);
    setEditForm({
      name: classItem.name,
      maxStudents: classItem.maxStudents?.toString() || "30",
      description: classItem.description || "",
    });
    setIsDetailVisible(true);
    setIsEditing(false);
  };

  const closeDetail = () => {
    setIsDetailVisible(false);
    setSelectedClass(null);
    setIsEditing(false);
    setShowStudentsList(false);
    setShowAddStudentModal(false);
    setAddStudentSearch("");
    setStudentsList([]);
    setStudentSearchQuery("");
  };

  const openCreateModal = () => {
    setCreateForm({
      name: "",
      subject: "",
      grade: "",
      branchId: "",
      teacherId: "",
      description: "",
      maxStudents: "30",
      startDate: "",
      endDate: "",
    });
    setSchedules([]);
    setActiveCreatePicker(null);
    setIsCreateVisible(true);
  };

  const closeCreateModal = () => {
    setActiveCreatePicker(null);
    setIsCreateVisible(false);
  };

  // Auto-generate name when subject and grade change
  useEffect(() => {
    if (createForm.subject && createForm.grade) {
      setCreateForm((prev) => ({
        ...prev,
        name: `${createForm.subject} - Lớp ${createForm.grade}`,
      }));
    }
  }, [createForm.subject, createForm.grade]);

  const handleCreateClass = async () => {
    if (!createForm.name || !createForm.branchId || !createForm.teacherId) {
      Alert.alert("Lỗi", "Vui lòng điền đầy đủ thông tin bắt buộc");
      return;
    }

    setIsCreating(true);
    try {
      await createClass({
        name: createForm.name,
        subject: createForm.subject,
        grade: createForm.grade,
        branchId: createForm.branchId,
        teacherId: createForm.teacherId,
        description: createForm.description,
        maxStudents: parseInt(createForm.maxStudents) || 30,
        schedule: schedules.flatMap((sch) =>
          sch.daysOfWeek.map((day) => ({
            dayOfWeek: day,
            startTime: sch.startTime,
            endTime: sch.endTime,
          })),
        ),
        ...(createForm.startDate && { startDate: createForm.startDate }),
        ...(createForm.endDate && { endDate: createForm.endDate }),
      });
      Alert.alert("Thành công", "Đã tạo lớp học mới");
      closeCreateModal();
      reloadClasses();
    } catch (error: any) {
      Alert.alert("Lỗi", friendlyError(error, "Không thể tạo lớp học"));
    } finally {
      setIsCreating(false);
    }
  };

  const handleAddStudent = async (studentId: string) => {
    if (!selectedClass) return;
    setIsAddingStudent(true);
    try {
      await api.post(`/classes/${selectedClass._id}/students`, { studentId });
      Alert.alert("Thành công", "Đã thêm học sinh vào lớp");
      // Refresh student list
      const response = await api.get(`/classes/${selectedClass._id}`);
      const classData = response.data;
      if (
        classData.studentIds &&
        Array.isArray(classData.studentIds) &&
        classData.studentIds.length > 0 &&
        typeof classData.studentIds[0] === "object"
      ) {
        setStudentsList(classData.studentIds);
      } else if (classData.students && Array.isArray(classData.students)) {
        setStudentsList(classData.students);
      }
      setShowAddStudentModal(false);
      setAddStudentSearch("");
      reloadClasses();
    } catch (error: any) {
      Alert.alert(
        "Lỗi",
        friendlyError(error, "Không thể thêm học sinh"),
      );
    } finally {
      setIsAddingStudent(false);
    }
  };

  const addSchedule = () => {
    setSchedules([
      ...schedules,
      { daysOfWeek: [1], startTime: "08:00", endTime: "10:00" },
    ]);
  };

  const removeSchedule = (index: number) => {
    setSchedules(schedules.filter((_, i) => i !== index));
  };

  const updateSchedule = (
    index: number,
    field: string,
    value: number | string,
  ) => {
    const newSchedules = [...schedules];
    if (field === "dayOfWeek") {
      const day = value as number;
      const current = newSchedules[index].daysOfWeek;
      newSchedules[index] = {
        ...newSchedules[index],
        daysOfWeek: current.includes(day)
          ? current.filter((d) => d !== day)
          : [...current, day],
      };
    } else {
      newSchedules[index] = { ...newSchedules[index], [field]: value };
    }
    setSchedules(newSchedules);
  };

  const handleSaveEdit = async () => {
    if (!selectedClass) return;
    // The server has no tuition on a class: only name / size / description.
    const body = classEditBody(editForm);
    if (!body) {
      Alert.alert("Thiếu thông tin", MSG_CLASS_NAME_REQUIRED);
      return;
    }

    try {
      await api.patch(`/classes/${selectedClass._id}`, body);
      Alert.alert("Thành công", "Đã cập nhật thông tin lớp học");
      reloadClasses();
      setIsEditing(false);
    } catch (error) {
      Alert.alert("Lỗi", friendlyError(error, MSG_CLASS_UPDATE_FAILED));
    }
  };

  const getTeacherName = (classItem: any): string => {
    if (classItem.teacher) {
      return (
        classItem.teacher?.fullName ||
        classItem.teacher?.name ||
        "Chưa phân công"
      );
    }
    if (classItem.teacher?.name) return classItem.teacher.name;
    return "Chưa phân công";
  };

  const getBranchName = (classItem: any): string => {
    if (classItem.branch) {
      return classItem.branch?.name;
    }
    if (classItem.branch?.name) return classItem.branch.name;
    return "Chưa xác định";
  };

  const renderClassItem = ({ item }: { item: Class }) => {
    return (
      <TouchableOpacity
        style={styles.classCard}
        activeOpacity={0.7}
        onPress={() => openDetail(item)}
      >
        <View style={styles.classHeader}>
          <View style={styles.subjectIcon}>
            <SubjectTile subject={item.subject} size={48} off={!item.isActive} />
          </View>
          <View style={styles.classMainInfo}>
            <Text style={styles.className}>{item.name}</Text>
            <Text style={styles.classSubject}>
              {getSubjectLabel(item.subject)}
            </Text>
          </View>
          <View
            style={[
              styles.statusBadge,
              item.isActive ? styles.activeBadge : styles.inactiveBadge,
            ]}
          >
            <View
              style={[
                styles.statusDot,
                item.isActive ? styles.activeDot : styles.inactiveDot,
              ]}
            />
            <Text
              style={[
                styles.statusText,
                item.isActive ? styles.activeText : styles.inactiveText,
              ]}
            >
              {item.isActive ? "Đang học" : "Kết thúc"}
            </Text>
          </View>
        </View>

        <View style={styles.classDetails}>
          {item.schedule && item.schedule.length > 0 && (
            <View style={styles.detailRow}>
              <View style={styles.detailIconBg}>
                <Ionicons name="calendar-outline" size={14} color={colors.brand} />
              </View>
              <Text style={styles.detailText}>
                {getScheduleText(item.schedule)}
              </Text>
            </View>
          )}

          <View style={styles.detailRow}>
            <View style={styles.detailIconBg}>
              <Ionicons name="people-outline" size={14} color={colors.green} />
            </View>
            <Text style={styles.detailText}>
              {classSizeText(classSize(item), item.maxStudents)} học sinh
            </Text>
            {hasClassLimit(item.maxStudents) && (
              <View style={styles.progressBarBg}>
                <View
                  style={[
                    styles.progressBar,
                    {
                      width: `${classFillPercent(classSize(item), item.maxStudents)}%`,
                    },
                  ]}
                />
              </View>
            )}
          </View>
        </View>

        <View style={styles.classFooter}>
          <TouchableOpacity
            style={styles.actionButton}
            onPress={() => openDetail(item)}
          >
            <Ionicons
              name="information-circle-outline"
              size={18}
              color={colors.brand}
            />
            <Text style={styles.actionText}>Chi tiết</Text>
          </TouchableOpacity>
          {isAdmin && (
            <>
              <View style={styles.actionDivider} />
              <TouchableOpacity
                style={styles.actionButton}
                onPress={() => {
                  openDetail(item);
                  setTimeout(() => setIsEditing(true), 100);
                }}
              >
                <Ionicons name="create-outline" size={18} color={colors.amber} />
                <Text style={[styles.actionText, { color: colors.amber }]}>
                  Sửa
                </Text>
              </TouchableOpacity>
            </>
          )}
        </View>
      </TouchableOpacity>
    );
  };

  const filters = [
    { key: "all" as const, label: "Tất cả", count: isAdmin ? adminList.counts.all : classes.length },
    {
      key: "active" as const,
      label: "Đang học",
      count: isAdmin ? adminList.counts.active : classes.filter((c) => c.isActive).length,
    },
    {
      key: "inactive" as const,
      label: "Đã kết thúc",
      count: isAdmin ? adminList.counts.inactive : classes.filter((c) => !c.isActive).length,
    },
  ];

  return (
    <SafeAreaView style={styles.container} edges={["left", "right"]}>
      {/* Child Selector for Parent */}
      {isParent && <ChildSelector />}

      {isAdmin && (
        <SearchBar
          value={searchQuery}
          onChange={setSearchQuery}
          placeholder="Tìm theo tên lớp, giáo viên, cơ sở..."
        />
      )}

      {/* Filter Tabs */}
      <View style={styles.filterContainer}>
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={styles.filterScroll}
        >
          {filters.map((filter) => (
            <TouchableOpacity
              key={filter.key}
              style={[
                styles.filterTab,
                activeFilter === filter.key && styles.filterTabActive,
              ]}
              onPress={() => setActiveFilter(filter.key)}
            >
              <Text
                style={[
                  styles.filterText,
                  activeFilter === filter.key && styles.filterTextActive,
                ]}
              >
                {filter.label}
              </Text>
              <View
                style={[
                  styles.filterBadge,
                  activeFilter === filter.key && styles.filterBadgeActive,
                ]}
              >
                <Text
                  style={[
                    styles.filterBadgeText,
                    activeFilter === filter.key && styles.filterBadgeTextActive,
                  ]}
                >
                  {countText(filter.count)}
                </Text>
              </View>
            </TouchableOpacity>
          ))}
        </ScrollView>
      </View>

      <FlatList
        data={filteredClasses}
        keyExtractor={(item) => item._id}
        renderItem={renderClassItem}
        contentContainerStyle={styles.listContent}
        refreshControl={
          <RefreshControl refreshing={isAdmin ? adminList.loading : isLoading} onRefresh={onRefresh} />
        }
        showsVerticalScrollIndicator={false}
        onEndReached={isAdmin ? adminList.loadMore : undefined}
        onEndReachedThreshold={0.5}
        ListFooterComponent={
          isAdmin ? (
            <LoadMoreFooter
              loading={adminList.loadingMore}
              error={adminList.error || adminList.moreError}
              onRetry={adminList.retry}
            />
          ) : null
        }
        ListEmptyComponent={isAdmin && (adminList.loading || adminList.error) ? null :
          <View style={styles.emptyContainer}>
            <View style={styles.emptyIconBg}>
              <Ionicons name="school-outline" size={48} color={colors.muted} />
            </View>
            <Text style={styles.emptyTitle}>
              {searchQuery.trim() ? "Không tìm thấy lớp học" : "Chưa có lớp học"}
            </Text>
            <Text style={styles.emptyText}>
              {searchQuery.trim()
                ? "Thử tìm với từ khóa khác"
                : "Bạn chưa được phân công vào lớp học nào"}
            </Text>
          </View>
        }
      />

      {/* Class Detail Modal */}
      <Modal
        visible={isDetailVisible}
        animationType="slide"
        presentationStyle="pageSheet"
        onRequestClose={closeDetail}
      >
        <SafeAreaView style={styles.modalContainer}>
          {/* Modal Header */}
          <View style={styles.modalHeader}>
            <TouchableOpacity
              onPress={() => {
                if (showAddStudentModal) {
                  setShowAddStudentModal(false);
                } else if (showStudentsList) {
                  setShowStudentsList(false);
                } else {
                  closeDetail();
                }
              }}
              style={styles.backButton}
              accessibilityRole="button"
              accessibilityLabel="Quay lại"
            >
              <Ionicons name="arrow-back" size={24} color={colors.ink} />
            </TouchableOpacity>
            <Text style={styles.modalTitle}>
              {showAddStudentModal
                ? "Thêm học sinh"
                : showStudentsList
                  ? "Danh sách học sinh"
                  : isEditing
                    ? "Chỉnh sửa lớp học"
                    : "Chi tiết lớp học"}
            </Text>
            {showAddStudentModal ? (
              <View style={{ width: 40 }} />
            ) : isAdmin && !isEditing ? (
              <TouchableOpacity
                onPress={() => setIsEditing(true)}
                style={styles.editButton}
                accessibilityRole="button"
                accessibilityLabel="Sửa"
              >
                <Ionicons name="create-outline" size={22} color={colors.brand} />
              </TouchableOpacity>
            ) : isEditing ? (
              <TouchableOpacity
                onPress={() => setIsEditing(false)}
                style={styles.editButton}
                accessibilityRole="button"
                accessibilityLabel="Đóng"
              >
                <Ionicons name="close" size={22} color={colors.muted} />
              </TouchableOpacity>
            ) : (
              <View style={{ width: 40 }} />
            )}
          </View>

          {selectedClass && showAddStudentModal ? (
            /* ===== ADD STUDENT VIEW (inside detail modal) ===== */
            <View style={{ flex: 1 }}>
              {/* Search */}
              <View
                style={{
                  marginHorizontal: 16,
                  marginVertical: 12,
                  backgroundColor: colors.page,
                  borderRadius: 12,
                  flexDirection: "row",
                  alignItems: "center",
                  paddingHorizontal: 12,
                }}
              >
                <Ionicons name="search" size={20} color={colors.muted} />
                <TextInput
                  style={{
                    flex: 1,
                    paddingVertical: 12,
                    paddingHorizontal: 8,
                    fontSize: 15,
                    color: colors.ink,
                  }}
                  placeholder="Tìm theo tên hoặc email..."
                  placeholderTextColor={colors.muted}
                  value={addStudentSearch}
                  onChangeText={setAddStudentSearch}
                />
                {addStudentSearch.length > 0 && (
                  <TouchableOpacity onPress={() => setAddStudentSearch("")} accessibilityRole="button" accessibilityLabel="Đóng">
                    <Ionicons name="close-circle" size={20} color={colors.muted} />
                  </TouchableOpacity>
                )}
              </View>
              <FlatList
                data={
                  isLoadingAllStudents
                    ? []
                    : allStudents
                        .filter(
                          (u) => !studentsList.some((s) => s._id === u._id),
                        )
                        .filter((u) => {
                          if (!addStudentSearch.trim()) return true;
                          const q = addStudentSearch.toLowerCase();
                          return (
                            (u.fullName || u.name || "")
                              .toLowerCase()
                              .includes(q) ||
                            (u.email || "").toLowerCase().includes(q)
                          );
                        })
                }
                keyExtractor={(item) => item._id}
                contentContainerStyle={{
                  paddingHorizontal: 16,
                  paddingBottom: 40,
                }}
                showsVerticalScrollIndicator={false}
                renderItem={({ item }) => (
                  <TouchableOpacity
                    style={{
                      flexDirection: "row",
                      alignItems: "center",
                      backgroundColor: colors.white,
                      borderRadius: 14,
                      padding: 14,
                      marginBottom: 8,
                      shadowColor: "#000",
                      shadowOffset: { width: 0, height: 1 },
                      shadowOpacity: 0.05,
                      shadowRadius: 4,
                      elevation: 1,
                    }}
                    activeOpacity={0.7}
                    onPress={() => {
                      Alert.alert(
                        "Xác nhận",
                        `Thêm ${item.fullName || item.name || item.email} vào lớp ${selectedClass?.name}?`,
                        [
                          { text: "Hủy", style: "cancel" },
                          {
                            text: "Thêm",
                            onPress: () => handleAddStudent(item._id),
                          },
                        ],
                      );
                    }}
                  >
                    <View
                      style={{
                        width: 44,
                        height: 44,
                        borderRadius: 22,
                        backgroundColor: colors.brandSoft,
                        justifyContent: "center",
                        alignItems: "center",
                        marginRight: 12,
                      }}
                    >
                      <Text
                        style={{
                          fontSize: 16,
                          fontWeight: "bold",
                          color: colors.brandDark,
                        }}
                      >
                        {(item.fullName || item.name || "?")
                          .charAt(0)
                          .toUpperCase()}
                      </Text>
                    </View>
                    <View style={{ flex: 1 }}>
                      <Text
                        style={{
                          fontSize: 15,
                          fontWeight: "600",
                          color: colors.ink,
                        }}
                      >
                        {item.fullName || item.name || "Chưa cập nhật"}
                      </Text>
                      <Text
                        style={{ fontSize: 13, color: colors.muted, marginTop: 2 }}
                      >
                        {item.email}
                      </Text>
                    </View>
                    <Ionicons
                      name="add-circle-outline"
                      size={24}
                      color={colors.brand}
                    />
                  </TouchableOpacity>
                )}
                ListEmptyComponent={
                  isLoadingAllStudents ? (
                    <View style={{ alignItems: "center", paddingVertical: 48 }}>
                      <ActivityIndicator size="large" color={colors.brand} />
                      <Text
                        style={{
                          fontSize: 14,
                          color: colors.muted,
                          marginTop: 12,
                        }}
                      >
                        Đang tải danh sách học sinh...
                      </Text>
                    </View>
                  ) : (
                    <View style={{ alignItems: "center", paddingVertical: 48 }}>
                      <Ionicons
                        name="people-outline"
                        size={56}
                        color={colors.muted}
                      />
                      <Text
                        style={{
                          fontSize: 16,
                          fontWeight: "600",
                          color: colors.muted,
                          marginTop: 12,
                        }}
                      >
                        {addStudentSearch
                          ? "Không tìm thấy học sinh"
                          : "Không còn học sinh để thêm"}
                      </Text>
                      <Text
                        style={{ fontSize: 14, color: colors.muted, marginTop: 4 }}
                      >
                        {addStudentSearch
                          ? "Thử tìm với từ khóa khác"
                          : "Tất cả học sinh đã trong lớp"}
                      </Text>
                    </View>
                  )
                }
              />
            </View>
          ) : selectedClass && showStudentsList ? (
            /* ===== STUDENT LIST VIEW (inside detail modal) ===== */
            <View style={{ flex: 1 }}>
              {/* Class info header */}
              <View
                style={{
                  backgroundColor: getSubjectStyle(selectedClass.subject).color,
                  marginHorizontal: 16,
                  marginTop: 12,
                  borderRadius: 16,
                  padding: 16,
                  flexDirection: "row",
                  alignItems: "center",
                  gap: 12,
                }}
              >
                <SubjectIcon
                  subject={selectedClass.subject}
                  size={24}
                  color={colors.white}
                />
                <View style={{ flex: 1 }}>
                  <Text
                    style={{
                      fontSize: 16,
                      fontWeight: "700",
                      color: colors.white,
                    }}
                  >
                    {selectedClass.name}
                  </Text>
                  <Text
                    style={{
                      fontSize: 13,
                      color: colors.white,
                      marginTop: 2,
                    }}
                  >
                    {getSubjectLabel(selectedClass.subject)} •{" "}
                    {studentsList.length} học sinh
                  </Text>
                </View>
              </View>

              {/* Add student button - admin only */}
              {isAdmin && (
                <TouchableOpacity
                  style={{
                    marginHorizontal: 16,
                    marginTop: 12,
                    backgroundColor: colors.brand,
                    borderRadius: 12,
                    paddingVertical: 12,
                    paddingHorizontal: 16,
                    flexDirection: "row",
                    alignItems: "center",
                    justifyContent: "center",
                    gap: 8,
                  }}
                  onPress={async () => {
                    setAddStudentSearch("");
                    setShowAddStudentModal(true);
                    setIsLoadingAllStudents(true);
                    try {
                      const response = await api.get("/users", {
                        params: { role: "student" },
                      });
                      const data = Array.isArray(response.data)
                        ? response.data
                        : response.data.users || [];
                      setAllStudents(data);
                    } catch {
                      setAllStudents([]);
                    } finally {
                      setIsLoadingAllStudents(false);
                    }
                  }}
                  activeOpacity={0.8}
                >
                  <Ionicons name="person-add" size={18} color={colors.white} />
                  <Text
                    style={{
                      color: colors.white,
                      fontWeight: "700",
                      fontSize: 15,
                    }}
                  >
                    Thêm học sinh
                  </Text>
                </TouchableOpacity>
              )}

              {/* Search bar */}
              <View
                style={{
                  marginHorizontal: 16,
                  marginTop: 12,
                  marginBottom: 8,
                  backgroundColor: colors.page,
                  borderRadius: 12,
                  flexDirection: "row",
                  alignItems: "center",
                  paddingHorizontal: 12,
                }}
              >
                <Ionicons name="search" size={20} color={colors.muted} />
                <TextInput
                  style={{
                    flex: 1,
                    paddingVertical: 12,
                    paddingHorizontal: 8,
                    fontSize: 15,
                    color: colors.ink,
                  }}
                  placeholder="Tìm kiếm học sinh..."
                  placeholderTextColor={colors.muted}
                  value={studentSearchQuery}
                  onChangeText={setStudentSearchQuery}
                />
                {studentSearchQuery.length > 0 && (
                  <TouchableOpacity onPress={() => setStudentSearchQuery("")} accessibilityRole="button" accessibilityLabel="Đóng">
                    <Ionicons name="close-circle" size={20} color={colors.muted} />
                  </TouchableOpacity>
                )}
              </View>

              {/* Student list */}
              {loadingStudents ? (
                <View
                  style={{
                    flex: 1,
                    justifyContent: "center",
                    alignItems: "center",
                    paddingTop: 60,
                  }}
                >
                  <ActivityIndicator size="large" color={colors.brand} />
                  <Text
                    style={{ fontSize: 14, color: colors.muted, marginTop: 12 }}
                  >
                    Đang tải danh sách học sinh...
                  </Text>
                </View>
              ) : (
                <FlatList
                  data={studentsList.filter((s) => {
                    if (!studentSearchQuery.trim()) return true;
                    const q = studentSearchQuery.toLowerCase();
                    const sName = (s.fullName || s.name || "").toLowerCase();
                    const sEmail = (s.email || "").toLowerCase();
                    return sName.includes(q) || sEmail.includes(q);
                  })}
                  keyExtractor={(item) => item._id}
                  contentContainerStyle={{
                    paddingHorizontal: 16,
                    paddingBottom: 40,
                  }}
                  showsVerticalScrollIndicator={false}
                  renderItem={({ item, index }) => (
                    <View
                      style={{
                        flexDirection: "row",
                        alignItems: "center",
                        backgroundColor: colors.white,
                        borderRadius: 14,
                        padding: 14,
                        marginBottom: 8,
                        shadowColor: "#000",
                        shadowOffset: { width: 0, height: 1 },
                        shadowOpacity: 0.04,
                        shadowRadius: 4,
                        elevation: 1,
                      }}
                    >
                      <View
                        style={{
                          width: 32,
                          height: 32,
                          borderRadius: 16,
                          backgroundColor: index < 3 ? colors.brandSoft : colors.page,
                          justifyContent: "center",
                          alignItems: "center",
                          marginRight: 12,
                        }}
                      >
                        <Text
                          style={{
                            fontSize: 13,
                            fontWeight: "700",
                            color: index < 3 ? colors.brandDark : colors.muted,
                          }}
                        >
                          {index + 1}
                        </Text>
                      </View>
                      <View
                        style={{
                          width: 44,
                          height: 44,
                          borderRadius: 22,
                          backgroundColor: colors.brandSoft,
                          justifyContent: "center",
                          alignItems: "center",
                          marginRight: 12,
                        }}
                      >
                        <Text
                          style={{
                            fontSize: 16,
                            fontWeight: "bold",
                            color: colors.brandDark,
                          }}
                        >
                          {(item.fullName || item.name || "?")
                            .charAt(0)
                            .toUpperCase()}
                        </Text>
                      </View>
                      <View style={{ flex: 1 }}>
                        <Text
                          style={{
                            fontSize: 15,
                            fontWeight: "600",
                            color: colors.ink,
                          }}
                        >
                          {item.fullName || item.name || "Chưa cập nhật"}
                        </Text>
                        {/* BE returns email only to staff (HS/PH get name only) */}
                        {!!item.email && (
                          <Text
                            style={{
                              fontSize: 13,
                              color: colors.muted,
                              marginTop: 2,
                            }}
                          >
                            {item.email}
                          </Text>
                        )}
                      </View>
                      <Ionicons
                        name="person-circle-outline"
                        size={24}
                        color={colors.muted}
                      />
                    </View>
                  )}
                  ListEmptyComponent={
                    <View style={{ alignItems: "center", paddingVertical: 48 }}>
                      <Ionicons
                        name="people-outline"
                        size={56}
                        color={colors.muted}
                      />
                      <Text
                        style={{
                          fontSize: 16,
                          fontWeight: "600",
                          color: colors.muted,
                          marginTop: 12,
                        }}
                      >
                        {studentSearchQuery
                          ? "Không tìm thấy học sinh"
                          : "Chưa có học sinh"}
                      </Text>
                      <Text
                        style={{ fontSize: 14, color: colors.muted, marginTop: 4 }}
                      >
                        {studentSearchQuery
                          ? "Thử tìm với từ khóa khác"
                          : "Lớp học chưa có học sinh nào"}
                      </Text>
                    </View>
                  }
                />
              )}
            </View>
          ) : selectedClass ? (
            <ScrollView
              style={{ flex: 1 }}
              contentContainerStyle={{ padding: 16 }}
              showsVerticalScrollIndicator={false}
            >
              {!isEditing ? (
                <>
                  {/* Class Header */}
                  <View style={styles.detailHeader}>
                    <View style={styles.detailHeaderIconBg}>
                      <SubjectTile subject={selectedClass.subject} size={72} />
                    </View>
                    <Text style={styles.detailClassName}>
                      {selectedClass.name}
                    </Text>
                    <View
                      style={[
                        styles.detailSubjectBadge,
                        { backgroundColor: getSubjectStyle(selectedClass.subject).soft },
                      ]}
                    >
                      <Text
                        style={[
                          styles.detailSubjectText,
                          { color: getSubjectStyle(selectedClass.subject).color },
                        ]}
                      >
                        {getSubjectLabel(selectedClass.subject)}
                      </Text>
                    </View>
                    <View
                      style={[
                        styles.detailStatusBadge,
                        {
                          backgroundColor: selectedClass.isActive
                            ? colors.greenSoft
                            : colors.page,
                        },
                      ]}
                    >
                      <View
                        style={[
                          styles.detailStatusDot,
                          {
                            backgroundColor: selectedClass.isActive
                              ? colors.green
                              : colors.muted,
                          },
                        ]}
                      />
                      <Text
                        style={[
                          styles.detailStatusText,
                          {
                            color: selectedClass.isActive
                              ? colors.green
                              : colors.muted,
                          },
                        ]}
                      >
                        {selectedClass.isActive ? "Đang học" : "Đã kết thúc"}
                      </Text>
                    </View>
                  </View>

                  {/* Student Details Button */}
                  <TouchableOpacity
                    style={{
                      marginBottom: 16,
                      backgroundColor: colors.brandSoft,
                      borderRadius: 14,
                      paddingHorizontal: 16,
                      paddingVertical: 14,
                      flexDirection: "row",
                      alignItems: "center",
                      borderWidth: 1,
                      borderColor: colors.brandSoft,
                    }}
                    onPress={async () => {
                      setStudentSearchQuery("");
                      setShowStudentsList(true);
                      setLoadingStudents(true);
                      try {
                        const response = await api.get(
                          `/classes/${selectedClass._id}`,
                        );
                        const classData = response.data;
                        if (
                          classData.studentIds &&
                          Array.isArray(classData.studentIds) &&
                          classData.studentIds.length > 0 &&
                          typeof classData.studentIds[0] === "object"
                        ) {
                          setStudentsList(classData.studentIds);
                        } else if (
                          classData.students &&
                          Array.isArray(classData.students)
                        ) {
                          setStudentsList(classData.students);
                        } else {
                          setStudentsList([]);
                        }
                      } catch (err) {
                        Alert.alert("Lỗi", friendlyError(err, "Không thể tải danh sách học sinh"));
                        setStudentsList(selectedClass.students || []);
                      } finally {
                        setLoadingStudents(false);
                      }
                    }}
                    activeOpacity={0.7}
                  >
                    <Ionicons name="people" size={20} color={colors.brand} />
                    <View style={{ flex: 1, marginLeft: 12 }}>
                      <Text
                        style={{
                          fontSize: 15,
                          fontWeight: "600",
                          color: colors.brandDark,
                        }}
                      >
                        Chi tiết học sinh
                      </Text>
                      <Text
                        style={{ fontSize: 13, color: colors.muted, marginTop: 2 }}
                      >
                        {classSize(selectedClass) ?? 0}{" "}
                        học sinh trong lớp
                      </Text>
                    </View>
                    <Ionicons
                      name="chevron-forward"
                      size={20}
                      color={colors.brand}
                    />
                  </TouchableOpacity>

                  {/* Info Cards */}
                  <View style={styles.infoGrid}>
                    <View style={styles.infoCard}>
                      <Ionicons
                        name="person-outline"
                        size={20}
                        color={colors.brand}
                      />
                      <Text style={styles.infoLabel}>Giáo viên</Text>
                      <Text style={styles.infoValue}>
                        {getTeacherName(selectedClass)}
                      </Text>
                    </View>
                    <View style={styles.infoCard}>
                      <Ionicons
                        name="business-outline"
                        size={20}
                        color={colors.green}
                      />
                      <Text style={styles.infoLabel}>Cơ sở</Text>
                      <Text style={styles.infoValue}>
                        {getBranchName(selectedClass)}
                      </Text>
                    </View>
                    <View style={styles.infoCard}>
                      <Ionicons
                        name="people-outline"
                        size={20}
                        color={colors.amber}
                      />
                      <Text style={styles.infoLabel}>Sĩ số</Text>
                      <Text style={styles.infoValue}>
                        {classSizeText(classSize(selectedClass), selectedClass.maxStudents)}
                      </Text>
                    </View>
                  </View>

                  {/* Schedule */}
                  {selectedClass.schedule &&
                    selectedClass.schedule.length > 0 && (
                      <View style={styles.scheduleSection}>
                        <IconText icon="calendar" tone="brand" style={styles.sectionLabel}>
                          Lịch học cố định
                        </IconText>
                        {selectedClass.schedule.map((sch, index) => (
                          <View key={index} style={styles.scheduleItem}>
                            <View style={styles.scheduleDayBadge}>
                              <Text style={styles.scheduleDayText}>
                                {DAYS_OF_WEEK[sch.dayOfWeek]}
                              </Text>
                            </View>
                            <View style={styles.scheduleInfo}>
                              <Text style={styles.scheduleDay}>
                                {DAYS_OF_WEEK_FULL[sch.dayOfWeek]}
                              </Text>
                              <View style={styles.scheduleTimeRow}>
                                <IconText icon="time" size={14} style={styles.scheduleTime}>
                                  {sch.startTime} - {sch.endTime}
                                </IconText>
                                {sch.room ? (
                                  <IconText icon="location" size={14} style={styles.scheduleTime}>
                                    {sch.room}
                                  </IconText>
                                ) : null}
                              </View>
                            </View>
                          </View>
                        ))}
                      </View>
                    )}

                  {/* Description */}
                  {selectedClass.description && (
                    <View style={styles.descriptionSection}>
                      <IconText icon="document-text" tone="brand" style={styles.sectionLabel}>Mô tả</IconText>
                      <Text style={styles.descriptionText}>
                        {selectedClass.description}
                      </Text>
                    </View>
                  )}
                </>
              ) : (
                /* Edit Form */
                <View style={styles.editForm}>
                  <View style={styles.formGroup}>
                    <Text style={styles.formLabel}>Tên lớp</Text>
                    <TextInput
                      style={styles.formInput}
                      value={editForm.name}
                      onChangeText={(text) =>
                        setEditForm({ ...editForm, name: text })
                      }
                      placeholder="Nhập tên lớp"
                    />
                  </View>
                  <View style={styles.formGroup}>
                    <Text style={styles.formLabel}>Sĩ số tối đa</Text>
                    <TextInput
                      style={styles.formInput}
                      value={editForm.maxStudents}
                      onChangeText={(text) =>
                        setEditForm({ ...editForm, maxStudents: text })
                      }
                      placeholder="30"
                      keyboardType="numeric"
                    />
                  </View>
                  <View style={styles.formGroup}>
                    <Text style={styles.formLabel}>Mô tả</Text>
                    <TextInput
                      style={[styles.formInput, styles.formTextarea]}
                      value={editForm.description}
                      onChangeText={(text) =>
                        setEditForm({ ...editForm, description: text })
                      }
                      placeholder="Mô tả lớp học..."
                      multiline
                      numberOfLines={4}
                    />
                  </View>
                  <TouchableOpacity
                    style={styles.saveButton}
                    onPress={handleSaveEdit}
                  >
                    <LinearGradient
                      colors={[colors.brand, colors.brandDark]}
                      style={styles.saveButtonGradient}
                    >
                      <Ionicons name="checkmark" size={20} color={colors.white} />
                      <Text style={styles.saveButtonText}>Lưu thay đổi</Text>
                    </LinearGradient>
                  </TouchableOpacity>
                </View>
              )}
            </ScrollView>
          ) : null}
        </SafeAreaView>
      </Modal>

      {/* FAB - Add Class Button (Admin only) */}
      {isAdmin && (
        <TouchableOpacity
          style={styles.fab}
          onPress={openCreateModal}
          activeOpacity={0.8}
        >
          <LinearGradient
            colors={[colors.brand, colors.brandDark]}
            style={styles.fabGradient}
          >
            <Ionicons name="add" size={28} color={colors.white} />
          </LinearGradient>
        </TouchableOpacity>
      )}

      {/* Create Class Modal */}
      <Modal
        visible={isCreateVisible}
        animationType="slide"
        presentationStyle="pageSheet"
        onRequestClose={closeCreateModal}
      >
        <SafeAreaView style={styles.modalContainer}>
          <KeyboardAvoidingView
            behavior={Platform.OS === "ios" ? "padding" : "height"}
            style={{ flex: 1 }}
          >
            {/* Header */}
            <View style={styles.modalHeader}>
              <TouchableOpacity
                onPress={closeCreateModal}
                style={styles.backButton}
                accessibilityRole="button"
                accessibilityLabel="Đóng"
              >
                <Ionicons name="close" size={24} color={colors.ink} />
              </TouchableOpacity>
              <Text style={styles.modalTitle}>Tạo lớp học mới</Text>
              <View style={{ width: 40 }} />
            </View>

            <ScrollView
              style={styles.modalContent}
              showsVerticalScrollIndicator={false}
            >
              {/* Branch Picker */}
              <View style={styles.formGroup}>
                <Text style={styles.formLabel}>Cơ sở *</Text>
                <TouchableOpacity
                  style={[
                    styles.formPicker,
                    activeCreatePicker === "branch" && styles.formPickerActive,
                  ]}
                  onPress={() =>
                    setActiveCreatePicker(
                      activeCreatePicker === "branch" ? null : "branch",
                    )
                  }
                >
                  <Text
                    style={
                      createForm.branchId
                        ? styles.formPickerText
                        : styles.formPickerPlaceholder
                    }
                  >
                    {createForm.branchId
                      ? branches.find((b) => b._id === createForm.branchId)
                          ?.name
                      : "Chọn cơ sở"}
                  </Text>
                  <Ionicons
                    name={
                      activeCreatePicker === "branch"
                        ? "chevron-up"
                        : "chevron-down"
                    }
                    size={20}
                    color={colors.muted}
                  />
                </TouchableOpacity>
                {activeCreatePicker === "branch" && (
                  <ScrollView
                    style={styles.inlineDropdown}
                    nestedScrollEnabled
                    showsVerticalScrollIndicator={false}
                  >
                    {branches.length === 0 ? (
                      <Text style={styles.inlineDropdownEmpty}>
                        Không có cơ sở nào
                      </Text>
                    ) : (
                      branches.map((item) => (
                        <TouchableOpacity
                          key={item._id}
                          style={[
                            styles.inlineDropdownItem,
                            createForm.branchId === item._id &&
                              styles.inlineDropdownItemActive,
                          ]}
                          onPress={() => {
                            setCreateForm((prev) => ({
                              ...prev,
                              branchId: item._id,
                            }));
                            setActiveCreatePicker(null);
                          }}
                        >
                          <Text
                            style={[
                              styles.inlineDropdownText,
                              createForm.branchId === item._id &&
                                styles.inlineDropdownTextActive,
                            ]}
                          >
                            {item.name}
                          </Text>
                          {createForm.branchId === item._id && (
                            <Ionicons
                              name="checkmark"
                              size={18}
                              color={colors.brand}
                            />
                          )}
                        </TouchableOpacity>
                      ))
                    )}
                  </ScrollView>
                )}
              </View>

              {/* Subject Picker */}
              <View style={styles.formGroup}>
                <Text style={styles.formLabel}>Môn học *</Text>
                <TouchableOpacity
                  style={[
                    styles.formPicker,
                    activeCreatePicker === "subject" && styles.formPickerActive,
                  ]}
                  onPress={() =>
                    setActiveCreatePicker(
                      activeCreatePicker === "subject" ? null : "subject",
                    )
                  }
                >
                  <Text
                    style={
                      createForm.subject
                        ? styles.formPickerText
                        : styles.formPickerPlaceholder
                    }
                  >
                    {createForm.subject || "Chọn môn học"}
                  </Text>
                  <Ionicons
                    name={
                      activeCreatePicker === "subject"
                        ? "chevron-up"
                        : "chevron-down"
                    }
                    size={20}
                    color={colors.muted}
                  />
                </TouchableOpacity>
                {activeCreatePicker === "subject" && (
                  <ScrollView
                    style={styles.inlineDropdown}
                    nestedScrollEnabled
                    showsVerticalScrollIndicator={false}
                  >
                    {SUBJECTS.map((item) => (
                      <TouchableOpacity
                        key={item}
                        style={[
                          styles.inlineDropdownItem,
                          createForm.subject === item &&
                            styles.inlineDropdownItemActive,
                        ]}
                        onPress={() => {
                          setCreateForm((prev) => ({
                            ...prev,
                            subject: item,
                          }));
                          setActiveCreatePicker(null);
                        }}
                      >
                        <Text
                          style={[
                            styles.inlineDropdownText,
                            createForm.subject === item &&
                              styles.inlineDropdownTextActive,
                          ]}
                        >
                          {item}
                        </Text>
                        {createForm.subject === item && (
                          <Ionicons
                            name="checkmark"
                            size={18}
                            color={colors.brand}
                          />
                        )}
                      </TouchableOpacity>
                    ))}
                  </ScrollView>
                )}
              </View>

              {/* Grade Picker */}
              <View style={styles.formGroup}>
                <Text style={styles.formLabel}>Khối lỜp *</Text>
                <TouchableOpacity
                  style={[
                    styles.formPicker,
                    activeCreatePicker === "grade" && styles.formPickerActive,
                  ]}
                  onPress={() =>
                    setActiveCreatePicker(
                      activeCreatePicker === "grade" ? null : "grade",
                    )
                  }
                >
                  <Text
                    style={
                      createForm.grade
                        ? styles.formPickerText
                        : styles.formPickerPlaceholder
                    }
                  >
                    {createForm.grade
                      ? `Lớp ${createForm.grade}`
                      : "Chọn khối lớp"}
                  </Text>
                  <Ionicons
                    name={
                      activeCreatePicker === "grade"
                        ? "chevron-up"
                        : "chevron-down"
                    }
                    size={20}
                    color={colors.muted}
                  />
                </TouchableOpacity>
                {activeCreatePicker === "grade" && (
                  <ScrollView
                    style={styles.inlineDropdown}
                    nestedScrollEnabled
                    showsVerticalScrollIndicator={false}
                  >
                    {GRADE_LEVELS.map((item) => (
                      <TouchableOpacity
                        key={item.value}
                        style={[
                          styles.inlineDropdownItem,
                          createForm.grade === item.value &&
                            styles.inlineDropdownItemActive,
                        ]}
                        onPress={() => {
                          setCreateForm((prev) => ({
                            ...prev,
                            grade: item.value,
                          }));
                          setActiveCreatePicker(null);
                        }}
                      >
                        <Text
                          style={[
                            styles.inlineDropdownText,
                            createForm.grade === item.value &&
                              styles.inlineDropdownTextActive,
                          ]}
                        >
                          {item.label}
                        </Text>
                        {createForm.grade === item.value && (
                          <Ionicons
                            name="checkmark"
                            size={18}
                            color={colors.brand}
                          />
                        )}
                      </TouchableOpacity>
                    ))}
                  </ScrollView>
                )}
              </View>

              {/* Auto-generated Name */}
              <View style={styles.formGroup}>
                <Text style={styles.formLabel}>Tên lớp</Text>
                <TextInput
                  style={styles.formInput}
                  value={createForm.name}
                  onChangeText={(text) =>
                    setCreateForm({ ...createForm, name: text })
                  }
                  placeholder="Tên lớp sẽ được tự động tạo"
                />
              </View>

              {/* Teacher Picker */}
              <View style={styles.formGroup}>
                <Text style={styles.formLabel}>Giáo viên *</Text>
                <TouchableOpacity
                  style={[
                    styles.formPicker,
                    activeCreatePicker === "teacher" && styles.formPickerActive,
                  ]}
                  onPress={() =>
                    setActiveCreatePicker(
                      activeCreatePicker === "teacher" ? null : "teacher",
                    )
                  }
                >
                  <Text
                    style={
                      createForm.teacherId
                        ? styles.formPickerText
                        : styles.formPickerPlaceholder
                    }
                  >
                    {createForm.teacherId
                      ? teachers.find((t) => t._id === createForm.teacherId)
                          ?.fullName ||
                        teachers.find((t) => t._id === createForm.teacherId)
                          ?.name
                      : "Chọn giáo viên"}
                  </Text>
                  <Ionicons
                    name={
                      activeCreatePicker === "teacher"
                        ? "chevron-up"
                        : "chevron-down"
                    }
                    size={20}
                    color={colors.muted}
                  />
                </TouchableOpacity>
                {activeCreatePicker === "teacher" && (
                  <ScrollView
                    style={styles.inlineDropdown}
                    nestedScrollEnabled
                    showsVerticalScrollIndicator={false}
                  >
                    {teachers.length === 0 ? (
                      <Text style={styles.inlineDropdownEmpty}>
                        Không có giáo viên nào
                      </Text>
                    ) : (
                      teachers.map((item) => (
                        <TouchableOpacity
                          key={item._id}
                          style={[
                            styles.inlineDropdownItem,
                            createForm.teacherId === item._id &&
                              styles.inlineDropdownItemActive,
                          ]}
                          onPress={() => {
                            setCreateForm((prev) => ({
                              ...prev,
                              teacherId: item._id,
                            }));
                            setActiveCreatePicker(null);
                          }}
                        >
                          <View style={{ flex: 1 }}>
                            <Text
                              style={[
                                styles.inlineDropdownText,
                                createForm.teacherId === item._id &&
                                  styles.inlineDropdownTextActive,
                              ]}
                            >
                              {item.fullName || item.name || "Giáo viên"}
                            </Text>
                            <Text style={styles.inlineDropdownSubtext}>
                              {item.email}
                            </Text>
                          </View>
                          {createForm.teacherId === item._id && (
                            <Ionicons
                              name="checkmark"
                              size={18}
                              color={colors.brand}
                            />
                          )}
                        </TouchableOpacity>
                      ))
                    )}
                  </ScrollView>
                )}
              </View>

              {/* Max Students */}
              <View style={styles.formGroup}>
                <Text style={styles.formLabel}>Sĩ số tối đa</Text>
                <TextInput
                  style={styles.formInput}
                  value={createForm.maxStudents}
                  onChangeText={(text) =>
                    setCreateForm({ ...createForm, maxStudents: text })
                  }
                  placeholder="30"
                  keyboardType="numeric"
                />
              </View>

              {/* Schedules */}
              <View style={styles.formGroup}>
                <View style={styles.formLabelRow}>
                  <Text style={styles.formLabel}>Lịch học</Text>
                  <TouchableOpacity
                    onPress={addSchedule}
                    style={styles.addScheduleBtn}
                    accessibilityRole="button"
                    accessibilityLabel="Thêm mới"
                  >
                    <Ionicons name="add-circle" size={24} color={colors.brand} />
                  </TouchableOpacity>
                </View>
                {schedules.map((sch, index) => (
                  <View key={index} style={styles.scheduleFormItem}>
                    <View style={styles.scheduleFormRow}>
                      <View style={styles.scheduleFormField}>
                        <Text style={styles.scheduleFormLabel}>Ngày</Text>
                        <View style={styles.dayPickerRow}>
                          {[1, 2, 3, 4, 5, 6, 0].map((day) => (
                            <TouchableOpacity
                              key={day}
                              style={[
                                styles.dayPickerItem,
                                sch.daysOfWeek.includes(day) &&
                                  styles.dayPickerItemActive,
                              ]}
                              onPress={() =>
                                updateSchedule(index, "dayOfWeek", day)
                              }
                            >
                              <Text
                                style={[
                                  styles.dayPickerText,
                                  sch.daysOfWeek.includes(day) &&
                                    styles.dayPickerTextActive,
                                ]}
                              >
                                {DAYS_OF_WEEK[day]}
                              </Text>
                            </TouchableOpacity>
                          ))}
                        </View>
                      </View>
                    </View>
                    <View style={styles.scheduleFormRow}>
                      <View style={[styles.scheduleFormField, { flex: 1 }]}>
                        <Text style={styles.scheduleFormLabel}>Bắt đầu</Text>
                        <TextInput
                          style={styles.timeInput}
                          value={sch.startTime}
                          onChangeText={(text) =>
                            updateSchedule(index, "startTime", text)
                          }
                          placeholder="08:00"
                        />
                      </View>
                      <View style={[styles.scheduleFormField, { flex: 1 }]}>
                        <Text style={styles.scheduleFormLabel}>Kết thúc</Text>
                        <TextInput
                          style={styles.timeInput}
                          value={sch.endTime}
                          onChangeText={(text) =>
                            updateSchedule(index, "endTime", text)
                          }
                          placeholder="10:00"
                        />
                      </View>
                      <TouchableOpacity
                        style={styles.removeScheduleBtn}
                        onPress={() => removeSchedule(index)}
                        accessibilityRole="button"
                        accessibilityLabel="Xóa"
                      >
                        <Ionicons
                          name="trash-outline"
                          size={20}
                          color={colors.red}
                        />
                      </TouchableOpacity>
                    </View>
                  </View>
                ))}
              </View>

              {/* Start Date */}
              <View style={styles.formGroup}>
                <Text style={styles.formLabel}>Ngày bắt đầu</Text>
                <TouchableOpacity
                  style={styles.formPicker}
                  onPress={() => setShowStartDatePicker(true)}
                >
                  <Text
                    style={
                      createForm.startDate
                        ? styles.formPickerText
                        : styles.formPickerPlaceholder
                    }
                  >
                    {createForm.startDate
                      ? new Date(createForm.startDate).toLocaleDateString(
                          "vi-VN",
                          { day: "2-digit", month: "2-digit", year: "numeric" },
                        )
                      : "Chọn ngày bắt đầu"}
                  </Text>
                  <Ionicons name="calendar-outline" size={20} color={colors.muted} />
                </TouchableOpacity>
              </View>
              {showStartDatePicker && (
                <DateTimePicker
                  value={
                    createForm.startDate
                      ? new Date(createForm.startDate)
                      : new Date()
                  }
                  mode="date"
                  display={Platform.OS === "ios" ? "inline" : "calendar"}
                  onChange={(event: DateTimePickerEvent, date?: Date) => {
                    setShowStartDatePicker(Platform.OS === "ios");
                    if (date)
                      setCreateForm((prev) => ({
                        ...prev,
                        startDate: toLocalDateString(date),
                      }));
                  }}
                />
              )}

              {/* End Date */}
              <View style={styles.formGroup}>
                <Text style={styles.formLabel}>Ngày kết thúc</Text>
                <TouchableOpacity
                  style={styles.formPicker}
                  onPress={() => setShowEndDatePicker(true)}
                >
                  <Text
                    style={
                      createForm.endDate
                        ? styles.formPickerText
                        : styles.formPickerPlaceholder
                    }
                  >
                    {createForm.endDate
                      ? new Date(createForm.endDate).toLocaleDateString(
                          "vi-VN",
                          { day: "2-digit", month: "2-digit", year: "numeric" },
                        )
                      : "Chọn ngày kết thúc"}
                  </Text>
                  <Ionicons name="calendar-outline" size={20} color={colors.muted} />
                </TouchableOpacity>
              </View>
              {showEndDatePicker && (
                <DateTimePicker
                  value={
                    createForm.endDate
                      ? new Date(createForm.endDate)
                      : new Date()
                  }
                  mode="date"
                  display={Platform.OS === "ios" ? "inline" : "calendar"}
                  onChange={(event: DateTimePickerEvent, date?: Date) => {
                    setShowEndDatePicker(Platform.OS === "ios");
                    if (date)
                      setCreateForm((prev) => ({
                        ...prev,
                        endDate: toLocalDateString(date),
                      }));
                  }}
                />
              )}

              {/* Description */}
              <View style={styles.formGroup}>
                <Text style={styles.formLabel}>Mô tả</Text>
                <TextInput
                  style={[styles.formInput, styles.formTextarea]}
                  value={createForm.description}
                  onChangeText={(text) =>
                    setCreateForm({ ...createForm, description: text })
                  }
                  placeholder="Mô tả lớp học..."
                  multiline
                  numberOfLines={4}
                />
              </View>

              {/* Create Button */}
              <TouchableOpacity
                style={[styles.saveButton, isCreating && { opacity: 0.7 }]}
                onPress={handleCreateClass}
                disabled={isCreating}
              >
                <LinearGradient
                  colors={[colors.brand, colors.brandDark]}
                  style={styles.saveButtonGradient}
                >
                  {isCreating ? (
                    <ActivityIndicator size="small" color={colors.white} />
                  ) : (
                    <>
                      <Ionicons name="add-circle" size={20} color={colors.white} />
                      <Text style={styles.saveButtonText}>Tạo lớp học</Text>
                    </>
                  )}
                </LinearGradient>
              </TouchableOpacity>

              <View style={{ height: 40 }} />
            </ScrollView>
          </KeyboardAvoidingView>
        </SafeAreaView>
      </Modal>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: colors.page,
  },
  filterContainer: {
    backgroundColor: colors.white,
    paddingVertical: 12,
    borderBottomWidth: 1,
    borderBottomColor: colors.line,
  },
  filterScroll: {
    paddingHorizontal: 16,
  },
  filterTab: {
    minHeight: 44,
    flexDirection: "row",
    alignItems: "center",
    paddingHorizontal: 16,
    paddingVertical: 10,
    marginRight: 10,
    borderRadius: 20,
    backgroundColor: colors.page,
  },
  filterTabActive: {
    backgroundColor: colors.brandSoft,
  },
  filterText: {
    fontSize: 14,
    fontWeight: "500",
    color: colors.muted,
    marginRight: 8,
  },
  filterTextActive: {
    color: colors.brandDark,
    fontWeight: "600",
  },
  filterBadge: {
    backgroundColor: colors.graySoft,
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: 10,
  },
  filterBadgeActive: {
    backgroundColor: colors.brand,
  },
  filterBadgeText: {
    fontSize: 12,
    fontWeight: "600",
    color: colors.muted,
  },
  filterBadgeTextActive: {
    color: colors.white,
  },
  listContent: {
    padding: 16,
    paddingBottom: 32,
    flexGrow: 1,
  },
  classCard: {
    backgroundColor: colors.white,
    borderRadius: 20,
    padding: 18,
    marginBottom: 14,
    shadowColor: "#000",
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.06,
    shadowRadius: 10,
    elevation: 3,
  },
  classHeader: {
    flexDirection: "row",
    alignItems: "center",
    marginBottom: 14,
  },
  subjectIcon: {
    marginRight: 14,
  },
  classMainInfo: {
    flex: 1,
  },
  className: {
    fontSize: 17,
    fontWeight: "700",
    color: colors.ink,
    marginBottom: 3,
  },
  classSubject: {
    fontSize: 14,
    color: colors.muted,
  },
  statusBadge: {
    flexDirection: "row",
    alignItems: "center",
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 20,
  },
  activeBadge: {
    backgroundColor: colors.greenSoft,
  },
  inactiveBadge: {
    backgroundColor: colors.graySoft,
  },
  statusDot: {
    width: 6,
    height: 6,
    borderRadius: 3,
    marginRight: 6,
  },
  activeDot: {
    backgroundColor: colors.green,
  },
  inactiveDot: {
    backgroundColor: colors.muted,
  },
  statusText: {
    fontSize: 12,
    fontWeight: "600",
  },
  activeText: {
    color: colors.green,
  },
  inactiveText: {
    color: colors.muted,
  },
  classDetails: {
    backgroundColor: colors.page,
    borderRadius: 14,
    padding: 14,
    marginBottom: 14,
  },
  detailRow: {
    flexDirection: "row",
    alignItems: "center",
    marginBottom: 10,
  },
  detailIconBg: {
    width: 28,
    height: 28,
    borderRadius: 8,
    backgroundColor: colors.white,
    justifyContent: "center",
    alignItems: "center",
    marginRight: 10,
  },
  detailText: {
    fontSize: 14,
    color: colors.muted,
    flex: 1,
  },
  progressBarBg: {
    width: 60,
    height: 6,
    backgroundColor: colors.line,
    borderRadius: 3,
    overflow: "hidden",
  },
  progressBar: {
    height: "100%",
    backgroundColor: colors.brand,
    borderRadius: 3,
  },
  classFooter: {
    flexDirection: "row",
    alignItems: "center",
    paddingTop: 14,
    borderTopWidth: 1,
    borderTopColor: colors.line,
  },
  actionButton: {
    flex: 1,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    paddingVertical: 8,
    gap: 8,
  },
  actionDivider: {
    width: 1,
    height: 24,
    backgroundColor: colors.line,
  },
  actionText: {
    fontSize: 14,
    fontWeight: "600",
    color: colors.brandDark,
  },
  emptyContainer: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
    paddingVertical: 48,
  },
  emptyIconBg: {
    backgroundColor: colors.graySoft,
    width: 80,
    height: 80,
    borderRadius: 24,
    justifyContent: "center",
    alignItems: "center",
    marginBottom: 16,
  },
  emptyTitle: {
    fontSize: 18,
    fontWeight: "600",
    color: colors.ink,
    marginBottom: 6,
  },
  emptyText: {
    fontSize: 14,
    color: colors.muted,
    textAlign: "center",
  },
  // Modal Styles
  modalContainer: {
    flex: 1,
    backgroundColor: colors.white,
  },
  modalHeader: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: 16,
    paddingVertical: 12,
    borderBottomWidth: 1,
    borderBottomColor: colors.line,
  },
  backButton: {
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: colors.page,
    justifyContent: "center",
    alignItems: "center",
  },
  editButton: {
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: colors.page,
    justifyContent: "center",
    alignItems: "center",
  },
  modalTitle: {
    fontSize: 17,
    fontWeight: "600",
    color: colors.ink,
  },
  modalContent: {
    flex: 1,
    padding: 20,
  },
  detailHeader: {
    alignItems: "center",
    marginBottom: 24,
  },
  detailHeaderIconBg: {
    marginBottom: 16,
  },
  detailClassName: {
    fontSize: 22,
    fontWeight: "700",
    color: colors.ink,
    textAlign: "center",
    marginBottom: 8,
  },
  detailSubjectBadge: {
    paddingHorizontal: 16,
    paddingVertical: 6,
    borderRadius: 20,
    marginBottom: 12,
  },
  detailSubjectText: {
    fontSize: 14,
    fontWeight: "600",
  },
  detailStatusBadge: {
    flexDirection: "row",
    alignItems: "center",
    paddingHorizontal: 16,
    paddingVertical: 8,
    borderRadius: 20,
  },
  detailStatusDot: {
    width: 8,
    height: 8,
    borderRadius: 4,
    marginRight: 8,
  },
  detailStatusText: {
    fontSize: 14,
    fontWeight: "600",
  },
  infoGrid: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 10,
    marginBottom: 24,
  },
  infoCard: {
    width: "48%",
    backgroundColor: colors.white,
    borderRadius: 14,
    padding: 14,
    borderWidth: 1,
    borderColor: colors.line,
  },
  infoLabel: {
    fontSize: 12,
    color: colors.muted,
    marginTop: 8,
    marginBottom: 4,
  },
  infoValue: {
    fontSize: 15,
    fontWeight: "600",
    color: colors.ink,
  },
  scheduleSection: {
    marginBottom: 24,
  },
  sectionLabel: {
    fontSize: 16,
    fontWeight: "600",
    color: colors.ink,
    marginBottom: 12,
  },
  scheduleItem: {
    flexDirection: "row",
    alignItems: "center",
    backgroundColor: colors.brandSoft,
    borderRadius: 12,
    padding: 12,
    marginBottom: 8,
  },
  scheduleDayBadge: {
    width: 40,
    height: 40,
    borderRadius: 12,
    backgroundColor: colors.brand,
    justifyContent: "center",
    alignItems: "center",
    marginRight: 12,
  },
  scheduleDayText: {
    fontSize: 14,
    fontWeight: "700",
    color: colors.white,
  },
  scheduleInfo: {
    flex: 1,
  },
  scheduleDay: {
    fontSize: 15,
    fontWeight: "600",
    color: colors.ink,
    marginBottom: 2,
  },
  scheduleTimeRow: {
    flexDirection: "row",
    flexWrap: "wrap",
    columnGap: 12,
  },
  scheduleTime: {
    fontSize: 13,
    color: colors.muted,
  },
  descriptionSection: {
    marginBottom: 24,
  },
  descriptionText: {
    fontSize: 14,
    color: colors.muted,
    lineHeight: 22,
    backgroundColor: colors.page,
    padding: 16,
    borderRadius: 12,
  },
  // Edit Form
  editForm: {
    paddingBottom: 32,
  },
  formGroup: {
    marginBottom: 20,
  },
  formLabel: {
    fontSize: 14,
    fontWeight: "600",
    color: colors.ink,
    marginBottom: 8,
  },
  formInput: {
    backgroundColor: colors.page,
    borderWidth: 1,
    borderColor: colors.line,
    borderRadius: 12,
    paddingHorizontal: 16,
    paddingVertical: 14,
    fontSize: 16,
    color: colors.ink,
  },
  formTextarea: {
    height: 100,
    textAlignVertical: "top",
  },
  saveButton: {
    marginTop: 12,
    borderRadius: 12,
    overflow: "hidden",
  },
  saveButtonGradient: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    paddingVertical: 16,
    gap: 8,
  },
  saveButtonText: {
    fontSize: 16,
    fontWeight: "600",
    color: colors.white,
  },
  // FAB
  fab: {
    position: "absolute",
    right: 20,
    bottom: 90,
    zIndex: 100,
  },
  fabGradient: {
    width: 60,
    height: 60,
    borderRadius: 30,
    justifyContent: "center",
    alignItems: "center",
    shadowColor: colors.brand,
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.3,
    shadowRadius: 8,
    elevation: 6,
  },
  // Form Picker
  formPicker: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    backgroundColor: colors.page,
    borderWidth: 1,
    borderColor: colors.line,
    borderRadius: 12,
    paddingHorizontal: 16,
    paddingVertical: 14,
  },
  formPickerText: {
    fontSize: 16,
    color: colors.ink,
  },
  formPickerPlaceholder: {
    fontSize: 16,
    color: colors.muted,
  },
  formPickerActive: {
    borderColor: colors.brand,
    backgroundColor: colors.brandSoft,
  },
  inlineDropdown: {
    marginTop: 4,
    backgroundColor: colors.white,
    borderWidth: 1,
    borderColor: colors.brand,
    borderRadius: 12,
    maxHeight: 220,
  },
  inlineDropdownItem: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: 16,
    paddingVertical: 12,
    borderBottomWidth: 1,
    borderBottomColor: colors.line,
  },
  inlineDropdownItemActive: {
    backgroundColor: colors.brandSoft,
  },
  inlineDropdownText: {
    fontSize: 15,
    color: colors.ink,
  },
  inlineDropdownTextActive: {
    color: colors.brandDark,
    fontWeight: "600",
  },
  inlineDropdownSubtext: {
    fontSize: 12,
    color: colors.muted,
    marginTop: 2,
  },
  inlineDropdownEmpty: {
    padding: 16,
    textAlign: "center",
    color: colors.muted,
    fontSize: 14,
  },
  formLabelRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    marginBottom: 8,
  },
  addScheduleBtn: {
    padding: 4,
  },
  scheduleFormItem: {
    backgroundColor: colors.page,
    borderRadius: 12,
    padding: 12,
    marginBottom: 12,
  },
  scheduleFormRow: {
    flexDirection: "row",
    alignItems: "flex-end",
    gap: 12,
    marginBottom: 12,
  },
  scheduleFormField: {
    flex: 1,
  },
  scheduleFormLabel: {
    fontSize: 12,
    color: colors.muted,
    marginBottom: 6,
  },
  dayPickerRow: {
    flexDirection: "row",
    gap: 4,
  },
  dayPickerItem: {
    width: 36,
    height: 36,
    borderRadius: 8,
    backgroundColor: colors.white,
    justifyContent: "center",
    alignItems: "center",
    borderWidth: 1,
    borderColor: colors.line,
  },
  dayPickerItemActive: {
    backgroundColor: colors.brand,
    borderColor: colors.brand,
  },
  dayPickerText: {
    fontSize: 12,
    fontWeight: "600",
    color: colors.muted,
  },
  dayPickerTextActive: {
    color: colors.white,
  },
  timeInput: {
    backgroundColor: colors.white,
    borderWidth: 1,
    borderColor: colors.line,
    borderRadius: 8,
    paddingHorizontal: 12,
    paddingVertical: 10,
    fontSize: 14,
    color: colors.ink,
    textAlign: "center",
  },
  removeScheduleBtn: {
    width: 40,
    height: 40,
    borderRadius: 8,
    backgroundColor: colors.redSoft,
    justifyContent: "center",
    alignItems: "center",
  },
  // Picker Modal
  pickerOverlay: {
    flex: 1,
    backgroundColor: "rgba(0,0,0,0.5)",
    justifyContent: "flex-end",
  },
  pickerContainer: {
    backgroundColor: colors.white,
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    maxHeight: "60%",
    paddingBottom: 34,
  },
  pickerHeader: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: 20,
    paddingVertical: 16,
    borderBottomWidth: 1,
    borderBottomColor: colors.line,
  },
  pickerTitle: {
    fontSize: 17,
    fontWeight: "600",
    color: colors.ink,
  },
  pickerItem: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: 20,
    paddingVertical: 14,
    borderBottomWidth: 1,
    borderBottomColor: colors.line,
  },
  pickerItemActive: {
    backgroundColor: colors.brandSoft,
  },
  pickerItemText: {
    fontSize: 16,
    color: colors.ink,
  },
  pickerItemTextActive: {
    color: colors.brandDark,
    fontWeight: "600",
  },
  pickerItemSubtext: {
    fontSize: 13,
    color: colors.muted,
    marginTop: 2,
  },
  emptyPicker: {
    padding: 40,
    alignItems: "center",
  },
  emptyPickerText: {
    fontSize: 14,
    color: colors.muted,
  },
});
