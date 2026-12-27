import { Redirect, Tabs } from "expo-router";
import { Ionicons } from "@expo/vector-icons";
import {
  useAuthStore,
  useNotificationsStore,
  usePaymentRequestsStore,
} from "@/lib/stores";
import { useUiStore } from "@/lib/stores/ui-store";
import { goBack } from "@/lib/navigation/go-back";
import { useAttendanceSync } from "@/lib/offline/use-attendance-sync";
import { useChildAccess } from "@/lib/children/use-child-access";
import { usePrefetchSchedule } from "@/lib/offline/use-prefetch-schedule";
import { usePendingPaymentsCheck } from "@/lib/payments/use-pending-payments-check";
import { useNotificationsRealtime } from "@/lib/notifications/use-notifications-realtime";
import { usePushSetup } from "@/lib/push/use-push";
import { DuoIcon, type DuoName } from "@/components/ui/icons";
import { TabPill } from "@/components/navigation/TabPill";
import { colors } from "@/lib/theme/colors";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import {
  View,
  TouchableOpacity,
  Appearance,
  Text,
  StyleSheet,
} from "react-native";
import { ActivityIndicator } from "react-native";

const TAB_HEIGHT = 52;
const TAB_GAP = 6;

/** Icon of a tab, with a number on it when something is waiting. */
const tab = (icon: DuoName, waiting = 0) => ({
  tabBarIcon: ({ color }: { color: string }) => (
    <View>
      <DuoIcon name={icon} size={24} color={color} />
      {waiting > 0 && (
        <View style={tabBadgeStyles.badge}>
          <Text style={tabBadgeStyles.badgeText}>{waiting > 9 ? "9+" : waiting}</Text>
        </View>
      )}
    </View>
  ),
  // Gives the label the 5 points of padding the library keeps on each side.
  // Not in screenOptions: a screen with `href` loses what is written there.
  tabBarItemStyle: { marginHorizontal: -5 },
});

export default function TabsLayout() {
  const insets = useSafeAreaInsets();
  const { isAuthenticated, user, isLoading, mustChangePassword } =
    useAuthStore();
  const { theme } = useUiStore();
  const { unreadCount } = useNotificationsStore();
  const { myRequests, childrenRequests } = usePaymentRequestsStore();
  // Resend attendance that was saved on the phone while offline
  useAttendanceSync();
  // Keep a copy of the coming weeks for reading without network
  usePrefetchSchedule();
  useChildAccess();
  // Confirm PayOS payments left open (app killed while in the banking app…)
  usePendingPaymentsCheck();
  // Live notifications ("notification:new" on the shared socket)
  useNotificationsRealtime();
  // Push: register this phone after login, open the right screen on tap
  usePushSetup();

  // Wait for the stored session before deciding (avoids a flash to login on cold start)
  if (isLoading && !isAuthenticated) {
    return (
      <View style={{ flex: 1, justifyContent: "center", alignItems: "center" }}>
        <ActivityIndicator size="large" color="#3B82F6" />
      </View>
    );
  }

  if (!isAuthenticated) {
    return <Redirect href="/(auth)/login" />;
  }

  // Default password: the server refuses everything until it is changed.
  if (mustChangePassword) {
    return <Redirect href="/change-password" />;
  }

  if (isLoading || !user) {
    return (
      <View style={{ flex: 1, justifyContent: "center", alignItems: "center" }}>
        <ActivityIndicator size="large" color="#3B82F6" />
      </View>
    );
  }

  const role = user?.role;
  const colorScheme = theme === "system" ? Appearance.getColorScheme() : theme;
  const isDark = colorScheme === "dark";

  // Calculate pending payments for badge
  const pendingPayments =
    role === "student"
      ? myRequests.filter(
          (r) => r.status === "pending" || r.status === "overdue",
        ).length
      : role === "parent"
        ? childrenRequests
            .flatMap((c) => c.requests)
            .filter((r) => r.status === "pending" || r.status === "overdue")
            .length
        : 0;

  // Get role-based header color
  const getHeaderColor = () => {
    switch (role) {
      case "student":
        return "#3B82F6";
      case "teacher":
        return "#10B981";
      case "parent":
        return "#F59E0B";
      case "admin":
        return "#8B5CF6";
      default:
        return "#3B82F6";
    }
  };

  // Check if tab should be visible based on role
  const shouldShowPayments = role === "parent"; // Hidden for student
  const shouldShowChat =
    role === "teacher" || role === "student" || role === "parent";
  const shouldShowSchedule =
    role === "student" ||
    role === "teacher" ||
    role === "parent" ||
    role === "admin";
  const shouldShowClasses =
    role === "student" ||
    role === "teacher" ||
    role === "parent" ||
    role === "admin";
  const shouldShowAdmin = role === "admin";

  // Tabs on the bar, in the order of the screens below
  const visibleTabs = [
    !shouldShowAdmin && "index",
    shouldShowAdmin && "admin",
    shouldShowSchedule && "schedule",
    shouldShowPayments && "payments",
    shouldShowChat && "incidents",
    "notifications",
    "profile",
  ].filter(Boolean);

  // Back button component for admin accessing schedule/classes
  const BackButton = () => (
    <TouchableOpacity
      onPress={() => goBack("/(tabs)/admin")}
      style={{ marginLeft: 8, padding: 8 }}
      accessibilityRole="button"
      accessibilityLabel="Quay lại"
    >
      <Ionicons name="arrow-back" size={24} color="#FFFFFF" />
    </TouchableOpacity>
  );

  // Back button for teacher/student/parent (Home when there is no history)
  const HomeBackButton = () => (
    <TouchableOpacity
      onPress={() => goBack()}
      style={{ marginLeft: 8, padding: 8 }}
      accessibilityRole="button"
      accessibilityLabel="Quay lại"
    >
      <Ionicons name="arrow-back" size={24} color="#FFFFFF" />
    </TouchableOpacity>
  );

  return (
    <Tabs
      // Back returns to the tab the user came from, not always to Home
      backBehavior="history"
      screenOptions={({ route }) => ({
        tabBarActiveTintColor: isDark ? "#A9CBFF" : colors.brandDark,
        tabBarInactiveTintColor: isDark ? "#9CA3AF" : colors.muted,
        tabBarBackground: () => (
          <TabPill
            index={visibleTabs.indexOf(route.name)}
            count={visibleTabs.length}
            color={isDark ? "#1B3A6B" : colors.brandSoft}
            top={TAB_GAP}
            height={TAB_HEIGHT}
          />
        ),
        tabBarStyle: {
          backgroundColor: isDark ? "#111827" : "#FFFFFF",
          borderTopWidth: 0,
          // Above the phone's own navigation bar
          paddingBottom: Math.max(insets.bottom, TAB_GAP),
          paddingTop: TAB_GAP,
          height: TAB_HEIGHT + TAB_GAP + Math.max(insets.bottom, TAB_GAP),
          shadowColor: "#000",
          shadowOffset: { width: 0, height: -4 },
          shadowOpacity: 0.08,
          shadowRadius: 12,
          elevation: 12,
        },
        // Six tabs on a 360 wide phone leave 60 each: 12 is the largest size
        // that fits, so the labels do not grow with the phone's text size.
        tabBarAllowFontScaling: false,
        tabBarLabelStyle: {
          fontSize: 12,
          fontWeight: "600",
          letterSpacing: -0.2,
        },
        headerStyle: {
          backgroundColor: getHeaderColor(),
          elevation: 0,
          shadowOpacity: 0,
        },
        headerTintColor: "#FFFFFF",
        headerTitleStyle: {
          fontWeight: "700",
          fontSize: 18,
        },
        headerTitleAlign: "center",
      })}
    >
      {/* Home - visible for all except admin */}
      <Tabs.Screen
        name="index"
        options={{
          title: "Trang chủ",
          headerTitle: "Giáo dục Trường Thành",
          href: shouldShowAdmin ? null : "/(tabs)",
          ...tab("home"),
        }}
      />

      {/* Admin Dashboard - visible for admin only, placed before schedule for admin tab order */}
      <Tabs.Screen
        name="admin"
        options={{
          title: "Quản lý",
          headerShown: false,
          href: shouldShowAdmin ? "/(tabs)/admin" : null,
          ...tab("shield-checkmark"),
        }}
      />

      {/* Schedule - visible for student, teacher, parent, admin */}
      <Tabs.Screen
        name="schedule"
        options={{
          title: role === "teacher" ? "Lịch dạy" : "Lịch học",
          headerTitle: role === "teacher" ? "Lịch dạy" : "Lịch học",
          href: shouldShowSchedule ? "/(tabs)/schedule" : null,
          headerLeft:
            role === "admin" ? () => <BackButton /> : () => <HomeBackButton />,
          ...tab("calendar"),
        }}
      />

      {/* Classes - visible for student, teacher, parent, admin */}
      <Tabs.Screen
        name="classes"
        options={{
          title: "Lớp học",
          headerTitle: "Lớp học",
          href: null, // Hidden from tab bar as requested
          headerLeft:
            role === "admin" ? () => <BackButton /> : () => <HomeBackButton />,
          ...tab("school"),
        }}
      />

      {/* Materials - hidden from tab bar, accessible via quick access */}
      <Tabs.Screen
        name="materials"
        options={{
          title: "Tài liệu",
          headerTitle: "Tài liệu học tập",
          href: null,
          headerLeft: () => <HomeBackButton />,
          ...tab("document-text"),
        }}
      />

      {/* Evaluations - hidden from tab bar, accessible via quick action */}
      <Tabs.Screen
        name="evaluations"
        options={{
          title: "Đánh giá",
          headerTitle: role === "teacher" ? "Đánh giá của tôi" : "Đánh giá GV",
          href: null,
          headerLeft: () => <HomeBackButton />,
          ...tab("star"),
        }}
      />

      {/* Payments - visible for parent only (removed for student) */}
      <Tabs.Screen
        name="payments"
        options={{
          title: "Học phí",
          headerTitle: "Thanh toán",
          href: shouldShowPayments ? "/(tabs)/payments" : null,
          headerLeft: () => <HomeBackButton />,
          ...tab("wallet", pendingPayments),
        }}
      />

      {/* Chat - visible for teacher, student, parent */}
      <Tabs.Screen
        name="incidents"
        options={{
          title: "Chat",
          headerTitle: "Tin nhắn",
          href: shouldShowChat ? "/(tabs)/incidents" : null,
          headerLeft: () => <HomeBackButton />,
          ...tab("chatbubbles"),
        }}
      />

      {/* Notifications - visible for all */}
      <Tabs.Screen
        name="notifications"
        options={{
          title: "Thông báo",
          headerTitle: "Thông báo",
          ...tab("notifications", unreadCount),
        }}
      />

      {/* Profile - visible for all */}
      <Tabs.Screen
        name="profile"
        options={{
          title: "Tài khoản",
          headerTitle: "Tài khoản",
          ...tab("person"),
        }}
      />
    </Tabs>
  );
}

const tabBadgeStyles = StyleSheet.create({
  badge: {
    position: "absolute",
    top: -6,
    right: -10,
    backgroundColor: "#EF4444",
    borderRadius: 10,
    minWidth: 18,
    height: 18,
    justifyContent: "center",
    alignItems: "center",
    paddingHorizontal: 4,
    borderWidth: 2,
    borderColor: "#FFFFFF",
  },
  badgeText: {
    color: "#FFFFFF",
    fontSize: 10,
    fontWeight: "700",
    textAlign: "center",
  },
});
