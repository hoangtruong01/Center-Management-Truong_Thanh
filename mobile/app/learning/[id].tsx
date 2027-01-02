import { useState } from "react";
import { ActivityIndicator, RefreshControl, ScrollView, StyleSheet, Text, View } from "react-native";
import { useLocalSearchParams } from "expo-router";
import { Ionicons } from "@expo/vector-icons";
import { MessageState, ScreenHeader } from "@/components/assignments/ui";
import { Chip, HomeCard, HomeRow } from "@/components/home/HomeCard";
import { Figures } from "@/components/home/Kept";
import { SubjectTile } from "@/components/ui/icons";
import { formatDateVN } from "@/lib/format/date";
import { averageText, scoreText } from "@/lib/grades/summary";
import { gradeTone } from "@/lib/home/cards";
import { useLoad } from "@/lib/home/use-load";
import { fetchPastClass } from "@/lib/learning/api";
import { periodText } from "@/lib/learning/status";
import { useAuthStore } from "@/lib/stores/auth-store";
import { colors } from "@/lib/theme/colors";

/** A class the student has left: attendance and grades up to that day, to look back at only. */
export default function PastClassScreen() {
  const { id, student } = useLocalSearchParams<{ id: string; student?: string }>();
  const user = useAuthStore((s) => s.user);
  const studentId = student || (user?.role === "student" ? user._id : undefined);
  const { data, failed, loading, reload } = useLoad(studentId && id && `${studentId}|${id}`, () =>
    fetchPastClass(studentId as string, id),
  );
  const [refreshing, setRefreshing] = useState(false);
  const refresh = async () => {
    setRefreshing(true);
    await reload();
    setRefreshing(false);
  };

  if (!data) {
    return (
      <View style={styles.screen}>
        <ScreenHeader title="Lớp đã học" />
        {loading ? (
          <ActivityIndicator size="large" color={colors.brand} style={styles.wait} />
        ) : failed ? (
          <MessageState icon="cloud-offline-outline" title="Chưa tải được lớp này" text="Kiểm tra mạng rồi thử lại." actionLabel="Thử lại" onAction={reload} />
        ) : (
          <MessageState icon="school-outline" title="Không tìm thấy lớp này" />
        )}
      </View>
    );
  }

  const { attendance, averageGrade, grades } = data;
  return (
    <View style={styles.screen}>
      <ScreenHeader title="Lớp đã học" />
      <ScrollView contentContainerStyle={styles.content} refreshControl={<RefreshControl refreshing={refreshing} onRefresh={refresh} />}>
        <HomeCard title={data.className}>
          <HomeRow
            lead={<SubjectTile subject={data.subject ?? ""} />}
            title={data.subject || periodText(data)}
            detail={data.subject ? periodText(data) : undefined}
          />
        </HomeCard>
        <View style={styles.note}>
          <Ionicons name="time-outline" size={20} color={colors.brandDark} />
          <Text style={styles.noteText}>Chỉ xem lại đến ngày rời lớp.</Text>
        </View>
        <HomeCard title="Kết quả">
          <Figures
            items={[
              { value: attendance?.total ? `${attendance.present}/${attendance.total}` : "—", label: "Buổi có mặt" },
              { value: typeof averageGrade === "number" ? averageText(averageGrade) : "—", label: "Điểm trung bình" },
            ]}
          />
        </HomeCard>
        <HomeCard title="Điểm" empty={!grades?.length && "Lớp này không có điểm nào."}>
          {grades?.map((g, i) => (
            <HomeRow key={`${g.date}-${i}`} title={g.title || "Bài kiểm tra"} detail={formatDateVN(g.date)} end={<Chip text={scoreText(g)} tone={gradeTone(g)} />} />
          ))}
        </HomeCard>
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.page },
  content: { padding: 16, paddingBottom: 32, gap: 16 },
  wait: { marginTop: 48 },
  note: { flexDirection: "row", alignItems: "center", gap: 10, borderRadius: 14, padding: 12, backgroundColor: colors.brandSoft },
  noteText: { flex: 1, fontSize: 14, lineHeight: 20, color: colors.ink },
});
