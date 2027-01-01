import { useRef, useState } from "react";
import { Alert, StyleSheet, Text, View } from "react-native";
import { HomeCard, HomeRow, RowButton } from "@/components/home/HomeCard";
import { useLoad } from "@/lib/home/use-load";
import { vnClock } from "@/lib/home/vn-clock";
import { formatDateVN, toDate } from "@/lib/format/date";
import { fetchHistory } from "@/lib/learning/api";
import { changeLearning, changeProblem, reasonText } from "@/lib/learning/change";
import { learningLine, learningNow, learningStatusOf, type LearningFields } from "@/lib/learning/status";
import type { LearningEvent } from "@/lib/learning/types";
import { localDateKey } from "@/lib/schedule/cancelled-slots";
import { colors } from "@/lib/theme/colors";

const STATUS_EVENT = { active: "Học lại", paused: "Bảo lưu", left: "Nghỉ học", graduated: "Hoàn thành" };

const titleOf = (e: LearningEvent) =>
  e.type === "joined" ? `Vào lớp ${e.className ?? ""}` : e.type === "left_class" ? `Rời lớp ${e.className ?? ""}` : STATUS_EVENT[learningStatusOf(e.status)];

const detailOf = (e: LearningEvent) =>
  [
    formatDateVN(e.at),
    reasonText(e.reason) && `Lý do: ${reasonText(e.reason)}`,
    e.note,
    toDate(e.expectedReturnAt) && `Hẹn quay lại ${formatDateVN(e.expectedReturnAt)}`,
  ]
    .filter(Boolean)
    .join(" · ");

interface Props {
  userId: string;
  name: string;
  now: LearningFields;
  onChange: () => void;
  onBack: (now: LearningFields) => void;
}

/** In the account of a student, for an admin: learning status and what happened so far. Nothing with an older server. */
export function AccountLearning({ userId, name, now: fields, onChange, onBack }: Props) {
  const { data, loading, failed, reload } = useLoad(userId, async () => ({ events: await fetchHistory(userId) }));
  const [saving, setSaving] = useState(false);
  const inFlight = useRef(false);
  const now = learningNow(fields);
  if (data && !data.events) return null;

  const learnAgain = async () => {
    if (inFlight.current) return;
    inFlight.current = true;
    setSaving(true);
    try {
      await changeLearning(userId, { status: "active", effectiveAt: localDateKey(vnClock(new Date())) });
      Alert.alert("Thành công", "Em đã học lại. Hãy thêm em vào lớp mới ở mục Khóa học.");
      onBack({ learningStatus: "active" });
      await reload();
    } catch (error) {
      Alert.alert("Lỗi", changeProblem(error));
    } finally {
      inFlight.current = false;
      setSaving(false);
    }
  };
  const askAgain = () =>
    Alert.alert("Cho học lại", `Chuyển ${name} về Đang học? Em chưa vào lớp nào, trung tâm cần thêm em vào lớp sau.`, [
      { text: "Huỷ", style: "cancel" },
      { text: "Cho học lại", onPress: learnAgain },
    ]);

  return (
    <View style={styles.box}>
      <HomeCard title="Trạng thái học" loading={loading && !data} rows={1} failed={failed && !data} onRetry={reload}>
        <HomeRow
          title={learningLine(now)}
          end={
            now.status === "active" ? (
              <RowButton text="Đổi trạng thái" label={`Đổi trạng thái học của ${name}`} main={false} onPress={onChange} />
            ) : (
              <RowButton text={saving ? "Đang lưu" : "Cho học lại"} label={`Cho ${name} học lại`} onPress={askAgain} />
            )
          }
        />
      </HomeCard>
      {!!data?.events?.length && (
        <HomeCard title="Quá trình học">
          {data.events.map((e, i) => (
            <View key={`${e.at}-${i}`} style={styles.event}>
              <View style={styles.dot} />
              <View style={styles.words}>
                <Text style={styles.title}>{titleOf(e)}</Text>
                <Text style={styles.detail}>{detailOf(e)}</Text>
              </View>
            </View>
          ))}
        </HomeCard>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  box: { gap: 16, marginTop: 16, marginBottom: 20 },
  event: { flexDirection: "row", gap: 12 },
  dot: { width: 10, height: 10, borderRadius: 5, marginTop: 6, backgroundColor: colors.brand },
  words: { flex: 1, gap: 2 },
  title: { fontSize: 15, lineHeight: 21, fontWeight: "700", color: colors.ink },
  detail: { fontSize: 13, lineHeight: 18, color: colors.muted },
});
