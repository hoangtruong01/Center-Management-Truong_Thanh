import { useState, type ReactNode } from "react";
import { RefreshControl, ScrollView, StyleSheet, View } from "react-native";
import { colors } from "@/lib/theme/colors";
import { HomeHeader, OVERLAP } from "./HomeHeader";

interface HomePageProps {
  greeting: string;
  /** The "Hôm nay" card, over the lower edge of the blue. */
  strip: ReactNode;
  onRefresh: () => Promise<unknown>;
  children: ReactNode;
}

/** Home screen of every role: blue top, today, then the cards. */
export function HomePage({ greeting, strip, onRefresh, children }: HomePageProps) {
  const [refreshing, setRefreshing] = useState(false);
  const refresh = async () => {
    setRefreshing(true);
    try {
      await onRefresh();
    } finally {
      setRefreshing(false);
    }
  };
  return (
    <ScrollView
      style={styles.page}
      contentContainerStyle={styles.content}
      showsVerticalScrollIndicator={false}
      refreshControl={<RefreshControl refreshing={refreshing} onRefresh={refresh} tintColor={colors.white} />}
    >
      <HomeHeader greeting={greeting} />
      <View style={styles.body}>
        {strip}
        {children}
      </View>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  page: { flex: 1, backgroundColor: colors.page },
  content: { paddingBottom: 32 },
  body: { paddingHorizontal: 16, marginTop: -OVERLAP, gap: 16 },
});
