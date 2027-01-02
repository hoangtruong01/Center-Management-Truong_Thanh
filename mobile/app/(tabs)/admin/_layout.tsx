import { Redirect, Stack } from "expo-router";
import { TouchableOpacity } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { useAuthStore } from "@/lib/stores";
import { goBack } from "@/lib/navigation/go-back";
import { colors } from "@/lib/theme/colors";

export default function AdminLayout() {
  const role = useAuthStore((s) => s.user?.role);

  // Admin screens are only for admins, even if reached by a deep link or a
  // stale navigation state after switching accounts.
  if (role && role !== "admin") {
    return <Redirect href="/(tabs)" />;
  }

  const BackButton = () => (
    <TouchableOpacity
      onPress={() => goBack("/(tabs)/admin")}
      style={{ marginLeft: 8, padding: 8 }}
      accessibilityRole="button"
      accessibilityLabel="Quay lại"
    >
      <Ionicons name="arrow-back" size={24} color={colors.white} />
    </TouchableOpacity>
  );

  return (
    <Stack
      screenOptions={{
        headerShown: true,
        headerStyle: {
          backgroundColor: colors.brand,
        },
        headerShadowVisible: false,
        headerTintColor: colors.white,
        headerTitleStyle: {
          fontWeight: "600",
        },
        headerBackTitle: "Quay lại",
      }}
    >
      <Stack.Screen
        name="index"
        options={{
          headerShown: false,
          title: "Tổng quan quản trị",
        }}
      />
      <Stack.Screen
        name="accounts"
        options={{
          headerShown: true,
          title: "Quản lý tài khoản",
          headerLeft: () => <BackButton />,
        }}
      />
      <Stack.Screen
        name="requests"
        options={{
          headerShown: true,
          title: "Yêu cầu cần xử lý",
          headerLeft: () => <BackButton />,
        }}
      />
      <Stack.Screen
        name="branches"
        options={{
          headerShown: true,
          title: "Quản lý cơ sở",
          headerLeft: () => <BackButton />,
        }}
      />
      <Stack.Screen
        name="incidents"
        options={{
          headerShown: true,
          title: "Quản lý sự cố",
          headerLeft: () => <BackButton />,
        }}
      />
      <Stack.Screen
        name="payments"
        options={{
          headerShown: true,
          title: "Quản lý thanh toán",
          headerLeft: () => <BackButton />,
        }}
      />
      <Stack.Screen
        name="attendance"
        options={{
          headerShown: true,
          title: "Quản lý điểm danh",
          headerLeft: () => <BackButton />,
        }}
      />
      <Stack.Screen
        name="class-transfer"
        options={{
          headerShown: true,
          title: "Duyệt chuyển lớp",
          headerLeft: () => <BackButton />,
        }}
      />
      <Stack.Screen
        name="finance"
        options={{
          headerShown: true,
          title: "Quản lý tài chính",
          headerLeft: () => <BackButton />,
        }}
      />
      <Stack.Screen
        name="leaderboard"
        options={{
          headerShown: true,
          title: "Bảng xếp hạng",
          headerLeft: () => <BackButton />,
        }}
      />
      <Stack.Screen
        name="evaluations"
        options={{
          headerShown: true,
          title: "Quản lý đánh giá",
          headerLeft: () => <BackButton />,
        }}
      />
      <Stack.Screen
        name="announcements"
        options={{
          headerShown: true,
          title: "Thông báo",
          headerLeft: () => <BackButton />,
        }}
      />
      <Stack.Screen
        name="announcement-form"
        options={{
          headerShown: true,
          title: "Soạn thông báo",
          headerLeft: () => <BackButton />,
        }}
      />
      <Stack.Screen
        name="announcement"
        options={{
          headerShown: true,
          title: "Chi tiết thông báo",
          headerLeft: () => <BackButton />,
        }}
      />
      <Stack.Screen
        name="maintenance"
        options={{
          headerShown: true,
          title: "Bảo trì",
          headerLeft: () => <BackButton />,
        }}
      />
      <Stack.Screen
        name="payroll"
        options={{
          headerShown: true,
          title: "Tính lương",
          headerLeft: () => <BackButton />,
        }}
      />
    </Stack>
  );
}
