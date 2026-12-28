import { StyleSheet, Text, View } from "react-native";
import { router } from "expo-router";
import { IconTile, type DuoName } from "@/components/ui/icons";
import { fetchCounts } from "@/lib/approvals/requests";
import { loadOverdueFees, loadPendingCash, loadPendingSessions, requestTodo, type Todo } from "@/lib/home/admin";
import { openSchedule } from "@/lib/home/open-schedule";
import { useLoad } from "@/lib/home/use-load";
import { useOnReturn } from "@/lib/home/use-now";
import { useRequestsStore } from "@/lib/stores";
import { colors, type Tone } from "@/lib/theme/colors";
import { Failed, HomeCard, HomeRow, RowButton } from "./HomeCard";

interface TodoLine {
  what: string;
  button: string;
  icon: DuoName;
  tone: Tone;
  open: () => void;
  todo: Pick<ReturnType<typeof useLoad<Todo>>, "data" | "failed" | "reload">;
}

/** Things waiting for an admin. `waiting`: how many kinds, null while any of them is not known. */
export function useAdminTodos(now: Date) {
  // The "Yêu cầu" screen changes these numbers in the store while it works
  const counts = useRequestsStore((s) => s.counts);
  const asked = useLoad("requests", async () => {
    const fresh = await fetchCounts();
    useRequestsStore.setState({ counts: fresh });
    return fresh;
  });
  const sessions = useLoad("sessions", loadPendingSessions);
  const cash = useLoad("cash", loadPendingCash);
  const overdue = useLoad("overdue", loadOverdueFees);
  const payments = () => router.push("/(tabs)/admin/payments");

  const lines: TodoLine[] = [
    {
      what: "yêu cầu chờ xử lý",
      button: "Mở",
      icon: "file-tray-full",
      tone: "brand",
      open: () => router.push("/(tabs)/admin/requests"),
      todo: { data: counts && requestTodo(counts), failed: asked.failed, reload: asked.reload },
    },
    { what: "buổi học chờ duyệt", button: "Xem lịch", icon: "calendar", tone: "violet", open: () => openSchedule(now), todo: sessions },
    { what: "khoản tiền mặt chờ xác nhận", button: "Xem", icon: "cash", tone: "green", open: payments, todo: cash },
    { what: "khoản thu quá hạn", button: "Xem", icon: "wallet", tone: "red", open: payments, todo: overdue },
  ];
  const reload = () => Promise.all([asked, sessions, cash, overdue].map((t) => t.reload()));
  // Back from the screen where they are handled
  useOnReturn(() => void reload());

  const known = lines.every(({ todo }) => todo.data);
  const open = lines.filter(({ todo }) => todo.data?.count);
  return { lines, open, waiting: known ? open.length : null, requests: counts?.total ?? 0, reload };
}

export function AdminTodos({ lines, open }: Pick<ReturnType<typeof useAdminTodos>, "lines" | "open">) {
  const failed = lines.filter(({ todo }) => !todo.data && todo.failed);
  const loading = lines.some(({ todo }) => !todo.data && !todo.failed);
  return (
    <HomeCard title="Việc cần làm" loading={loading} empty={!open.length && !failed.length && "Không có việc nào đang chờ."}>
      {failed.length > 0 && (
        <View>
          <Failed onRetry={() => failed.forEach(({ todo }) => void todo.reload())} />
          <Text style={styles.failed}>Chưa biết số {failed.map(({ what }) => what).join(", ")}.</Text>
        </View>
      )}
      {open.map(({ what, button, icon, tone, open: press, todo }, i) => (
        <HomeRow
          key={what}
          lead={<IconTile name={icon} tone={tone} />}
          title={`${todo.data?.count} ${what}`}
          detail={todo.data?.detail}
          end={<RowButton text={button} label={`${button}: ${todo.data?.count} ${what}`} main={i === 0} onPress={press} />}
          onPress={press}
        />
      ))}
    </HomeCard>
  );
}

const styles = StyleSheet.create({
  failed: { fontSize: 13, lineHeight: 18, color: colors.muted },
});
