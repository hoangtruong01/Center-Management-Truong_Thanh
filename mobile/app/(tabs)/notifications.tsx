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
} from "react-native";
import { router, useLocalSearchParams } from "expo-router";
import { SafeAreaView } from "react-native-safe-area-context";
import { Ionicons } from "@expo/vector-icons";
import {
  useNotificationsStore,
  Notification,
  canDeleteNotification,
  useAuthStore,
  useChildrenStore,
} from "@/lib/stores";
import { Swipeable } from "react-native-gesture-handler";
import { Alert } from "react-native";
import LoadMoreFooter from "@/components/LoadMoreFooter";
import { friendlyError } from "@/lib/errors";
import { DASH, toDate } from "@/lib/format/date";
import {
  inAppRouteFor,
  openNotificationTarget,
} from "@/lib/notifications/open-target";
import { AnnouncementDetail } from "@/components/notifications/AnnouncementDetail";
import { ANNOUNCEMENT, notificationTypeConfig } from "@/lib/notifications/type-config";
import { colors, tones } from "@/lib/theme/colors";
import { unreadFor } from "@/lib/notifications/unread";

const { width } = Dimensions.get("window");

const getNotificationConfig = notificationTypeConfig;

const formatDate = (date: Date) => {
  const d = toDate(date);
  if (!d) return DASH;
  const now = new Date();
  const diff = now.getTime() - d.getTime();
  const minutes = Math.floor(diff / 60000);
  const hours = Math.floor(diff / 3600000);
  const days = Math.floor(diff / 86400000);

  if (minutes < 1) return "Vừa xong";
  if (minutes < 60) return `${minutes} phút trước`;
  if (hours < 24) return `${hours} giờ trước`;
  if (days < 7) return `${days} ngày trước`;
  return d.toLocaleDateString("vi-VN");
};

const formatFullDate = (date: Date) => {
  const d = toDate(date);
  if (!d) return DASH;
  return d.toLocaleDateString("vi-VN", {
    weekday: "long",
    year: "numeric",
    month: "long",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
};

export default function NotificationsScreen() {
  const {
    notifications,
    nextCursor,
    unreadCount,
    unreadByStudent,
    isLoading,
    isLoadingMore,
    moreFailed,
    error,
    fetchNotifications,
    loadMore,
    markAsRead,
    markAllAsRead,
    deleteNotification,
    deleteAllNotifications,
  } = useNotificationsStore();

  const [selectedNotification, setSelectedNotification] =
    useState<Notification | null>(null);
  const [isDetailVisible, setIsDetailVisible] = useState(false);

  // Parents with several children see the selected child's notifications plus
  // those not about a child (general ones, the parent's own). The tab badge
  // still counts everything, so nothing about another child is missed.
  const userId = useAuthStore((s) => s.user?._id);
  const isParent = useAuthStore((s) => s.user?.role === "parent");
  const { children, selectedChild, setSelectedChild, fetchChildren } =
    useChildrenStore();

  useEffect(() => {
    if (isParent && userId && children.length === 0) fetchChildren(userId);
  }, [isParent, userId]);

  const filterByChild = isParent && children.length >= 2 && !!selectedChild;
  const childFilter = filterByChild ? (selectedChild?._id ?? null) : null;

  // The server filters by child: each child has its own pages
  useEffect(() => {
    fetchNotifications({ studentId: childFilter });
  }, [childFilter]);

  const {
    shown: visibleUnread,
    others: otherChildUnread,
    otherIds: otherChildIds,
  } = unreadFor({ unreadCount, unreadByStudent }, childFilter);
  const childName = (id: string) => {
    const child = children.find((c) => c._id === id);
    return child?.name;
  };
  const otherChildText =
    otherChildIds.length === 1 && childName(otherChildIds[0])
      ? `${childName(otherChildIds[0])} có ${otherChildUnread} thông báo chưa đọc`
      : `Con khác có ${otherChildUnread} thông báo chưa đọc`;

  const switchToOtherChild = () => {
    const target = children.find((c) => otherChildIds.includes(c._id));
    if (target) setSelectedChild(target);
  };

  // With the child filter, the other children's unread ones stay unread
  const handleMarkAllRead = async () => {
    try {
      await markAllAsRead(childFilter);
    } catch (error) {
      Alert.alert(
        "Chưa đánh dấu được",
        friendlyError(error, "Không đánh dấu đã đọc được. Vui lòng thử lại."),
      );
    }
  };

  const onRefresh = () => fetchNotifications();

  const handleNotificationPress = (notification: Notification) => {
    if (!notification.isRead) {
      markAsRead(notification._id);
    }
    // Has an in-app link (e.g. "/assignments/<id>"): open it, switching the
    // parent to that child first. Unsafe/unknown links show the detail instead.
    const route = notification.type === ANNOUNCEMENT ? null : inAppRouteFor(notification.link);
    if (route) {
      openNotificationTarget({ studentId: notification.studentId, route });
      return;
    }
    showDetail(notification);
  };

  const showDetail = (notification: Notification) => {
    setSelectedNotification(notification);
    setIsDetailVisible(true);
  };

  // A tapped push about an announcement: opened once the newest list is there
  const { open } = useLocalSearchParams<{ open?: string }>();
  const [wanted, setWanted] = useState<{ id: string; asked: boolean } | null>(null);
  useEffect(() => {
    if (!open) return;
    setWanted({ id: open, asked: false });
    // Cleared: the same one can be opened again
    router.setParams({ open: undefined });
    void fetchNotifications().then(() => setWanted((w) => (w?.id === open ? { ...w, asked: true } : w)));
  }, [open]);
  useEffect(() => {
    if (!wanted) return;
    const found = notifications.find((n) => n._id === wanted.id);
    if (!found && (!wanted.asked || isLoading)) return;
    setWanted(null);
    if (found) showDetail(found);
    else if (!error) Alert.alert("Không thấy thông báo này", "Trung tâm có thể đã thu hồi thông báo, hoặc bạn đã xoá.");
  }, [wanted, notifications, isLoading, error]);

  const closeDetail = () => {
    setIsDetailVisible(false);
    setSelectedNotification(null);
  };

  // "Xóa hết" only removes the user's own notifications; general notifications
  // from the center stay. With the child filter, the ones about another child
  // stay too; the parent's own ones (about no child) go for every child.
  const personalCount = notifications.filter((n) => !n.isBroadcast).length;
  const hasBroadcasts = personalCount < notifications.length;
  const canDeleteAll = personalCount > 0 || !!nextCursor;

  // The child named in the question, even if another one is selected meanwhile
  const deleteAll = async (studentId: string | null) => {
    try {
      await deleteAllNotifications(studentId);
    } catch (error) {
      Alert.alert(
        "Chưa xóa được thông báo",
        friendlyError(error, "Không thể xóa thông báo. Vui lòng thử lại."),
      );
    }
  };

  const handleDeleteAll = () => {
    if (!canDeleteAll) return;

    let message = "Bạn có chắc chắn muốn xóa tất cả thông báo không?";
    if (filterByChild) {
      message = `Xóa tất cả thông báo của ${selectedChild?.name || "con đang chọn"}, kể cả thông báo cũ chưa tải? Thông báo riêng của bạn, không về con nào, cũng bị xóa và không còn hiện khi xem con khác.\n\nThông báo của con khác và thông báo chung của trung tâm vẫn được giữ lại.`;
    } else if (nextCursor) {
      message = "Xóa tất cả thông báo của bạn, cả những thông báo cũ chưa tải? Thông báo chung của trung tâm vẫn được giữ lại.";
    } else if (hasBroadcasts) {
      message = `Xóa ${personalCount} thông báo của bạn? Thông báo chung của trung tâm vẫn được giữ lại.`;
    }

    Alert.alert("Xác nhận xóa", message, [
      { text: "Hủy", style: "cancel" },
      {
        text: "Xóa hết",
        style: "destructive",
        onPress: () => deleteAll(childFilter),
      },
    ]);
  };

  const handleDelete = async (id: string) => {
    try {
      await deleteNotification(id);
    } catch (error) {
      Alert.alert(
        "Chưa xóa được thông báo",
        friendlyError(error, "Không thể xóa thông báo. Vui lòng thử lại."),
      );
    }
  };

  const renderRightActions = (id: string) => {
    return (
      <TouchableOpacity
        style={styles.deleteAction}
        onPress={() => handleDelete(id)}
        accessibilityRole="button"
        accessibilityLabel="Xóa thông báo"
      >
        <Ionicons name="trash-outline" size={24} color={colors.white} />
        <Text style={styles.deleteActionText}>Xóa</Text>
      </TouchableOpacity>
    );
  };

  const renderNotification = ({ item }: { item: Notification }) => {
    const config = getNotificationConfig(item.type, item.link);
    const tone = tones[config.tone];
    const card = (
        <TouchableOpacity
          style={[
            styles.notificationCard,
            !item.isRead && styles.unreadNotification,
          ]}
          onPress={() => handleNotificationPress(item)}
          activeOpacity={0.7}
        >
          <View style={[styles.iconContainer, { backgroundColor: tone.soft }]}>
            <Ionicons name={config.icon} size={22} color={tone.color} />
          </View>
          <View style={styles.notificationContent}>
            <View style={styles.notificationHeader}>
              <Text
                style={[
                  styles.notificationTitle,
                  !item.isRead && styles.unreadTitle,
                ]}
                numberOfLines={1}
              >
                {item.title}
              </Text>
              {!item.isRead && <View style={styles.unreadDot} />}
            </View>
            <Text style={styles.notificationText} numberOfLines={2}>
              {item.content}
            </Text>
            <View style={styles.notificationFooter}>
              <Ionicons name="time-outline" size={12} color={colors.muted} />
              <Text style={styles.notificationTime}>
                {formatDate(item.createdAt)}
              </Text>
            </View>
          </View>
          <Ionicons name="chevron-forward" size={20} color={colors.muted} />
        </TouchableOpacity>
    );

    // General notifications can only be deleted by admins
    if (!canDeleteNotification(item)) return card;

    return (
      <Swipeable
        renderRightActions={() => renderRightActions(item._id)}
        friction={2}
        rightThreshold={40}
      >
        {card}
      </Swipeable>
    );
  };

  return (
    <SafeAreaView style={styles.container} edges={["left", "right"]}>
      {/* Header Stats */}
      <View style={styles.headerStats}>
        <View style={styles.statCard}>
          <View
            style={[styles.statIconBg, { backgroundColor: tones.gray.soft }]}
          >
            <Ionicons name="notifications" size={18} color={tones.gray.color} />
          </View>
          <View style={styles.statInfo}>
            <Text style={styles.statValue}>
              {notifications.length}
              {nextCursor ? "+" : ""}
            </Text>
            <Text style={styles.statLabel}>Tổng số</Text>
          </View>
        </View>
        <View style={styles.statDivider} />
        <View style={styles.statCard}>
          <View
            style={[styles.statIconBg, { backgroundColor: tones.brand.soft }]}
          >
            <Ionicons name="mail-unread" size={18} color={tones.brand.color} />
          </View>
          <View style={styles.statInfo}>
            <Text style={styles.statValue}>{visibleUnread}</Text>
            <Text style={styles.statLabel}>Chưa đọc</Text>
          </View>
        </View>
      </View>

      {/* Child filter (parents with 2+ children) */}
      {filterByChild && (
        <View style={styles.childFilter}>
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            contentContainerStyle={styles.childChips}
          >
            {children.map((child) => {
              const active = child._id === selectedChild?._id;
              return (
                <TouchableOpacity
                  key={child._id}
                  onPress={() => setSelectedChild(child)}
                  style={[styles.childChip, active && styles.childChipActive]}
                  accessibilityRole="button"
                  accessibilityState={{ selected: active }}
                  accessibilityLabel={`Xem thông báo của ${child.name}`}
                >
                  <Text
                    style={[
                      styles.childChipText,
                      active && styles.childChipTextActive,
                    ]}
                  >
                    {child.name}
                  </Text>
                </TouchableOpacity>
              );
            })}
          </ScrollView>
          {otherChildUnread > 0 && (
            <TouchableOpacity
              onPress={switchToOtherChild}
              style={styles.otherChildBanner}
              accessibilityRole="button"
            >
              <Ionicons name="people" size={16} color={colors.brandDark} />
              <Text style={styles.otherChildText}>{otherChildText}</Text>
              <Text style={styles.otherChildAction}>Xem</Text>
            </TouchableOpacity>
          )}
        </View>
      )}

      {/* Header Actions */}
      {notifications.length > 0 && (
        <View style={styles.headerActions}>
          {visibleUnread > 0 && (
            <TouchableOpacity
              onPress={handleMarkAllRead}
              style={styles.markAllButton}
            >
              <Ionicons name="checkmark-done" size={18} color={colors.brandDark} />
              <Text style={styles.markAllRead}>Đánh dấu đã đọc</Text>
            </TouchableOpacity>
          )}
          
          {canDeleteAll && (
            <TouchableOpacity
              onPress={handleDeleteAll}
              style={[styles.markAllButton, { backgroundColor: colors.redSoft, marginLeft: 8 }]}
            >
              <Ionicons name="trash" size={18} color={colors.red} />
              <Text style={[styles.markAllRead, { color: colors.red }]}>Xóa hết</Text>
            </TouchableOpacity>
          )}
        </View>
      )}

      {/* Notifications List */}
      <FlatList
        data={notifications}
        keyExtractor={(item) => item._id}
        renderItem={renderNotification}
        contentContainerStyle={styles.listContent}
        refreshControl={
          <RefreshControl refreshing={isLoading} onRefresh={onRefresh} />
        }
        showsVerticalScrollIndicator={false}
        // After a failed page only "Thử lại" asks again
        onEndReached={() => !moreFailed && loadMore()}
        onEndReachedThreshold={0.5}
        ListFooterComponent={
          notifications.length > 0 || error ? (
            <LoadMoreFooter
              loading={isLoadingMore}
              error={error || (moreFailed ? "Chưa tải được thông báo cũ hơn." : null)}
              onRetry={() => (error ? fetchNotifications() : loadMore())}
              endText={nextCursor || isLoading ? undefined : "Bạn đã xem hết thông báo"}
            />
          ) : null
        }
        ListEmptyComponent={isLoading || error ? null :
          <View style={styles.emptyContainer}>
            <View style={styles.emptyIconBg}>
              <Ionicons
                name="notifications-outline"
                size={48}
                color={colors.muted}
              />
            </View>
            <Text style={styles.emptyTitle}>Không có thông báo</Text>
            <Text style={styles.emptyText}>Bạn chưa có thông báo nào</Text>
          </View>
        }
      />

      {/* Notification Detail Modal */}
      <Modal
        visible={isDetailVisible}
        animationType="slide"
        presentationStyle="pageSheet"
        onRequestClose={closeDetail}
      >
        <SafeAreaView style={styles.modalContainer}>
          {/* Modal Header */}
          <View style={styles.modalHeader}>
            <TouchableOpacity onPress={closeDetail} style={styles.backButton} accessibilityRole="button" accessibilityLabel="Quay lại">
              <Ionicons name="arrow-back" size={24} color={colors.ink} />
            </TouchableOpacity>
            <Text style={styles.modalTitle}>Chi tiết thông báo</Text>
            <View style={{ width: 40 }} />
          </View>

          {selectedNotification?.type === ANNOUNCEMENT ? (
            <ScrollView style={styles.modalContent}>
              <AnnouncementDetail
                title={selectedNotification.title}
                content={selectedNotification.content}
                sentAt={selectedNotification.createdAt}
                onBack={closeDetail}
              />
            </ScrollView>
          ) : selectedNotification && (
            <ScrollView
              style={styles.modalContent}
              showsVerticalScrollIndicator={false}
            >
              {/* Notification Type Badge */}
              {(() => {
                const config = getNotificationConfig(selectedNotification.type, selectedNotification.link);
                const tone = tones[config.tone];
                return (
                  <View style={styles.detailTypeContainer}>
                    <View
                      style={[
                        styles.detailIconBg,
                        { backgroundColor: tone.soft },
                      ]}
                    >
                      <Ionicons name={config.icon} size={32} color={tone.color} />
                    </View>
                    <View
                      style={[
                        styles.detailTypeBadge,
                        { backgroundColor: tone.soft },
                      ]}
                    >
                      <Text
                        style={[
                          styles.detailTypeText,
                          { color: tone.color },
                        ]}
                      >
                        {config.label}
                      </Text>
                    </View>
                  </View>
                );
              })()}

              {/* Title */}
              <Text style={styles.detailTitle}>
                {selectedNotification.title}
              </Text>

              {/* Time */}
              <View style={styles.detailTimeContainer}>
                <Ionicons name="time-outline" size={16} color={colors.muted} />
                <Text style={styles.detailTime}>
                  {formatFullDate(selectedNotification.createdAt)}
                </Text>
              </View>

              {/* Content */}
              <View style={styles.detailContentCard}>
                <Text style={styles.detailContentLabel}>Nội dung</Text>
                <Text style={styles.detailContent}>
                  {selectedNotification.content}
                </Text>
              </View>

              {/* Status */}
              <View style={styles.detailStatusContainer}>
                <View style={styles.detailStatusRow}>
                  <View style={styles.detailStatusItem}>
                    <View
                      style={[
                        styles.detailStatusDot,
                        {
                          backgroundColor: selectedNotification.isRead
                            ? colors.green
                            : colors.brand,
                        },
                      ]}
                    />
                    <Text style={styles.detailStatusText}>
                      {selectedNotification.isRead ? "Đã đọc" : "Chưa đọc"}
                    </Text>
                  </View>
                </View>
              </View>
            </ScrollView>
          )}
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
  headerStats: {
    flexDirection: "row",
    backgroundColor: colors.white,
    marginHorizontal: 16,
    marginTop: 16,
    borderRadius: 16,
    padding: 16,
    shadowColor: "#000",
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.06,
    shadowRadius: 8,
    elevation: 3,
  },
  statCard: {
    flex: 1,
    flexDirection: "row",
    alignItems: "center",
  },
  statIconBg: {
    width: 40,
    height: 40,
    borderRadius: 12,
    justifyContent: "center",
    alignItems: "center",
    marginRight: 12,
  },
  statInfo: {
    flex: 1,
  },
  statValue: {
    fontSize: 20,
    fontWeight: "bold",
    color: colors.ink,
  },
  statLabel: {
    fontSize: 12,
    color: colors.muted,
    marginTop: 2,
  },
  statDivider: {
    width: 1,
    height: 40,
    backgroundColor: colors.line,
    marginHorizontal: 16,
  },
  childFilter: {
    paddingTop: 12,
    gap: 8,
  },
  childChips: {
    paddingHorizontal: 16,
    gap: 8,
  },
  childChip: {
    minHeight: 44,
    paddingHorizontal: 14,
    borderRadius: 18,
    borderWidth: 1,
    borderColor: colors.line,
    backgroundColor: colors.white,
    justifyContent: "center",
  },
  childChipActive: {
    backgroundColor: colors.brand,
    borderColor: colors.brand,
  },
  childChipText: {
    fontSize: 14,
    color: colors.ink,
    fontWeight: "500",
  },
  childChipTextActive: {
    color: colors.white,
    fontWeight: "700",
  },
  otherChildBanner: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    marginHorizontal: 16,
    paddingHorizontal: 12,
    minHeight: 44,
    borderRadius: 12,
    backgroundColor: colors.brandSoft,
  },
  otherChildText: {
    flex: 1,
    fontSize: 13,
    color: colors.brandDark,
  },
  otherChildAction: {
    fontSize: 13,
    fontWeight: "700",
    color: colors.brandDark,
  },
  headerActions: {
    flexDirection: "row",
    justifyContent: "flex-end",
    alignItems: "center",
    paddingHorizontal: 16,
    paddingVertical: 12,
  },
  markAllButton: {
    minHeight: 44,
    flexDirection: "row",
    alignItems: "center",
    backgroundColor: colors.brandSoft,
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: 20,
    gap: 6,
  },
  markAllRead: {
    fontSize: 14,
    fontWeight: "600",
    color: colors.brandDark,
  },
  listContent: {
    padding: 16,
    paddingTop: 8,
    paddingBottom: 32,
    flexGrow: 1,
  },
  notificationCard: {
    flexDirection: "row",
    backgroundColor: colors.white,
    borderRadius: 16,
    padding: 16,
    marginBottom: 10,
    shadowColor: "#000",
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.05,
    shadowRadius: 8,
    elevation: 2,
    alignItems: "center",
  },
  unreadNotification: {
    backgroundColor: colors.white,
    borderLeftWidth: 4,
    borderLeftColor: colors.brand,
  },
  iconContainer: {
    width: 46,
    height: 46,
    borderRadius: 14,
    justifyContent: "center",
    alignItems: "center",
    marginRight: 14,
  },
  notificationContent: {
    flex: 1,
  },
  notificationHeader: {
    flexDirection: "row",
    alignItems: "center",
    marginBottom: 6,
  },
  notificationTitle: {
    fontSize: 15,
    fontWeight: "500",
    color: colors.ink,
    flex: 1,
  },
  unreadTitle: {
    fontWeight: "700",
    color: colors.ink,
  },
  unreadDot: {
    width: 10,
    height: 10,
    borderRadius: 5,
    backgroundColor: colors.brand,
    marginLeft: 8,
  },
  notificationText: {
    fontSize: 14,
    color: colors.muted,
    lineHeight: 20,
    marginBottom: 8,
  },
  notificationFooter: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
  },
  notificationTime: {
    fontSize: 12,
    color: colors.muted,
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
  modalTitle: {
    fontSize: 17,
    fontWeight: "600",
    color: colors.ink,
  },
  modalContent: {
    flex: 1,
    padding: 20,
  },
  detailTypeContainer: {
    alignItems: "center",
    marginBottom: 24,
  },
  detailIconBg: {
    width: 72,
    height: 72,
    borderRadius: 24,
    justifyContent: "center",
    alignItems: "center",
    marginBottom: 12,
  },
  detailTypeBadge: {
    paddingHorizontal: 16,
    paddingVertical: 6,
    borderRadius: 20,
  },
  detailTypeText: {
    fontSize: 14,
    fontWeight: "600",
  },
  detailTitle: {
    fontSize: 22,
    fontWeight: "700",
    color: colors.ink,
    textAlign: "center",
    marginBottom: 12,
  },
  detailTimeContainer: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 6,
    marginBottom: 24,
  },
  detailTime: {
    fontSize: 14,
    color: colors.muted,
  },
  detailContentCard: {
    backgroundColor: colors.page,
    borderRadius: 16,
    padding: 20,
    marginBottom: 20,
  },
  detailContentLabel: {
    fontSize: 12,
    fontWeight: "600",
    color: colors.muted,
    textTransform: "uppercase",
    marginBottom: 8,
  },
  detailContent: {
    fontSize: 16,
    color: colors.ink,
    lineHeight: 26,
  },
  detailStatusContainer: {
    backgroundColor: colors.white,
    borderRadius: 16,
    padding: 16,
    borderWidth: 1,
    borderColor: colors.line,
  },
  detailStatusRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
  },
  detailStatusItem: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
  },
  detailStatusDot: {
    width: 10,
    height: 10,
    borderRadius: 5,
  },
  detailStatusText: {
    fontSize: 14,
    color: colors.ink,
    fontWeight: "500",
  },
  deleteAction: {
    backgroundColor: colors.red,
    justifyContent: "center",
    alignItems: "center",
    width: 80,
    height: "83%",
    marginTop: 0,
    marginBottom: 10,
    borderRadius: 16,
    marginLeft: 10,
  },
  deleteActionText: {
    color: colors.white,
    fontSize: 12,
    fontWeight: "bold",
    marginTop: 4,
  },
});
