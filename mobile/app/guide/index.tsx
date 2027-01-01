import { useState } from "react";
import { ScrollView, StyleSheet, Text, View } from "react-native";
import { ScreenHeader } from "@/components/assignments/ui";
import { CallCenter } from "@/components/guide/CallCenter";
import { GuideRow } from "@/components/guide/GuideRow";
import SearchBar from "@/components/SearchBar";
import { DuoIcon } from "@/components/ui/icons";
import { searchGuides, topicsOf } from "@/lib/guide";
import { useAuthStore } from "@/lib/stores/auth-store";
import { colors } from "@/lib/theme/colors";

/** "Hướng dẫn sử dụng": the guides of the signed-in role, kept in the app so they open without network. */
export default function GuideListScreen() {
  const role = useAuthStore((s) => s.user?.role);
  const [query, setQuery] = useState("");
  const topics = topicsOf(role);
  const searching = !!query.trim();
  const found = searchGuides(topics, query);

  return (
    <View style={styles.screen}>
      <ScreenHeader title="Hướng dẫn sử dụng" />
      <ScrollView keyboardShouldPersistTaps="handled" keyboardDismissMode="on-drag" contentContainerStyle={styles.content}>
        <View style={styles.search}>
          <SearchBar value={query} onChange={setQuery} placeholder="Bạn muốn làm gì?" />
        </View>
        {searching ? (
          <View accessibilityLiveRegion="polite">
            {found.length ? (
              <View style={styles.card}>
                {found.map((g, i) => (
                  <GuideRow key={g.id} guide={g} first={!i} />
                ))}
              </View>
            ) : (
              <View style={styles.none}>
                <Text style={styles.noneTitle}>Không có hướng dẫn nào khớp</Text>
                <Text style={styles.noneText}>Thử từ ngắn hơn, ví dụ: học phí, mật khẩu.</Text>
              </View>
            )}
          </View>
        ) : (
          topics.map((topic) => (
            <View key={topic.title} style={styles.topic}>
              <View style={styles.head}>
                <DuoIcon name={topic.icon} size={20} color={colors.brandDark} />
                <Text style={styles.headText} accessibilityRole="header">
                  {topic.title}
                </Text>
              </View>
              <View style={styles.card}>
                {topic.guides.map((g, i) => (
                  <GuideRow key={g.id} guide={g} first={!i} />
                ))}
              </View>
            </View>
          ))
        )}
        <CallCenter />
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.page },
  content: { paddingHorizontal: 16, paddingBottom: 40, gap: 20 },
  // The search box brings its own side margins
  search: { marginHorizontal: -16, marginBottom: -12 },
  topic: { gap: 10 },
  head: { flexDirection: "row", alignItems: "center", gap: 8, paddingHorizontal: 4 },
  headText: { flex: 1, fontSize: 17, lineHeight: 24, fontWeight: "800", color: colors.ink },
  card: { backgroundColor: colors.white, borderRadius: 20, paddingHorizontal: 16, paddingVertical: 4 },
  none: { alignItems: "center", gap: 6, paddingVertical: 32, paddingHorizontal: 16 },
  noneTitle: { fontSize: 17, fontWeight: "700", color: colors.ink, textAlign: "center" },
  noneText: { fontSize: 15, lineHeight: 22, color: colors.muted, textAlign: "center" },
});
