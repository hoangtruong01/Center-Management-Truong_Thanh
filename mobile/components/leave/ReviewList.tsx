import { useMemo, useState } from "react";
import { FlatList, RefreshControl, StyleSheet, View } from "react-native";
import LoadMoreFooter from "@/components/LoadMoreFooter";
import { LoadingState, MessageState, ScreenHeader, Segmented } from "@/components/assignments/ui";
import { useLoad } from "@/lib/home/use-load";
import { useOnReturn } from "@/lib/home/use-now";
import { fetchPendingLeaves, getLeavePage, MSG_NOT_OPEN_STAFF, type LeaveRequest } from "@/lib/leave/api";
import { useReviewLeave } from "@/lib/leave/use-review-leave";
import { usePagedList } from "@/lib/paging/use-paged-list";
import { colors } from "@/lib/theme/colors";
import { LeaveCard } from "./LeaveCard";
import { RejectSheet } from "./RejectSheet";
import { ReviewCard } from "./ReviewCard";

type Tab = "pending" | "closed";

const getPage = (params: Record<string, string | number>) => getLeavePage(params, MSG_NOT_OPEN_STAFF);

/** Requests of the teacher's own classes: approve or refuse right in the list. */
export function ReviewList() {
  const [tab, setTab] = useState<Tab>("pending");
  const parts = useMemo(() => [{ status: tab }], [tab]);
  const list = usePagedList<LeaveRequest>(getPage, parts, "Không tải được đơn xin nghỉ.");
  const waiting = useLoad("leaves", fetchPendingLeaves);
  const reload = () => {
    void waiting.reload();
    void list.reload();
  };
  useOnReturn(reload);
  const { busyId, approve, askReject, sheet } = useReviewLeave(reload);

  const empty = list.items.length === 0;
  const notOpen = list.error === MSG_NOT_OPEN_STAFF;
  return (
    <View style={styles.screen}>
      <ScreenHeader title="Đơn xin nghỉ">
        <Segmented<Tab>
          options={[
            { key: "pending", label: waiting.data === null ? "Chờ duyệt" : `Chờ duyệt (${waiting.data})` },
            { key: "closed", label: "Đã xử lý" },
          ]}
          value={tab}
          onChange={setTab}
        />
      </ScreenHeader>
      {empty && list.loading ? (
        <LoadingState />
      ) : empty && list.error ? (
        <MessageState
          icon={notOpen ? "information-circle-outline" : "cloud-offline-outline"}
          title={notOpen ? "Chưa có đơn xin nghỉ trên ứng dụng" : "Không tải được đơn xin nghỉ"}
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
          renderItem={({ item }) =>
            item.status === "pending" ? (
              <ReviewCard item={item} busy={busyId === item._id} onApprove={() => approve(item)} onReject={() => askReject(item)} />
            ) : (
              <LeaveCard item={item} />
            )
          }
          ListEmptyComponent={
            <MessageState
              icon="document-text-outline"
              title={tab === "pending" ? "Không có đơn nào chờ duyệt" : "Chưa có đơn nào đã xử lý"}
            />
          }
          ListFooterComponent={<LoadMoreFooter loading={list.loadingMore} error={list.error ?? list.moreError} onRetry={list.retry} />}
        />
      )}
      <RejectSheet {...sheet} />
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.page },
  list: { padding: 16, gap: 10, flexGrow: 1 },
});
