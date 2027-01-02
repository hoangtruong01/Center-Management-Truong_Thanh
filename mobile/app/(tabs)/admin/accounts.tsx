import { useEffect, useRef, useState, useCallback } from "react";
import {
  AccessibilityInfo,
  View,
  Text,
  StyleSheet,
  ScrollView,
  TouchableOpacity,
  RefreshControl,
  TextInput,
  Modal,
  Alert,
  FlatList,
  ActivityIndicator,
  Platform,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { Ionicons } from "@expo/vector-icons";
import { IconText } from "@/components/ui/IconText";
import { useAuthStore } from "@/lib/stores/auth-store";
import { useBranchesStore } from "@/lib/stores/branches-store";
import { isBranchOpen } from "@/lib/branches/status";
import {
  CHILD_EMAIL_NOTE,
  defaultBranchId,
  needsBranch,
  newAccountError,
} from "@/lib/accounts/new-account";
import {
  createErrorMessage,
  takenContactErrors,
  type TakenContactErrors,
} from "@/lib/accounts/taken-contact";
import {
  canReset,
  createAccount,
  isDisabledAccount,
  MSG_CREATE_NOTE,
  MSG_DISABLED_NOTE,
  MSG_USER_GONE,
  resetConfirmText,
  isJustReset,
  RESET_AGAIN,
  resetErrorMessage,
  resetPassword,
} from "@/lib/accounts/temp-password";
import {
  canChangeStatus,
  lockConfirmText,
  needsConfirm,
  STATUS_FILTERS,
  STATUS_UI,
  StatusFilter,
  statusErrorMessage,
  statusOf,
  updateStatus,
} from "@/lib/accounts/status";
import { useAccountList } from "@/lib/accounts/account-list";
import type { LearningFilter } from "@/lib/learning/types";
import { LEARNING_LOOK, learningStatusOf, type LearningFields } from "@/lib/learning/status";
import { AccountLearning } from "@/components/learning/AccountLearning";
import { ChangeLearning } from "@/components/learning/ChangeLearning";
import { LearningFilters } from "@/components/learning/LearningFilters";
import { Chip } from "@/components/home/HomeCard";
import { countText } from "@/lib/admin/overview";
import LoadMoreFooter from "@/components/LoadMoreFooter";
import SearchBar from "@/components/SearchBar";
import TempPasswordSheet, {
  TempPasswordInfo,
} from "@/components/accounts/TempPasswordSheet";
import { colors } from "@/lib/theme/colors";

type UserRole = "student" | "parent" | "teacher" | "admin";

interface User extends LearningFields {
  _id: string;
  email: string;
  name?: string;
  fullName?: string;
  role: UserRole;
  phone?: string;
  /** active | locked | pending; missing = active (schema default). */
  status?: string;
  createdAt?: string;
}

// Helper function to get display name
const getDisplayName = (user: User): string => {
  return user.fullName || user.name || "Chưa có tên";
};

const roleTabs: {
  key: UserRole | "all";
  label: string;
  icon: any;
  color: string;
}[] = [
  { key: "all", label: "Tất cả", icon: "people", color: colors.brandDark },
  { key: "student", label: "Học sinh", icon: "school", color: colors.brandDark },
  { key: "parent", label: "Phụ huynh", icon: "people", color: colors.green },
  { key: "teacher", label: "Giáo viên", icon: "person", color: colors.amber },
  { key: "admin", label: "Quản trị", icon: "shield", color: colors.violet },
];

const getRoleBadge = (role: UserRole) => {
  switch (role) {
    case "student":
      return { label: "Học sinh", color: colors.brandDark, bg: colors.brandSoft };
    case "parent":
      return { label: "Phụ huynh", color: colors.green, bg: colors.greenSoft };
    case "teacher":
      return { label: "Giáo viên", color: colors.amber, bg: colors.amberSoft };
    case "admin":
      return { label: "Quản trị", color: colors.violet, bg: colors.violetSoft };
    default:
      return { label: "Khác", color: colors.muted, bg: colors.page };
  }
};

export default function AccountsManagementScreen() {
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [selectedRole, setSelectedRole] = useState<UserRole | "all">("all");
  const [searchQuery, setSearchQuery] = useState("");
  const [selectedUser, setSelectedUser] = useState<User | null>(null);
  const [isDetailVisible, setIsDetailVisible] = useState(false);

  // Create account modal states
  const [isCreateModalVisible, setIsCreateModalVisible] = useState(false);
  const [isCreating, setIsCreating] = useState(false);
  const [newUserForm, setNewUserForm] = useState({
    fullName: "",
    email: "",
    phone: "",
    role: "student" as UserRole,
    branchId: "",
    childEmail: "",
  });
  // Email / phone that already belongs to another account: said under the field.
  const [takenErrors, setTakenErrors] = useState<TakenContactErrors>({});
  const createScrollRef = useRef<ScrollView>(null);
  const fieldY = useRef({ email: 0, phone: 0 });
  const branches = useBranchesStore((s) => s.branches);
  const selectedBranchId = useBranchesStore((s) => s.selectedBranch?._id);
  const fetchBranches = useBranchesStore((s) => s.fetchBranches);
  const openBranches = branches.filter(isBranchOpen);

  // Temporary password box: the password stays here only while it is open.
  const currentUserId = useAuthStore((s) => s.user?._id);
  const [tempInfo, setTempInfo] = useState<TempPasswordInfo | null>(null);
  const [isResetting, setIsResetting] = useState(false);
  const [isChangingStatus, setIsChangingStatus] = useState(false);
  const [statusFilter, setStatusFilter] = useState<StatusFilter>("all");
  const [learningFilter, setLearningFilter] = useState<LearningFilter>("all");
  /** The form "Đổi trạng thái học" takes the place of the account details. */
  const [isChangingLearning, setIsChangingLearning] = useState(false);

  // iOS cannot present a modal while another one is closing: wait for it.
  const showTempPassword = (info: TempPasswordInfo) => {
    if (Platform.OS === "ios") setTimeout(() => setTempInfo(info), 450);
    else setTempInfo(info);
  };

  // Loaded page by page; role, status and search are applied by the server
  const accounts = useAccountList<User>(selectedRole, statusFilter, searchQuery, learningFilter);

  const reloadAccounts = async () => {
    if (!(await accounts.reload())) Alert.alert("Lỗi", "Không thể tải danh sách người dùng");
  };

  const onRefresh = async () => {
    setIsRefreshing(true);
    await reloadAccounts();
    setIsRefreshing(false);
  };

  // active → locked (asks first); locked → active; pending → active (approve).
  const handleChangeStatus = (user: User) => {
    if (isChangingStatus || !canChangeStatus(user._id, currentUserId)) return;
    const from = statusOf(user);
    const ui = STATUS_UI[from];
    const run = async () => {
      setIsChangingStatus(true);
      try {
        await updateStatus(user._id, ui.next);
        setIsDetailVisible(false);
        Alert.alert("Thành công", ui.done);
        reloadAccounts();
      } catch (error) {
        const message = statusErrorMessage(error);
        Alert.alert("Lỗi", message);
        if (message === MSG_USER_GONE) {
          setIsDetailVisible(false);
          reloadAccounts();
        }
      } finally {
        setIsChangingStatus(false);
      }
    };
    if (needsConfirm(from)) {
      Alert.alert(ui.action, lockConfirmText(getDisplayName(user)), [
        { text: "Huỷ", style: "cancel" },
        { text: "Khoá", style: "destructive", onPress: run },
      ]);
    } else {
      run();
    }
  };

  const handleViewDetail = (user: User) => {
    setSelectedUser(user);
    setIsChangingLearning(false);
    setIsDetailVisible(true);
  };

  const showLearning = (now: LearningFields) => {
    setSelectedUser((u) => u && { ...u, learningStatusAt: undefined, expectedReturnAt: undefined, ...now });
    setIsChangingLearning(false);
    void reloadAccounts();
  };

  const handleCreateAccount = async () => {
    // Name, email, branch (student/parent/teacher), child email (parent, optional)
    const formError = newAccountError(newUserForm);
    if (formError) {
      Alert.alert("Thiếu thông tin", formError);
      return;
    }
    if (isCreating) return;

    setTakenErrors({});
    setIsCreating(true);
    try {
      // No password is sent: the server makes a temporary one and returns
      // it once. The user must change it at first login.
      const created = await createAccount(newUserForm);
      setIsCreateModalVisible(false);
      resetCreateForm();
      reloadAccounts();
      showTempPassword({
        title: "Đã tạo tài khoản",
        name: created.name,
        email: created.email,
        password: created.tempPassword,
      });
    } catch (error) {
      const taken = takenContactErrors(error);
      if (taken) showTakenErrors(taken);
      else Alert.alert("Lỗi", createErrorMessage(error));
    } finally {
      setIsCreating(false);
    }
  };

  // The submit button is at the end of the form: bring the field back into view.
  const showTakenErrors = (taken: TakenContactErrors) => {
    setTakenErrors(taken);
    const y = taken.email ? fieldY.current.email : fieldY.current.phone;
    createScrollRef.current?.scrollTo({ y: Math.max(0, y - 16), animated: true });
    AccessibilityInfo.announceForAccessibility(
      [taken.email, taken.phone].filter(Boolean).join(" "),
    );
  };

  const resetCreateForm = () => {
    setTakenErrors({});
    setNewUserForm({
      fullName: "",
      email: "",
      phone: "",
      role: "student",
      // Preselect the branch chosen in the app (if still open)
      branchId: defaultBranchId(branches, selectedBranchId),
      childEmail: "",
    });
  };

  // Branch list for the form; loaded if this screen is opened first.
  useEffect(() => {
    if (isCreateModalVisible && branches.length === 0) fetchBranches();
  }, [isCreateModalVisible]);

  // Branches arrived after the form opened: preselect if nothing chosen yet.
  useEffect(() => {
    if (!isCreateModalVisible) return;
    setNewUserForm((prev) =>
      prev.branchId ? prev : { ...prev, branchId: defaultBranchId(branches, selectedBranchId) },
    );
  }, [branches, isCreateModalVisible]);

  const giveTempPassword = async (user: User, force = false) => {
    setIsResetting(true);
    try {
      const password = await resetPassword(user._id, force);
      setIsDetailVisible(false);
      showTempPassword({
        title: "Đã cấp mật khẩu tạm mới",
        name: getDisplayName(user),
        email: user.email,
        password,
      });
    } catch (error) {
      const message = resetErrorMessage(error);
      if (isJustReset(error)) {
        Alert.alert("Vừa cấp mật khẩu tạm", message, [
          { text: "Huỷ", style: "cancel" },
          { text: RESET_AGAIN, style: "destructive", onPress: () => giveTempPassword(user, true) },
        ]);
        return;
      }
      Alert.alert("Lỗi", message);
      if (message === MSG_USER_GONE) {
        setIsDetailVisible(false);
        reloadAccounts();
      }
    } finally {
      setIsResetting(false);
    }
  };

  const handleResetPassword = (user: User) => {
    if (isResetting) return;
    Alert.alert("Cấp lại mật khẩu", resetConfirmText(getDisplayName(user)), [
      { text: "Huỷ", style: "cancel" },
      { text: "Cấp lại", onPress: () => giveTempPassword(user) },
    ]);
  };

  const renderUserCard = ({ item: user }: { item: User }) => {
    const badge = getRoleBadge(user.role);
    const status = STATUS_UI[statusOf(user)];

    return (
      <TouchableOpacity
        style={styles.userCard}
        onPress={() => handleViewDetail(user)}
        activeOpacity={0.7}
      >
        <View style={[styles.userAvatar, { backgroundColor: badge.bg }]}>
          <Text style={[styles.userAvatarText, { color: badge.color }]}>
            {getDisplayName(user).charAt(0)?.toUpperCase() || "?"}
          </Text>
        </View>

        <View style={styles.userInfo}>
          <Text style={styles.userName}>{getDisplayName(user)}</Text>
          <Text style={styles.userEmail}>{user.email}</Text>
          {user.phone && (
            <IconText icon="call" size={13} style={styles.userPhone}>
              {user.phone}
            </IconText>
          )}
        </View>

        <View style={styles.userRight}>
          <View style={[styles.roleBadge, { backgroundColor: badge.bg }]}>
            <Text style={[styles.roleBadgeText, { color: badge.color }]}>
              {badge.label}
            </Text>
          </View>
          <View
            style={[styles.statusBadge, { backgroundColor: status.background }]}
          >
            <View style={[styles.statusDot, { backgroundColor: status.dot }]} />
            <Text style={[styles.statusText, { color: status.color }]}>
              {status.short}
            </Text>
          </View>
          {user.role === "student" && learningStatusOf(user.learningStatus) !== "active" && (
            <Chip {...LEARNING_LOOK[learningStatusOf(user.learningStatus)]} />
          )}
        </View>
      </TouchableOpacity>
    );
  };

  return (
    <SafeAreaView style={styles.container} edges={["left", "right"]}>
      {/* Summary Header - No duplicate title */}
      <View style={[styles.header, { backgroundColor: colors.brand }]}>
        <View style={styles.headerContent}>
          <Ionicons name="people" size={28} color={colors.white} />
          <View style={styles.headerInfo}>
            <Text style={styles.headerValue}>{countText(accounts.total)}</Text>
            <Text style={styles.headerSubtitle}>người dùng trong hệ thống</Text>
          </View>
          <TouchableOpacity
            style={styles.addButton}
            onPress={() => {
              resetCreateForm();
              setIsCreateModalVisible(true);
            }}
            accessibilityRole="button"
            accessibilityLabel="Thêm mới"
          >
            <Ionicons name="add" size={24} color={colors.brandDark} />
          </TouchableOpacity>
        </View>
      </View>

      {/* Stats Cards */}
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        style={styles.statsScrollView}
        contentContainerStyle={styles.statsContainer}
      >
        {[
          { label: "Học sinh", value: accounts.roles.student, color: colors.brandDark },
          { label: "Phụ huynh", value: accounts.roles.parent, color: colors.green },
          { label: "Giáo viên", value: accounts.roles.teacher, color: colors.amber },
          { label: "Quản trị", value: accounts.roles.admin, color: colors.violet },
        ].map((stat, index) => (
          <View
            key={index}
            style={[styles.statCard, { borderColor: stat.color }]}
          >
            <Text style={[styles.statValue, { color: stat.color }]}>
              {countText(stat.value)}
            </Text>
            <Text style={styles.statLabel}>{stat.label}</Text>
          </View>
        ))}
      </ScrollView>

      {/* Search Bar */}
      <SearchBar
        value={searchQuery}
        onChange={setSearchQuery}
        placeholder="Tìm kiếm theo tên, email hoặc SĐT..."
      />

      {/* Role Tabs */}
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        style={styles.tabsScrollView}
        contentContainerStyle={styles.tabsContainer}
      >
        {roleTabs.map((tab) => (
          <TouchableOpacity
            key={tab.key}
            style={[
              styles.roleTab,
              selectedRole === tab.key && { backgroundColor: tab.color },
            ]}
            onPress={() => {
              setSelectedRole(tab.key);
              setLearningFilter("all");
            }}
          >
            <Ionicons
              name={tab.icon}
              size={16}
              color={selectedRole === tab.key ? colors.white : tab.color}
            />
            <Text
              style={[
                styles.roleTabText,
                selectedRole === tab.key && { color: colors.white },
              ]}
            >
              {tab.label}
            </Text>
          </TouchableOpacity>
        ))}
      </ScrollView>

      {/* Status filter */}
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        style={styles.statusFilterScroll}
        contentContainerStyle={styles.tabsContainer}
      >
        {STATUS_FILTERS.map((f) => {
          const active = statusFilter === f.key;
          return (
            <TouchableOpacity
              key={f.key}
              style={[styles.statusChip, active && styles.statusChipActive]}
              onPress={() => setStatusFilter(f.key)}
              accessibilityRole="button"
              accessibilityState={{ selected: active }}
            >
              <Text
                style={[
                  styles.statusChipText,
                  active && styles.statusChipTextActive,
                ]}
              >
                {f.label} ({countText(accounts.statuses[f.key])})
              </Text>
            </TouchableOpacity>
          );
        })}
      </ScrollView>

      {selectedRole === "student" && accounts.learningCounts && (
        <LearningFilters counts={accounts.learningCounts} value={learningFilter} onChange={setLearningFilter} />
      )}

      {/* Users List */}
      {accounts.loading && !isRefreshing ? (
        <View style={styles.loadingContainer}>
          <ActivityIndicator size="large" color={colors.brandDark} />
          <Text style={styles.loadingText}>Đang tải...</Text>
        </View>
      ) : (
        <FlatList
          style={{ flex: 1 }}
          data={accounts.items}
          renderItem={renderUserCard}
          keyExtractor={(item) => item._id}
          contentContainerStyle={styles.listContent}
          showsVerticalScrollIndicator={false}
          refreshControl={
            <RefreshControl refreshing={isRefreshing} onRefresh={onRefresh} />
          }
          onEndReached={accounts.loadMore}
          onEndReachedThreshold={0.5}
          ListFooterComponent={
            <LoadMoreFooter
              loading={accounts.loadingMore}
              error={accounts.error || accounts.moreError}
              onRetry={accounts.retry}
            />
          }
          ListEmptyComponent={
            accounts.loading || accounts.error ? null : (
              <View style={styles.emptyContainer}>
                <Ionicons name="people-outline" size={48} color={colors.line} />
                <Text style={styles.emptyText}>
                  Không tìm thấy người dùng nào
                </Text>
              </View>
            )
          }
        />
      )}

      {/* User Detail Modal */}
      <Modal
        visible={isDetailVisible}
        animationType="slide"
        presentationStyle="pageSheet"
        onRequestClose={() => setIsDetailVisible(false)}
      >
        <SafeAreaView style={styles.modalContainer}>
          <View style={styles.modalHeader}>
            <TouchableOpacity onPress={() => setIsDetailVisible(false)} accessibilityRole="button" accessibilityLabel="Đóng">
              <Ionicons name="close" size={24} color={colors.ink} />
            </TouchableOpacity>
            <Text style={styles.modalTitle}>{isChangingLearning ? "Đổi trạng thái học" : "Chi tiết tài khoản"}</Text>
            <View style={{ width: 24 }} />
          </View>

          {selectedUser && isChangingLearning && (
            <ChangeLearning
              userId={selectedUser._id}
              name={getDisplayName(selectedUser)}
              onCancel={() => setIsChangingLearning(false)}
              onDone={showLearning}
            />
          )}
          {selectedUser && !isChangingLearning && (
            <ScrollView style={styles.modalContent}>
              <View style={styles.modalUserHeader}>
                <View
                  style={[
                    styles.modalAvatar,
                    { backgroundColor: getRoleBadge(selectedUser.role).bg },
                  ]}
                >
                  <Text
                    style={[
                      styles.modalAvatarText,
                      { color: getRoleBadge(selectedUser.role).color },
                    ]}
                  >
                    {getDisplayName(selectedUser).charAt(0)?.toUpperCase() ||
                      "?"}
                  </Text>
                </View>
                <Text style={styles.modalUserName}>
                  {getDisplayName(selectedUser)}
                </Text>
                <View
                  style={[
                    styles.roleBadge,
                    { backgroundColor: getRoleBadge(selectedUser.role).bg },
                  ]}
                >
                  <Text
                    style={[
                      styles.roleBadgeText,
                      { color: getRoleBadge(selectedUser.role).color },
                    ]}
                  >
                    {getRoleBadge(selectedUser.role).label}
                  </Text>
                </View>
              </View>

              <View style={styles.infoSection}>
                <View style={styles.infoRow}>
                  <Ionicons name="mail-outline" size={20} color={colors.muted} />
                  <View style={styles.infoContent}>
                    <Text style={styles.infoLabel}>Email</Text>
                    <Text style={styles.infoValue}>{selectedUser.email}</Text>
                  </View>
                </View>

                {selectedUser.phone && (
                  <View style={styles.infoRow}>
                    <Ionicons name="call-outline" size={20} color={colors.muted} />
                    <View style={styles.infoContent}>
                      <Text style={styles.infoLabel}>Số điện thoại</Text>
                      <Text style={styles.infoValue}>{selectedUser.phone}</Text>
                    </View>
                  </View>
                )}

                <View style={styles.infoRow}>
                  <Ionicons
                    name="checkmark-circle-outline"
                    size={20}
                    color={colors.muted}
                  />
                  <View style={styles.infoContent}>
                    <Text style={styles.infoLabel}>Trạng thái</Text>
                    <Text
                      style={[
                        styles.infoValue,
                        { color: STATUS_UI[statusOf(selectedUser)].color },
                      ]}
                    >
                      {STATUS_UI[statusOf(selectedUser)].label}
                    </Text>
                  </View>
                </View>

                {selectedUser.createdAt && (
                  <View style={styles.infoRow}>
                    <Ionicons
                      name="calendar-outline"
                      size={20}
                      color={colors.muted}
                    />
                    <View style={styles.infoContent}>
                      <Text style={styles.infoLabel}>Ngày tạo</Text>
                      <Text style={styles.infoValue}>
                        {new Date(selectedUser.createdAt).toLocaleDateString(
                          "vi-VN",
                        )}
                      </Text>
                    </View>
                  </View>
                )}
              </View>

              {selectedUser.role === "student" && (
                <AccountLearning
                  key={selectedUser._id}
                  userId={selectedUser._id}
                  name={getDisplayName(selectedUser)}
                  now={selectedUser}
                  onChange={() => setIsChangingLearning(true)}
                  onBack={showLearning}
                />
              )}

              <View style={styles.actionButtons}>
                {canReset(selectedUser._id, currentUserId) && (
                  <View>
                    <TouchableOpacity
                      style={[
                        styles.actionButton,
                        { backgroundColor: colors.brandSoft },
                        isResetting && { opacity: 0.6 },
                      ]}
                      onPress={() => handleResetPassword(selectedUser)}
                      disabled={isResetting}
                      accessibilityRole="button"
                      accessibilityLabel={`Cấp lại mật khẩu cho ${getDisplayName(selectedUser)}`}
                    >
                      {isResetting ? (
                        <ActivityIndicator color={colors.brandDark} />
                      ) : (
                        <Ionicons name="key-outline" size={20} color={colors.brandDark} />
                      )}
                      <Text
                        style={[styles.actionButtonText, { color: colors.brandDark }]}
                      >
                        Cấp lại mật khẩu
                      </Text>
                    </TouchableOpacity>
                    {isDisabledAccount(selectedUser) && (
                      <Text style={styles.resetNote}>{MSG_DISABLED_NOTE}</Text>
                    )}
                  </View>
                )}
                {canChangeStatus(selectedUser._id, currentUserId) &&
                  (() => {
                    const from = statusOf(selectedUser);
                    const ui = STATUS_UI[from];
                    return (
                      <TouchableOpacity
                        style={[
                          styles.actionButton,
                          { backgroundColor: ui.actionBackground },
                          isChangingStatus && { opacity: 0.6 },
                        ]}
                        onPress={() => handleChangeStatus(selectedUser)}
                        disabled={isChangingStatus}
                        accessibilityRole="button"
                        accessibilityLabel={`${ui.action}: ${getDisplayName(selectedUser)}`}
                      >
                        {isChangingStatus ? (
                          <ActivityIndicator color={ui.actionColor} />
                        ) : (
                          <Ionicons
                            name={
                              from === "active"
                                ? "lock-closed-outline"
                                : from === "locked"
                                  ? "lock-open-outline"
                                  : "checkmark-circle-outline"
                            }
                            size={20}
                            color={ui.actionColor}
                          />
                        )}
                        <Text
                          style={[
                            styles.actionButtonText,
                            { color: ui.actionColor },
                          ]}
                        >
                          {ui.action}
                        </Text>
                      </TouchableOpacity>
                    );
                  })()}
              </View>
            </ScrollView>
          )}
        </SafeAreaView>
      </Modal>

      {/* Create Account Modal */}
      <Modal
        visible={isCreateModalVisible}
        animationType="slide"
        presentationStyle="pageSheet"
        onRequestClose={() => setIsCreateModalVisible(false)}
      >
        <SafeAreaView style={styles.modalContainer}>
          <View style={styles.modalHeader}>
            <TouchableOpacity onPress={() => setIsCreateModalVisible(false)} accessibilityRole="button" accessibilityLabel="Đóng">
              <Ionicons name="close" size={24} color={colors.ink} />
            </TouchableOpacity>
            <Text style={styles.modalTitle}>Tạo tài khoản mới</Text>
            <View style={{ width: 24 }} />
          </View>

          <ScrollView ref={createScrollRef} style={styles.modalContent}>
            {/* Role Selector */}
            <Text style={styles.formLabel}>Loại tài khoản</Text>
            <View style={styles.roleSelector}>
              {(["student", "parent", "teacher"] as UserRole[]).map((role) => {
                const badge = getRoleBadge(role);
                return (
                  <TouchableOpacity
                    key={role}
                    style={[
                      styles.roleSelectorItem,
                      newUserForm.role === role && {
                        borderColor: badge.color,
                        backgroundColor: badge.bg,
                      },
                    ]}
                    onPress={() =>
                      setNewUserForm((prev) => ({ ...prev, role }))
                    }
                  >
                    <Ionicons
                      name={
                        role === "student"
                          ? "school"
                          : role === "parent"
                            ? "people"
                            : "person"
                      }
                      size={20}
                      color={
                        newUserForm.role === role ? badge.color : colors.muted
                      }
                    />
                    <Text
                      style={[
                        styles.roleSelectorText,
                        newUserForm.role === role && { color: badge.color },
                      ]}
                    >
                      {badge.label}
                    </Text>
                  </TouchableOpacity>
                );
              })}
            </View>

            {/* Branch: required for student, parent, teacher */}
            {needsBranch(newUserForm.role) && (
              <>
                <Text style={styles.formLabel}>Cơ sở *</Text>
                {openBranches.length === 0 ? (
                  <TouchableOpacity onPress={() => fetchBranches()} accessibilityRole="button">
                    <Text style={styles.branchEmpty}>
                      Chưa có danh sách cơ sở. Bấm để tải lại.
                    </Text>
                  </TouchableOpacity>
                ) : (
                  <View style={styles.branchChips}>
                    {openBranches.map((b) => {
                      const active = newUserForm.branchId === b._id;
                      return (
                        <TouchableOpacity
                          key={b._id}
                          style={[styles.branchChip, active && styles.branchChipActive]}
                          onPress={() =>
                            setNewUserForm((prev) => ({ ...prev, branchId: b._id }))
                          }
                          accessibilityRole="button"
                          accessibilityState={{ selected: active }}
                        >
                          <Text style={[styles.branchChipText, active && styles.branchChipTextActive]}>
                            {b.name}
                          </Text>
                        </TouchableOpacity>
                      );
                    })}
                  </View>
                )}
              </>
            )}

            {/* Full Name */}
            <Text style={styles.formLabel}>Họ và tên *</Text>
            <View style={styles.inputContainer}>
              <Ionicons name="person-outline" size={20} color={colors.muted} />
              <TextInput
                style={styles.formInput}
                placeholder="Nhập họ và tên"
                placeholderTextColor={colors.muted}
                value={newUserForm.fullName}
                onChangeText={(text) =>
                  setNewUserForm((prev) => ({ ...prev, fullName: text }))
                }
              />
            </View>

            {/* Email */}
            <Text
              style={styles.formLabel}
              onLayout={(e) => { fieldY.current.email = e.nativeEvent.layout.y; }}
            >
              Email *
            </Text>
            <View style={[styles.inputContainer, !!takenErrors.email && styles.inputContainerError]}>
              <Ionicons name="mail-outline" size={20} color={colors.muted} />
              <TextInput
                style={styles.formInput}
                placeholder="Nhập email"
                placeholderTextColor={colors.muted}
                keyboardType="email-address"
                autoCapitalize="none"
                value={newUserForm.email}
                onChangeText={(text) => {
                  setNewUserForm((prev) => ({ ...prev, email: text }));
                  setTakenErrors((prev) => ({ ...prev, email: undefined }));
                }}
              />
            </View>
            {!!takenErrors.email && <Text style={styles.fieldError}>{takenErrors.email}</Text>}

            {/* Phone */}
            <Text
              style={styles.formLabel}
              onLayout={(e) => { fieldY.current.phone = e.nativeEvent.layout.y; }}
            >
              Số điện thoại
            </Text>
            <View style={[styles.inputContainer, !!takenErrors.phone && styles.inputContainerError]}>
              <Ionicons name="call-outline" size={20} color={colors.muted} />
              <TextInput
                style={styles.formInput}
                placeholder="Nhập số điện thoại"
                placeholderTextColor={colors.muted}
                keyboardType="phone-pad"
                value={newUserForm.phone}
                onChangeText={(text) => {
                  setNewUserForm((prev) => ({ ...prev, phone: text }));
                  setTakenErrors((prev) => ({ ...prev, phone: undefined }));
                }}
              />
            </View>
            {!!takenErrors.phone && <Text style={styles.fieldError}>{takenErrors.phone}</Text>}

            {/* Parent: child's email (optional) links the parent to the student */}
            {newUserForm.role === "parent" && (
              <>
                <Text style={styles.formLabel}>Email học sinh (con)</Text>
                <View style={styles.inputContainer}>
                  <Ionicons name="school-outline" size={20} color={colors.muted} />
                  <TextInput
                    style={styles.formInput}
                    placeholder="Email tài khoản học sinh"
                    placeholderTextColor={colors.muted}
                    keyboardType="email-address"
                    autoCapitalize="none"
                    value={newUserForm.childEmail}
                    onChangeText={(text) =>
                      setNewUserForm((prev) => ({ ...prev, childEmail: text }))
                    }
                  />
                </View>
                <Text style={styles.fieldHint}>{CHILD_EMAIL_NOTE}</Text>
              </>
            )}

            {/* No password field: the server makes a temporary one. */}
            <View style={styles.createNote}>
              <Ionicons
                name="information-circle-outline"
                size={18}
                color={colors.brandDark}
              />
              <Text style={styles.createNoteText}>{MSG_CREATE_NOTE}</Text>
            </View>

            {/* Submit Button */}
            <TouchableOpacity
              style={[
                styles.submitButton,
                isCreating && styles.submitButtonDisabled,
              ]}
              onPress={handleCreateAccount}
              disabled={isCreating}
            >
              {isCreating ? (
                <ActivityIndicator color={colors.white} />
              ) : (
                <>
                  <Ionicons name="add-circle" size={20} color={colors.white} />
                  <Text style={styles.submitButtonText}>Tạo tài khoản</Text>
                </>
              )}
            </TouchableOpacity>
          </ScrollView>
        </SafeAreaView>
      </Modal>

      <TempPasswordSheet info={tempInfo} onClose={() => setTempInfo(null)} />
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: colors.page,
  },
  // Header
  header: {
    paddingTop: 16,
    paddingBottom: 16,
    paddingHorizontal: 20,
    borderBottomLeftRadius: 20,
    borderBottomRightRadius: 20,
  },
  headerContent: {
    flexDirection: "row",
    alignItems: "center",
    gap: 14,
  },
  headerInfo: {
    flex: 1,
  },
  headerValue: {
    fontSize: 28,
    fontWeight: "700",
    color: colors.white,
  },
  headerTitle: {
    fontSize: 22,
    fontWeight: "700",
    color: colors.white,
  },
  headerSubtitle: {
    fontSize: 13,
    color: colors.white,
    marginTop: 2,
  },
  // Stats
  statsScrollView: {
    marginTop: 16,
    maxHeight: 110,
  },
  statsContainer: {
    paddingHorizontal: 16,
    paddingRight: 24,
    gap: 12,
  },
  statCard: {
    backgroundColor: colors.white,
    borderRadius: 16,
    padding: 16,
    width: 100,
    minWidth: 100,
    alignItems: "center",
    justifyContent: "center",
    borderWidth: 2,
    shadowColor: "#000",
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.05,
    shadowRadius: 4,
    elevation: 2,
  },
  statValue: {
    fontSize: 26,
    fontWeight: "700",
    lineHeight: 32,
  },
  statLabel: {
    fontSize: 12,
    color: colors.muted,
    marginTop: 6,
    fontWeight: "500",
    textAlign: "center",
  },
  // Tabs
  tabsScrollView: {
    marginBottom: 12,
    maxHeight: 50,
  },
  tabsContainer: {
    paddingHorizontal: 16,
    paddingRight: 24,
  },
  roleTab: {
    minHeight: 44,
    flexDirection: "row",
    alignItems: "center",
    paddingHorizontal: 16,
    paddingVertical: 10,
    borderRadius: 20,
    backgroundColor: colors.white,
    marginRight: 10,
    gap: 6,
    shadowColor: "#000",
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.08,
    shadowRadius: 3,
    elevation: 2,
  },
  roleTabText: {
    fontSize: 13,
    fontWeight: "600",
    color: colors.muted,
  },
  // List
  listContent: {
    paddingHorizontal: 16,
    paddingBottom: 100,
  },
  userCard: {
    flexDirection: "row",
    alignItems: "center",
    backgroundColor: colors.white,
    borderRadius: 16,
    padding: 16,
    marginBottom: 12,
    shadowColor: "#000",
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.05,
    shadowRadius: 6,
    elevation: 2,
  },
  userAvatar: {
    width: 50,
    height: 50,
    borderRadius: 16,
    justifyContent: "center",
    alignItems: "center",
    marginRight: 14,
  },
  userAvatarText: {
    fontSize: 20,
    fontWeight: "700",
  },
  userInfo: {
    flex: 1,
  },
  userName: {
    fontSize: 16,
    fontWeight: "600",
    color: colors.ink,
  },
  userEmail: {
    fontSize: 13,
    color: colors.muted,
    marginTop: 3,
  },
  userPhone: {
    fontSize: 12,
    color: colors.muted,
    marginTop: 3,
  },
  userRight: {
    alignItems: "flex-end",
    gap: 8,
  },
  roleBadge: {
    paddingHorizontal: 12,
    paddingVertical: 5,
    borderRadius: 12,
  },
  roleBadgeText: {
    fontSize: 11,
    fontWeight: "600",
  },
  statusBadge: {
    flexDirection: "row",
    alignItems: "center",
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 12,
    gap: 5,
  },
  statusDot: {
    width: 6,
    height: 6,
    borderRadius: 3,
  },
  statusText: {
    fontSize: 10,
    fontWeight: "600",
  },
  // Loading & Empty
  loadingContainer: {
    flex: 1,
    justifyContent: "center",
    alignItems: "center",
  },
  loadingText: {
    marginTop: 12,
    fontSize: 14,
    color: colors.muted,
  },
  emptyContainer: {
    flex: 1,
    justifyContent: "center",
    alignItems: "center",
    paddingTop: 60,
  },
  emptyText: {
    fontSize: 14,
    color: colors.muted,
    marginTop: 12,
  },
  // Modal
  modalContainer: {
    flex: 1,
    backgroundColor: colors.white,
  },
  modalHeader: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: 16,
    paddingVertical: 14,
    borderBottomWidth: 1,
    borderBottomColor: colors.line,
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
  modalUserHeader: {
    alignItems: "center",
    marginBottom: 24,
  },
  modalAvatar: {
    width: 80,
    height: 80,
    borderRadius: 24,
    justifyContent: "center",
    alignItems: "center",
    marginBottom: 12,
  },
  modalAvatarText: {
    fontSize: 32,
    fontWeight: "700",
  },
  modalUserName: {
    fontSize: 20,
    fontWeight: "700",
    color: colors.ink,
    marginBottom: 8,
  },
  // Info Section
  infoSection: {
    backgroundColor: colors.page,
    borderRadius: 16,
    padding: 16,
  },
  infoRow: {
    flexDirection: "row",
    alignItems: "center",
    paddingVertical: 12,
    borderBottomWidth: 1,
    borderBottomColor: colors.line,
  },
  infoContent: {
    marginLeft: 12,
    flex: 1,
  },
  infoLabel: {
    fontSize: 12,
    color: colors.muted,
  },
  infoValue: {
    fontSize: 15,
    fontWeight: "500",
    color: colors.ink,
    marginTop: 2,
  },
  // Actions
  actionButtons: {
    marginTop: 24,
    gap: 12,
    paddingBottom: 40,
  },
  actionButton: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    padding: 14,
    borderRadius: 12,
    gap: 8,
  },
  actionButtonText: {
    fontSize: 15,
    fontWeight: "600",
  },
  statusFilterScroll: {
    flexGrow: 0,
    marginTop: 8,
    marginBottom: 8,
  },
  statusChip: {
    minHeight: 44,
    justifyContent: "center",
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 16,
    backgroundColor: colors.white,
    borderWidth: 1,
    borderColor: colors.line,
  },
  statusChipActive: {
    backgroundColor: colors.brand,
    borderColor: colors.brand,
  },
  statusChipText: {
    fontSize: 12,
    fontWeight: "600",
    color: colors.muted,
  },
  statusChipTextActive: {
    color: colors.white,
  },
  resetNote: {
    fontSize: 12,
    color: colors.amber,
    marginTop: 6,
    textAlign: "center",
  },
  createNote: {
    flexDirection: "row",
    gap: 8,
    backgroundColor: colors.brandSoft,
    borderRadius: 12,
    padding: 12,
    marginTop: 20,
  },
  createNoteText: {
    flex: 1,
    fontSize: 13,
    color: colors.brandDark,
    lineHeight: 19,
  },
  // Add Button in Header
  addButton: {
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: colors.white,
    justifyContent: "center",
    alignItems: "center",
  },
  // Create Account Form
  formLabel: {
    fontSize: 14,
    fontWeight: "600",
    color: colors.ink,
    marginBottom: 8,
    marginTop: 16,
  },
  roleSelector: {
    flexDirection: "row",
    gap: 10,
  },
  roleSelectorItem: {
    flex: 1,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 6,
    paddingVertical: 12,
    borderRadius: 12,
    borderWidth: 2,
    borderColor: colors.line,
    backgroundColor: colors.white,
  },
  roleSelectorText: {
    fontSize: 13,
    fontWeight: "600",
    color: colors.muted,
  },
  branchChips: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 8,
  },
  branchChip: {
    minHeight: 44,
    paddingHorizontal: 14,
    paddingVertical: 10,
    borderRadius: 20,
    borderWidth: 1.5,
    borderColor: colors.line,
    backgroundColor: colors.white,
  },
  branchChipActive: {
    borderColor: colors.brand,
    backgroundColor: colors.brandSoft,
  },
  branchChipText: {
    fontSize: 13,
    fontWeight: "600",
    color: colors.muted,
  },
  branchChipTextActive: {
    color: colors.brandDark,
  },
  branchEmpty: {
    fontSize: 13,
    color: colors.amber,
    lineHeight: 19,
  },
  fieldHint: {
    fontSize: 12,
    color: colors.muted,
    marginTop: 6,
  },
  inputContainer: {
    flexDirection: "row",
    alignItems: "center",
    backgroundColor: colors.white,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: colors.line,
    paddingHorizontal: 14,
    gap: 10,
  },
  inputContainerError: {
    borderColor: colors.red,
  },
  fieldError: {
    fontSize: 13,
    color: colors.red,
    marginTop: 6,
  },
  formInput: {
    flex: 1,
    height: 48,
    fontSize: 15,
    color: colors.ink,
  },
  submitButton: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: colors.brand,
    borderRadius: 12,
    paddingVertical: 14,
    marginTop: 24,
    gap: 8,
  },
  submitButtonDisabled: {
    backgroundColor: colors.muted,
  },
  submitButtonText: {
    fontSize: 16,
    fontWeight: "600",
    color: colors.white,
  },
});
