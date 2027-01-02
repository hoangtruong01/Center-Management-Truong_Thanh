"use client";

import { useReducer, useState } from "react";
import { Megaphone, Plus } from "lucide-react";
import AnnouncementDialog from "@/components/admin/announcements/announcement-dialog";
import ComposeDialog from "@/components/admin/announcements/compose-dialog";
import { FIELD } from "@/components/admin/scholarships/parts";
import {
  ActionButton,
  LoadFailed,
  OverviewCard,
  OverviewLoading,
  OverviewNote,
  OverviewRow,
  ProgressBar,
  Tag,
} from "@/components/overview/overview-ui";
import { Button } from "@/components/ui/button";
import { Icon, IconTile } from "@/components/ui/icon";
import { recipientsText, useAnnouncements, type Announcement } from "@/lib/admin/announcements";
import { momentOf } from "@/lib/admin/maintenance";
import { MAX_SEARCH, useUrlSearch } from "@/lib/paging/url-query";
import { cn } from "@/lib/utils";

/** Thông báo từ trung tâm: soạn, danh sách đã gửi, chi tiết và thu hồi. */
export default function AnnouncementsView() {
  const { q, text, setText } = useUrlSearch();
  const [version, reload] = useReducer((n: number) => n + 1, 0);
  const list = useAnnouncements(q, version);
  const { items } = list;
  const [isComposing, setIsComposing] = useState(false);
  const [openId, setOpenId] = useState<string | null>(null);
  const opened = items?.find(({ id }) => id === openId);

  const composeButton = (
    <Button type="button" className="min-h-10" onClick={() => setIsComposing(true)}>
      <Icon icon={Plus} flat />
      Soạn thông báo
    </Button>
  );
  const isEmpty = !q && !text && !list.error && items?.length === 0;

  return (
    <div className="space-y-4">
      {isEmpty ? (
        <section className="flex flex-col items-center gap-2 rounded-[20px] bg-white px-4 py-10 text-center">
          <IconTile icon={Megaphone} />
          <h2 className="font-bold text-gray-900">Chưa gửi thông báo nào</h2>
          <p className="max-w-md text-sm text-gray-600">
            Soạn thông báo để báo lịch nghỉ, họp phụ huynh hoặc việc chung của trung tâm.
          </p>
          <div className="mt-2">{composeButton}</div>
        </section>
      ) : (
        <>
          <div className="flex flex-wrap gap-2">
            <input
              type="search"
              value={text}
              onChange={(e) => setText(e.target.value)}
              maxLength={MAX_SEARCH}
              aria-label="Tìm thông báo"
              placeholder="Tìm theo tiêu đề, nội dung"
              className={cn(FIELD, "w-auto min-w-0 flex-1 basis-52")}
            />
            {composeButton}
          </div>
          <OverviewCard title="Đã gửi">
            {list.error ? (
              <LoadFailed onRetry={list.retry}>{list.error}</LoadFailed>
            ) : !items ? (
              <OverviewLoading>Đang tải thông báo đã gửi...</OverviewLoading>
            ) : items.length === 0 ? (
              <OverviewNote>Không có thông báo phù hợp.</OverviewNote>
            ) : (
              <ul aria-busy={list.loading} className={cn(list.loading && "opacity-60")}>
                {items.map((item) => (
                  <Row key={item.id} item={item} onOpen={() => setOpenId(item.id)} />
                ))}
              </ul>
            )}
            {!list.error && list.moreError && <LoadFailed onRetry={list.loadMore}>{list.moreError}</LoadFailed>}
            {!list.error && list.hasMore && !list.moreError && (
              <div className="border-t border-gray-200 px-4 py-2.5 text-center">
                <Button
                  type="button"
                  variant="outline"
                  className="min-h-10"
                  aria-disabled={list.isLoadingMore}
                  onClick={list.loadMore}
                >
                  {list.isLoadingMore ? "Đang tải..." : "Xem thêm"}
                </Button>
              </div>
            )}
          </OverviewCard>
        </>
      )}

      {isComposing && (
        <ComposeDialog
          onClose={() => setIsComposing(false)}
          onSent={() => {
            setIsComposing(false);
            reload();
          }}
        />
      )}
      {opened && (
        <AnnouncementDialog
          item={opened}
          onRecalled={(at) => list.markRecalled(opened.id, at)}
          onClose={() => setOpenId(null)}
        />
      )}
    </div>
  );
}

function Row({ item, onOpen }: { item: Announcement; onOpen: () => void }) {
  const { readCount, recipientCount, recalledAt } = item;
  return (
    <OverviewRow
      lead={<IconTile icon={Megaphone} tone={recalledAt ? "gray" : "blue"} />}
      title={item.title}
      detail={
        <>
          {recipientsText(item)}
          <br />
          {momentOf(item.sentAt)}
        </>
      }
    >
      <div className="ml-auto flex items-center gap-3">
        {recalledAt ? (
          <Tag tone="gray">Đã thu hồi</Tag>
        ) : (
          <div className="flex items-center gap-2.5 text-[13px] text-gray-600">
            <span className="whitespace-nowrap">
              <b className="tabular-nums text-gray-900">
                {readCount}/{recipientCount}
              </b>{" "}
              đã đọc
            </span>
            <div className="w-24 max-sm:hidden [&>div]:mt-0">
              <ProgressBar percent={recipientCount ? Math.min(100, (readCount / recipientCount) * 100) : 0} color="var(--color-blue-600)" />
            </div>
          </div>
        )}
        <ActionButton label="Chi tiết" target={item.title} onClick={onOpen} />
      </div>
    </OverviewRow>
  );
}
