import { ScrollView, StyleSheet, Text, View } from "react-native";
import { router, useLocalSearchParams, type Href } from "expo-router";
import { Ionicons } from "@expo/vector-icons";
import { MessageState, ScreenHeader } from "@/components/assignments/ui";
import { Button } from "@/components/ui";
import { guideOf, parts } from "@/lib/guide";
import { useAuthStore } from "@/lib/stores/auth-store";
import { colors } from "@/lib/theme/colors";

/** A line with the names of the buttons in bold. */
const Line = ({ text }: { text: string }) => (
  <Text style={styles.text}>
    {parts(text).map((p, i) => (
      <Text key={i} style={p.strong && styles.strong}>
        {p.text}
      </Text>
    ))}
  </Text>
);

/** One guide: when, the steps, what to mind, and the button to the screen itself. */
export default function GuideScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const role = useAuthStore((s) => s.user?.role);
  const guide = guideOf(role, id);

  if (!guide) {
    return (
      <View style={styles.screen}>
        <ScreenHeader title="Hướng dẫn sử dụng" />
        <MessageState
          icon="help-circle-outline"
          title="Không có bài hướng dẫn này"
          actionLabel="Xem các bài khác"
          onAction={() => router.replace("/guide")}
        />
      </View>
    );
  }

  const { title, where, when, steps, notes, open, web } = guide;
  return (
    <View style={styles.screen}>
      <ScreenHeader title="Hướng dẫn sử dụng" />
      <ScrollView contentContainerStyle={styles.content}>
        <Text style={styles.title} accessibilityRole="header">
          {title}
        </Text>
        <View style={styles.card}>
          <Text style={styles.label}>Khi nào dùng</Text>
          <Text style={styles.text}>{when}</Text>
          {where && (
            <>
              <Text style={[styles.label, styles.next]}>Ở đâu</Text>
              <Text style={styles.text}>{where}</Text>
            </>
          )}
        </View>

        {web && (
          <View style={[styles.note, styles.web]}>
            <Ionicons name="desktop-outline" size={22} color={colors.brandDark} />
            <View style={styles.words}>
              <Text style={styles.noteTitle}>Việc này làm trên web</Text>
              <Line text={`Mở trang web của trung tâm bằng máy tính hoặc trình duyệt điện thoại, đăng nhập cùng tài khoản, rồi vào mục **${web}**.`} />
            </View>
          </View>
        )}

        <View style={styles.card}>
          <Text style={styles.label} accessibilityRole="header">
            Các bước
          </Text>
          {steps.map((step, i) => (
            <View key={step} style={styles.step}>
              <View style={styles.badge}>
                <Text style={styles.number} maxFontSizeMultiplier={1.4}>
                  {i + 1}
                </Text>
              </View>
              <View style={styles.words}>
                <Line text={step} />
              </View>
            </View>
          ))}
        </View>

        {!!notes?.length && (
          <View style={[styles.note, styles.mind]}>
            <Ionicons name="bulb-outline" size={22} color={colors.amber} />
            <View style={styles.words}>
              <Text style={styles.noteTitle}>Lưu ý</Text>
              {notes.map((note) => (
                <Line key={note} text={note} />
              ))}
            </View>
          </View>
        )}

        {open && <Button title={open.label} onPress={() => router.push(open.to as Href)} fullWidth />}
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.page },
  content: { padding: 16, paddingBottom: 40, gap: 14 },
  title: { fontSize: 22, lineHeight: 30, fontWeight: "800", color: colors.ink, paddingHorizontal: 4 },
  card: { backgroundColor: colors.white, borderRadius: 20, padding: 16 },
  label: { fontSize: 13, lineHeight: 18, fontWeight: "700", color: colors.muted },
  next: { marginTop: 12 },
  text: { fontSize: 16, lineHeight: 24, color: colors.ink },
  strong: { fontWeight: "700" },
  step: { flexDirection: "row", gap: 12, marginTop: 12 },
  badge: {
    minWidth: 28,
    minHeight: 28,
    borderRadius: 14,
    alignItems: "center",
    justifyContent: "center",
    alignSelf: "flex-start",
    backgroundColor: colors.brandSoft,
  },
  number: { fontSize: 14, fontWeight: "800", color: colors.brandDark },
  words: { flex: 1, gap: 6 },
  note: { flexDirection: "row", gap: 12, borderRadius: 20, padding: 16 },
  web: { backgroundColor: colors.brandSoft },
  mind: { backgroundColor: colors.amberSoft },
  noteTitle: { fontSize: 16, lineHeight: 22, fontWeight: "700", color: colors.ink },
});
