import { useEffect, useState } from "react";
import {
  Alert,
  FlatList,
  RefreshControl,
  ScrollView,
  Text,
  TouchableOpacity,
  View,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { Ionicons } from "@expo/vector-icons";
import ChildSelector from "@/components/ChildSelector";
import LoadMoreFooter from "@/components/LoadMoreFooter";
import SearchBar from "@/components/SearchBar";
import { LearningCard } from "@/components/learning/LearningCard";
import { PastClasses } from "@/components/learning/PastClasses";
import { ClassCard } from "@/components/classes/ClassCard";
import { ClassDetailModal } from "@/components/classes/ClassDetailModal";
import { CreateClassModal } from "@/components/classes/CreateClassModal";
import { styles } from "@/components/classes/list-styles";
import { countText } from "@/lib/admin/overview";
import { useAdminClassList } from "@/lib/classes/admin-class-list";
import type { ClassFilter } from "@/lib/classes/admin-class-list";
import { learningNow } from "@/lib/learning/status";
import { useOwnLearning } from "@/lib/learning/use-own-learning";
import { useClassDetail } from "@/lib/classes/use-class-detail";
import { useCreateClass } from "@/lib/classes/use-create-class";
import {
  useAuthStore,
  useBranchesStore,
  useChildrenStore,
  useClassesStore,
  useUsersStore,
  getUserDisplayName,
} from "@/lib/stores";
import { colors } from "@/lib/theme/colors";

export default function ClassesScreen() {
  const { classes, isLoading, error, fetchClasses } = useClassesStore();
  const { fetchBranches } = useBranchesStore();
  const { fetchUsers } = useUsersStore();
  const { user } = useAuthStore();
  const [activeFilter, setActiveFilter] = useState<ClassFilter>("all");
  const [searchQuery, setSearchQuery] = useState("");
  const isAdmin = user?.role === "admin";
  const isParent = user?.role === "parent";
  const isFamily = isParent || user?.role === "student";
  const [loaded, setLoaded] = useState(false);
  const [version, setVersion] = useState(0);
  // Admin: loaded page by page. Other roles: the full list of the store.
  const adminList = useAdminClassList(isAdmin, activeFilter, searchQuery);

  // Multi-child support for parent
  const { selectedChild, fetchChildren } = useChildrenStore();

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
      setLoaded(true);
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
    setVersion((v) => v + 1);
    if (isAdmin) {
      await reloadAdminList();
    } else if (isParent && selectedChild?._id) {
      if (user?._id) void fetchChildren(user._id);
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

  const detail = useClassDetail(reloadClasses);
  const create = useCreateClass(reloadClasses);

  const filteredClasses = isAdmin ? adminList.items : classes.filter((c) => {
    if (activeFilter === "active") return c.isActive;
    if (activeFilter === "inactive") return !c.isActive;
    return true;
  });

  const learnerId = isParent ? selectedChild?._id : isFamily ? user?._id : undefined;
  const noClass = loaded && !isLoading && !error && classes.length === 0;
  const ownLearning = useOwnLearning(isFamily && !isParent ? user?._id : undefined, noClass, version);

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
        renderItem={({ item }) => (
          <ClassCard
            item={item}
            onOpen={() => detail.open(item)}
            onEdit={isAdmin ? () => detail.open(item, true) : undefined}
          />
        )}
        contentContainerStyle={styles.listContent}
        refreshControl={
          <RefreshControl refreshing={isAdmin ? adminList.loading : isLoading} onRefresh={onRefresh} />
        }
        showsVerticalScrollIndicator={false}
        onEndReached={isAdmin ? adminList.loadMore : undefined}
        onEndReachedThreshold={0.5}
        ListHeaderComponent={
          isFamily ? (
            <LearningCard
              now={isParent ? learningNow(selectedChild) : ownLearning}
              name={isParent ? (selectedChild?.name ?? "") : user ? getUserDisplayName(user) : ""}
              parent={isParent}
            />
          ) : null
        }
        ListFooterComponent={
          isFamily && activeFilter !== "active" ? (
            <PastClasses studentId={learnerId} version={version} />
          ) : isAdmin ? (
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
              {searchQuery.trim() ? "Không tìm thấy lớp học" : isFamily ? "Hiện không học lớp nào" : "Chưa có lớp học"}
            </Text>
            <Text style={styles.emptyText}>
              {searchQuery.trim()
                ? "Thử tìm với từ khóa khác"
                : isFamily
                  ? "Được xếp vào lớp thì lớp đó hiện ở đây"
                  : "Bạn chưa được phân công vào lớp học nào"}
            </Text>
          </View>
        }
      />

      <ClassDetailModal detail={detail} isAdmin={isAdmin} />

      {/* FAB - Add Class Button (Admin only) */}
      {isAdmin && (
        <TouchableOpacity
          style={styles.fab}
          onPress={create.open}
          activeOpacity={0.8}
          accessibilityRole="button"
          accessibilityLabel="Tạo lớp học mới"
        >
          <View style={[styles.fabGradient, { backgroundColor: colors.brand }]}>
            <Ionicons name="add" size={28} color={colors.white} />
          </View>
        </TouchableOpacity>
      )}

      <CreateClassModal create={create} />
    </SafeAreaView>
  );
}
