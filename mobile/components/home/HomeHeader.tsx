import { Image, StyleSheet, Text, View } from "react-native";
import { router } from "expo-router";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { DuoIcon } from "@/components/ui/icons";
import { PressScale } from "@/components/ui/PressScale";
import { getUserDisplayName, useAuthStore, useNotificationsStore } from "@/lib/stores";
import { givenName } from "@/lib/home/today";
import { colors } from "@/lib/theme/colors";

/** How far the first card goes up over the blue. */
export const OVERLAP = 56;

const initials = (name: string) => {
  const words = name.trim().split(/\s+/);
  return (words.length > 1 ? words[words.length - 2][0] : "") + (givenName(name)[0] ?? "");
};

/** Top of the home screen: who is signed in, unread news, one line about today. */
export function HomeHeader({ greeting }: { greeting: string }) {
  const { top } = useSafeAreaInsets();
  const user = useAuthStore((s) => s.user);
  const unread = useNotificationsStore((s) => s.unreadCount);
  const name = getUserDisplayName(user);
  return (
    <View style={[styles.header, { paddingTop: top + 14 }]}>
      <View style={styles.above} />
      <View style={styles.shapes} aria-hidden>
        <View style={styles.ring} />
        <View style={styles.disc} />
      </View>
      <View style={styles.top}>
        <PressScale
          style={styles.avatar}
          onPress={() => router.push("/(tabs)/profile")}
          accessibilityLabel={`${name}, mở tài khoản`}
        >
          {user?.avatarUrl ? (
            <Image source={{ uri: user.avatarUrl }} style={styles.photo} />
          ) : (
            <Text style={styles.initials} allowFontScaling={false}>
              {initials(name).toUpperCase()}
            </Text>
          )}
        </PressScale>
        <Text style={styles.name} numberOfLines={1}>
          {name}
        </Text>
        <PressScale
          style={styles.bell}
          onPress={() => router.push("/(tabs)/notifications")}
          accessibilityLabel={unread ? `Thông báo, ${unread} tin chưa đọc` : "Thông báo"}
        >
          <DuoIcon name="notifications" color={colors.white} size={22} />
          {unread > 0 && <View style={styles.dot} />}
        </PressScale>
      </View>
      <Text style={styles.greeting} numberOfLines={2} accessibilityRole="header">
        {greeting}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  header: {
    backgroundColor: colors.brand,
    paddingHorizontal: 16,
    paddingBottom: OVERLAP + 18,
    borderBottomLeftRadius: 28,
    borderBottomRightRadius: 28,
  },
  /** Same blue when the list is pulled down. */
  above: { position: "absolute", left: 0, right: 0, top: -1000, height: 1001, backgroundColor: colors.brand },
  shapes: { ...StyleSheet.absoluteFillObject, overflow: "hidden", borderRadius: 28 },
  ring: {
    position: "absolute",
    width: 300,
    height: 300,
    borderRadius: 150,
    right: -96,
    top: 64,
    borderWidth: 20,
    borderColor: colors.white,
    opacity: 0.08,
  },
  disc: {
    position: "absolute",
    width: 200,
    height: 200,
    borderRadius: 100,
    right: -46,
    top: 114,
    backgroundColor: colors.white,
    opacity: 0.08,
  },
  top: { flexDirection: "row", alignItems: "center", gap: 10 },
  avatar: {
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: colors.white,
    alignItems: "center",
    justifyContent: "center",
    overflow: "hidden",
  },
  photo: { width: 44, height: 44 },
  initials: { fontSize: 15, fontWeight: "800", color: colors.brandDark },
  name: { flex: 1, fontSize: 15, fontWeight: "700", color: colors.white },
  bell: {
    width: 44,
    height: 44,
    borderRadius: 14,
    backgroundColor: colors.brandDark,
    alignItems: "center",
    justifyContent: "center",
  },
  dot: {
    position: "absolute",
    top: 9,
    right: 9,
    width: 11,
    height: 11,
    borderRadius: 6,
    borderWidth: 2,
    borderColor: colors.brandDark,
    backgroundColor: colors.red,
  },
  greeting: { marginTop: 14, fontSize: 22, lineHeight: 28, fontWeight: "800", color: colors.white },
});
