import { Banknote, CalendarDays, Inbox, Wallet, type LucideIcon } from "lucide-react";
import {
  ActionLink,
  LoadFailed,
  OverviewCard,
  OverviewLoading,
  OverviewNote,
  OverviewRow,
} from "@/components/overview/overview-ui";
import { IconTile, type IconTone } from "@/components/ui/icon";
import { pathOf } from "@/lib/navigation";
import {
  loadOverdueTodo,
  loadPendingCashTodo,
  loadPendingSessionTodo,
  loadRequestTodo,
  type Todo,
} from "@/lib/overview/admin-todos";
import { useLoad, type Loaded } from "@/lib/overview/use-load";

interface TodoItem {
  what: string;
  button: string;
  href: string;
  icon: LucideIcon;
  tone: IconTone;
  todo: Loaded<Todo>;
}

/** `waiting`: số dòng còn việc; null khi chưa biết đủ. */
export function useAdminTodos(): { items: TodoItem[]; waiting: number | null } {
  const items: TodoItem[] = [
    {
      what: "yêu cầu chờ xử lý",
      button: "Mở",
      href: pathOf("admin", "requests"),
      icon: Inbox,
      tone: "blue",
      todo: useLoad(loadRequestTodo),
    },
    {
      what: "buổi học chờ duyệt",
      button: "Duyệt",
      href: pathOf("admin", "schedule"),
      icon: CalendarDays,
      tone: "violet",
      todo: useLoad(loadPendingSessionTodo),
    },
    {
      what: "giao dịch tiền mặt chờ xác nhận",
      button: "Xác nhận",
      href: `${pathOf("admin", "payments")}?tab=cash`,
      icon: Banknote,
      tone: "green",
      todo: useLoad(loadPendingCashTodo),
    },
    {
      what: "khoản thu quá hạn",
      button: "Xem",
      href: pathOf("admin", "payments"),
      icon: Wallet,
      tone: "red",
      todo: useLoad(loadOverdueTodo),
    },
  ];
  const isKnown = items.every(({ todo }) => todo.data);
  return { items, waiting: isKnown ? items.filter(({ todo }) => todo.data!.count > 0).length : null };
}

export function TodosCard({ items }: { items: TodoItem[] }) {
  const failed = items.filter(({ todo }) => todo.failed);
  const isLoading = items.some(({ todo }) => !todo.data && !todo.failed);
  const waiting = items.filter(({ todo }) => (todo.data?.count ?? 0) > 0);

  return (
    <OverviewCard title="Việc cần làm">
      {failed.length > 0 && (
        <LoadFailed onRetry={() => failed.forEach(({ todo }) => todo.retry())}>
          Chưa tải được số {failed.map(({ what }) => what).join(", ")}.
        </LoadFailed>
      )}
      {waiting.length > 0 && (
        <ul>
          {waiting.map(({ what, button, href, icon, tone, todo }, index) => {
            const title = `${todo.data!.count} ${what}`;
            return (
              <OverviewRow
                key={what}
                lead={<IconTile icon={icon} tone={tone} />}
                title={title}
                detail={todo.data!.detail}
              >
                <ActionLink label={button} target={title} href={href} main={index === 0} />
              </OverviewRow>
            );
          })}
        </ul>
      )}
      {isLoading ? (
        <OverviewLoading>Đang tải...</OverviewLoading>
      ) : (
        waiting.length === 0 &&
        failed.length === 0 && <OverviewNote>Không có việc nào đang chờ.</OverviewNote>
      )}
    </OverviewCard>
  );
}
