import { useCallback, useRef } from "react";
import { FlatList, RefreshControl, StyleSheet, Text, TouchableOpacity, View } from "react-native";
import { Redirect, router, useFocusEffect } from "expo-router";
import { Ionicons } from "@expo/vector-icons";
import LoadMoreFooter from "@/components/LoadMoreFooter";
import { LoadingState, MessageState, ScreenHeader, styles as ui } from "@/components/assignments/ui";
import { LeaveCard } from "@/components/leave/LeaveCard";
import { ReviewList } from "@/components/leave/ReviewList";
import { getLeavePage, MSG_NOT_OPEN, type LeaveRequest } from "@/lib/leave/api";
import { useCancelLeave } from "@/lib/leave/use-cancel-leave";
import { usePagedList } from "@/lib/paging/use-paged-list";
import { useAuthStore } from "@/lib/stores/auth-store";
import { colors } from "@/lib/theme/colors";

const ALL = [{}];
const newRequest = () => router.push("/leave/form");

/** Teachers answer requests here, parents follow theirs; admins have them in "Yêu cầu cần xử lý". */
export default function LeaveListScreen() {
  const role = useAuthStore((s) => s.user?.role);
  if (role === "teacher") return <ReviewList />;
  if (role === "admin") return <Redirect href="/(tabs)/admin/requests" />;
  return <ParentLeaveList isParent={role === "parent"} />;
}

/** The parent's leave requests, all children together, newest first. */
function ParentLeaveList({ isParent }: { isParent: boolean }) {
  const list = usePagedList<LeaveRequest>(getLeavePage, isParent ? ALL : null, "Không tải được đơn xin nghỉ.");
  const { busyId, ask } = useCancelLeave(list.reload);

  // The first load is the list's own; again when coming back from a request or the form
  const seen = useRef(false);
  const { reload } = list;
  useFocusEffect(
    useCallback(() => {
      if (seen.current) void reload();
      seen.current = true;
    }, [reload]),
  );

  if (!isParent) {
    return (
      <View style={styles.screen}>
        <ScreenHeader title="Đơn xin nghỉ" />
        <MessageState icon="lock-closed-outline" title="Chỉ phụ huynh xem được danh sách này" />
      </View>
    );
  }

  const empty = list.items.length === 0;
  const notOpen = list.error === MSG_NOT_OPEN;
  return (
    <View style={styles.screen}>
      <ScreenHeader
        title="Đơn xin nghỉ"
        right={
          notOpen ? undefined : (
            <TouchableOpacity onPress={newRequest} style={ui.headerAction} accessibilityRole="button" accessibilityLabel="Đơn xin nghỉ mới">
              <Ionicons name="add" size={18} color={colors.white} />
              <Text style={ui.headerActionText}>Mới</Text>
            </TouchableOpacity>
          )
        }
      />
      {empty && list.loading ? (
        <LoadingState />
      ) : empty && list.error ? (
        <MessageState
          icon={notOpen ? "information-circle-outline" : "cloud-offline-outline"}
          title={notOpen ? "Chưa xin nghỉ trên ứng dụng được" : "Không tải được đơn xin nghỉ"}
          text={list.error}
          actionLabel={notOpen ? undefined : "Thử lại"}
          onAction={reload}
        />
      ) : (
        <FlatList
          data={list.items}
          keyExtractor={(r) => r._id}
          contentContainerStyle={styles.list}
          refreshControl={<RefreshControl refreshing={list.loading} onRefresh={reload} />}
          onEndReached={list.loadMore}
          renderItem={({ item }) => <LeaveCard item={item} busy={busyId === item._id} onCancel={() => ask(item._id)} />}
          ListEmptyComponent={
            <MessageState icon="document-text-outline" title="Bạn chưa gửi đơn xin nghỉ nào" actionLabel="Xin nghỉ" onAction={newRequest} />
          }
          ListFooterComponent={<LoadMoreFooter loading={list.loadingMore} error={list.error ?? list.moreError} onRetry={list.retry} />}
        />
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.page },
  list: { padding: 16, gap: 10, flexGrow: 1 },
});
