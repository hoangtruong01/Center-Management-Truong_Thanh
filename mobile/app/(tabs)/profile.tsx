import { useEffect, useState } from "react";
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  TouchableOpacity,
  Alert,
  Modal,
  TextInput,
  ActivityIndicator,
  Image,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { friendlyError } from "@/lib/errors";
import {
  avatarErrorMessage,
  profileBody,
  profileErrorMessage,
  profileFormError,
  savedPhone,
} from "@/lib/profile/update";
import { LinearGradient } from "expo-linear-gradient";
import { Ionicons } from "@expo/vector-icons";
import { router } from "expo-router";
import { useAuthStore, getUserDisplayName } from "@/lib/stores";
import { useUiStore } from "@/lib/stores/ui-store";
import api from "@/lib/api";
import { saveTokensFromResponse } from "@/lib/auth/session-tokens";
import * as ImagePicker from "expo-image-picker";
import PushSettingsRow from "@/components/push/PushSettingsRow";
import { usePushStore } from "@/lib/push/use-push";
import {
  isRegisteredFor,
  registerPushToken,
  unregisterPushToken,
} from "@/lib/push/push";
import {
  LOGOUT_ALL_BUSY,
  LOGOUT_ALL_CONFIRM_BODY,
  LOGOUT_ALL_CONFIRM_OK,
  LOGOUT_ALL_CONFIRM_TITLE,
  LOGOUT_ALL_ERROR_FALLBACK,
  LOGOUT_ALL_ERROR_TITLE,
  LOGOUT_ALL_LABEL,
  LOGOUT_ALL_SUCCESS_TITLE,
  logoutAllDevices,
  reRegisterPushAfterPasswordChange,
} from "@/lib/auth/logout-all";
import { colors, dark, roleColors, tones } from "@/lib/theme/colors";

const CLOUDINARY_CLOUD_NAME = "dtwbakrv7";
const CLOUDINARY_UPLOAD_PRESET = "sdn_upload";

const uploadToCloudinary = async (uri: string): Promise<string> => {
  const formData = new FormData();
  const filename = uri.split("/").pop() || "avatar.jpg";
  const match = /\.(\w+)$/.exec(filename);
  const type = match ? `image/${match[1]}` : "image/jpeg";
  formData.append("file", { uri, name: filename, type } as any);
  formData.append("upload_preset", CLOUDINARY_UPLOAD_PRESET);
  const response = await fetch(
    `https://api.cloudinary.com/v1_1/${CLOUDINARY_CLOUD_NAME}/image/upload`,
    { method: "POST", body: formData },
  );
  if (!response.ok) throw new Error("Upload failed");
  const data = await response.json();
  return data.secure_url;
};

const getRoleConfig = (role: string) => {
  switch (role) {
    case "student":
      return {
        label: "Học sinh",
        color: roleColors.student,
        icon: "school",
      };
    case "teacher":
      return {
        label: "Giáo viên",
        color: roleColors.teacher,
        icon: "person",
      };
    case "parent":
      return {
        label: "Phụ huynh",
        color: roleColors.parent,
        icon: "people",
      };
    case "admin":
      return {
        label: "Quản trị viên",
        color: roleColors.admin,
        icon: "settings",
      };
    default:
      return { label: role, color: colors.gray, icon: "person" };
  }
};

export default function ProfileScreen() {
  const { user, logout, updateUser } = useAuthStore();
  const pushVisible = usePushStore(
    (s) => s.permission !== "unavailable" && !!user && s.userId === user._id,
  );
  const roleConfig = getRoleConfig(user?.role || "");
  const { theme, setTheme, isDark } = useUiStore();

  const [showProfileModal, setShowProfileModal] = useState(false);
  const [showPasswordModal, setShowPasswordModal] = useState(false);
  const [showThemeModal, setShowThemeModal] = useState(false);
  const [isUpdating, setIsUpdating] = useState(false);
  const [isUploadingAvatar, setIsUploadingAvatar] = useState(false);

  const handlePickAvatar = async () => {
    const permissionResult =
      await ImagePicker.requestMediaLibraryPermissionsAsync();
    if (!permissionResult.granted) {
      Alert.alert(
        "Quyền truy cập",
        "Cần quyền truy cập thư viện ảnh để thay đổi ảnh đại diện",
      );
      return;
    }
    const result = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: ["images"],
      allowsEditing: true,
      aspect: [1, 1],
      quality: 0.8,
    });
    if (result.canceled || !result.assets?.[0]) return;
    setIsUploadingAvatar(true);
    try {
      const imageUri = result.assets[0].uri;
      const avatarUrl = await uploadToCloudinary(imageUri);
      await api.patch("/users/me/profile", { avatarUrl });
      if (updateUser && user) {
        updateUser({ ...user, avatarUrl });
      }
      Alert.alert("Thành công", "Đã cập nhật ảnh đại diện");
    } catch (error: any) {
      Alert.alert("Lỗi", avatarErrorMessage(error));
    } finally {
      setIsUploadingAvatar(false);
    }
  };

  const [profileForm, setProfileForm] = useState({
    fullName: user?.name || "",
    phone: user?.phone || "",
  });

  useEffect(() => {
    if (user) {
      setProfileForm({
        fullName: user.name || "",
        phone: user.phone || "",
      });
    }
  }, [user]);

  const [passwordForm, setPasswordForm] = useState({
    currentPassword: "",
    newPassword: "",
    confirmPassword: "",
  });

  const [selectedTheme, setSelectedTheme] = useState(theme);

  const handleLogout = () => {
    Alert.alert("Đăng xuất", "Bạn có chắc chắn muốn đăng xuất?", [
      { text: "Hủy", style: "cancel" },
      {
        text: "Đăng xuất",
        style: "destructive",
        onPress: async () => {
          await logout();
          router.replace("/(auth)/login");
        },
      },
    ]);
  };

  const handleUpdateProfile = async () => {
    // Same rules as UpdateMyProfileDto, checked before sending
    const formError = profileFormError(profileForm);
    if (formError) {
      Alert.alert("Lỗi", formError);
      return;
    }

    setIsUpdating(true);
    try {
      // phone "" = clear the number on the server
      const body = profileBody(profileForm);
      await api.patch("/users/me/profile", body);

      if (updateUser) {
        updateUser({
          ...user!,
          name: body.name,
          phone: savedPhone(body.phone),
        });
      }

      Alert.alert("Thành công", "Đã cập nhật thông tin cá nhân");
      setShowProfileModal(false);
    } catch (error: any) {
      Alert.alert("Lỗi", profileErrorMessage(error));
    } finally {
      setIsUpdating(false);
    }
  };

  const [isLoggingOutAll, setIsLoggingOutAll] = useState(false);

  const handleLogoutAll = () => {
    if (isLoggingOutAll || !user?._id) return;
    const userId = user._id;
    Alert.alert(LOGOUT_ALL_CONFIRM_TITLE, LOGOUT_ALL_CONFIRM_BODY, [
      { text: "Huỷ", style: "cancel" },
      {
        text: LOGOUT_ALL_CONFIRM_OK,
        style: "destructive",
        onPress: async () => {
          setIsLoggingOutAll(true);
          const result = await logoutAllDevices({
            userId,
            isRegisteredFor,
            unregisterPush: unregisterPushToken,
            registerPush: registerPushToken,
            postLogoutAll: () => api.post("/auth/logout-all"),
            logout: () => logout({ endedOnServer: true }),
          });
          setIsLoggingOutAll(false);
          if (result.ok) {
            router.replace("/(auth)/login");
            Alert.alert(LOGOUT_ALL_SUCCESS_TITLE, result.message);
          } else {
            Alert.alert(
              LOGOUT_ALL_ERROR_TITLE,
              friendlyError(result.error, LOGOUT_ALL_ERROR_FALLBACK),
            );
          }
        },
      },
    ]);
  };

  const handleChangePassword = async () => {
    if (!passwordForm.currentPassword) {
      Alert.alert("Lỗi", "Vui lòng nhập mật khẩu hiện tại");
      return;
    }
    if (!passwordForm.newPassword || passwordForm.newPassword.length < 8) {
      Alert.alert("Lỗi", "Mật khẩu mới phải có ít nhất 8 ký tự");
      return;
    }
    if (passwordForm.newPassword !== passwordForm.confirmPassword) {
      Alert.alert("Lỗi", "Xác nhận mật khẩu không khớp");
      return;
    }

    setIsUpdating(true);
    try {
      const res = await api.post("/auth/change-password", {
        currentPassword: passwordForm.currentPassword,
        newPassword: passwordForm.newPassword,
      });
      // SEC-03 (3.2): đổi mật khẩu thu hồi mọi token cũ, kể cả của máy này.
      // Lưu token mới server trả về để không bị đăng xuất.
      await saveTokensFromResponse(res.data, useAuthStore.getState().applyTokens);
      // BE drops the account's push tokens on a password change: register
      // this phone again (best effort, does not block).
      void reRegisterPushAfterPasswordChange(user?._id, {
        isRegisteredFor,
        registerPush: registerPushToken,
      });

      Alert.alert("Thành công", "Đã đổi mật khẩu thành công");
      setShowPasswordModal(false);
      setPasswordForm({
        currentPassword: "",
        newPassword: "",
        confirmPassword: "",
      });
    } catch (error: any) {
      // Server answers 400 with a Vietnamese message ("Mật khẩu hiện tại
      // không đúng", "Mật khẩu mới phải khác…").
      Alert.alert(
        "Chưa đổi được mật khẩu",
        friendlyError(error, "Không thể đổi mật khẩu. Vui lòng thử lại."),
      );
    } finally {
      setIsUpdating(false);
    }
  };

  const menuSections = [
    {
      title: "Tài khoản",
      items: [
        {
          icon: "person-outline" as const,
          label: "Thông tin cá nhân",
          tone: tones.brand,
          onPress: () => {
            setProfileForm({
              fullName: user?.name || "",
              phone: user?.phone || "",
            });
            setShowProfileModal(true);
          },
        },
        {
          icon: "lock-closed-outline" as const,
          label: "Đổi mật khẩu",
          tone: tones.violet,
          onPress: () => setShowPasswordModal(true),
        },
      ],
    },
    {
      title: "Cài đặt",
      items: [
        {
          icon: "moon-outline" as const,
          label: "Giao diện",
          tone: tones.violet,
          onPress: () => setShowThemeModal(true),
        },
        {
          icon: "phone-portrait-outline" as const,
          label: isLoggingOutAll ? LOGOUT_ALL_BUSY : LOGOUT_ALL_LABEL,
          tone: tones.red,
          danger: true,
          onPress: handleLogoutAll,
        },
      ],
    },
    {
      title: "Hỗ trợ",
      items: [
        {
          icon: "help-circle-outline" as const,
          label: "Trợ giúp",
          tone: tones.green,
          onPress: () => {},
        },
        {
          icon: "chatbubble-outline" as const,
          label: "Liên hệ hỗ trợ",
          tone: tones.brand,
          onPress: () => {},
        },
        {
          icon: "information-circle-outline" as const,
          label: "Về ứng dụng",
          tone: tones.gray,
          onPress: () => {},
        },
      ],
    },
  ];

  return (
    <SafeAreaView
      style={[
        styles.container,
        { backgroundColor: isDark ? dark.page : colors.page },
      ]}
      edges={["left", "right"]}
    >
      <ScrollView
        style={styles.scrollView}
        showsVerticalScrollIndicator={false}
        contentContainerStyle={{ paddingBottom: 32 }}
      >
        {/* Background extension for iOS pull-to-refresh overscroll */}
        <View
          style={{
            position: "absolute",
            top: -1000,
            left: 0,
            right: 0,
            height: 1000,
            backgroundColor: roleConfig.color,
          }}
        />

        <LinearGradient
          colors={[roleConfig.color, roleConfig.color]}
          start={{ x: 0, y: 0 }}
          end={{ x: 1, y: 1 }}
          style={styles.profileGradient}
        >
          <View style={styles.avatarContainer}>
            <View style={styles.avatarCircle}>
              {user?.avatarUrl ? (
                <Image
                  source={{ uri: user.avatarUrl }}
                  style={styles.avatarImage}
                />
              ) : (
                <Ionicons
                  name="person"
                  size={48}
                  color={roleConfig.color}
                />
              )}
              {isUploadingAvatar && (
                <View style={styles.avatarLoading}>
                  <ActivityIndicator color={colors.white} />
                </View>
              )}
            </View>
            <TouchableOpacity
              style={styles.editAvatarButton}
              onPress={handlePickAvatar}
              disabled={isUploadingAvatar}
              accessibilityRole="button"
              accessibilityLabel="Đổi ảnh đại diện"
            >
              <View style={styles.editAvatarIcon}>
                <Ionicons name="camera" size={14} color={colors.white} />
              </View>
            </TouchableOpacity>
          </View>
          <Text style={styles.userName}>{getUserDisplayName(user)}</Text>
          <Text style={styles.userEmail}>{user?.email || ""}</Text>
          <View style={styles.roleBadge}>
            <Ionicons name={roleConfig.icon as any} size={12} color={colors.white} />
            <Text style={styles.roleText}>{roleConfig.label}</Text>
          </View>
        </LinearGradient>

        <View
          style={[
            styles.infoCard,
            { backgroundColor: isDark ? dark.card : colors.white },
          ]}
        >
          <Text
            style={[
              styles.cardTitle,
              { color: isDark ? dark.text : colors.ink },
            ]}
          >
            Thông tin liên hệ
          </Text>
          <View style={styles.infoRow}>
            <View style={[styles.infoIconBg, { backgroundColor: colors.brandSoft }]}>
              <Ionicons name="mail-outline" size={18} color={colors.brand} />
            </View>
            <View style={styles.infoContent}>
              <Text style={[styles.infoLabel, isDark && darkMuted]}>Email</Text>
              <Text
                style={[
                  styles.infoText,
                  { color: isDark ? dark.text : colors.ink },
                ]}
              >
                {user?.email || "Chưa cập nhật"}
              </Text>
            </View>
          </View>
          <View style={styles.infoRow}>
            <View style={[styles.infoIconBg, { backgroundColor: colors.greenSoft }]}>
              <Ionicons name="call-outline" size={18} color={colors.green} />
            </View>
            <View style={styles.infoContent}>
              <Text style={[styles.infoLabel, isDark && darkMuted]}>Số điện thoại</Text>
              <Text
                style={[
                  styles.infoText,
                  { color: isDark ? dark.text : colors.ink },
                ]}
              >
                {user?.phone || "Chưa cập nhật"}
              </Text>
            </View>
          </View>
        </View>

        {pushVisible && (
          <View style={styles.menuSection}>
            <Text style={[styles.menuSectionTitle, isDark && darkMuted]}>Thông báo</Text>
            <PushSettingsRow isDark={isDark} />
          </View>
        )}

        {menuSections.map((section, sectionIndex) => (
          <View key={sectionIndex} style={styles.menuSection}>
            <Text style={[styles.menuSectionTitle, isDark && darkMuted]}>{section.title}</Text>
            <View
              style={[
                styles.menuCard,
                { backgroundColor: isDark ? dark.card : colors.white },
              ]}
            >
              {section.items.map((item, index) => (
                <TouchableOpacity
                  key={index}
                  style={[
                    styles.menuItem,
                    index < section.items.length - 1 && styles.menuItemBorder,
                  ]}
                  onPress={item.onPress}
                  disabled={"danger" in item && isLoggingOutAll}
                  activeOpacity={0.7}
                >
                  <View
                    style={[
                      styles.menuIconBg,
                      { backgroundColor: item.tone.soft },
                    ]}
                  >
                    <Ionicons name={item.icon} size={20} color={item.tone.color} />
                  </View>
                  <Text
                    style={[
                      styles.menuItemLabel,
                      {
                        color: "danger" in item
                          ? colors.red
                          : isDark
                            ? dark.text
                            : colors.ink,
                      },
                    ]}
                  >
                    {item.label}
                  </Text>
                  <Ionicons
                    name="chevron-forward"
                    size={18}
                    color={isDark ? dark.muted : colors.muted}
                  />
                </TouchableOpacity>
              ))}
            </View>
          </View>
        ))}

        <TouchableOpacity
          style={styles.logoutButton}
          onPress={handleLogout}
          activeOpacity={0.7}
        >
          <View style={styles.logoutRow}>
            <Ionicons name="log-out-outline" size={22} color={colors.red} />
            <Text style={styles.logoutText}>Đăng xuất</Text>
          </View>
        </TouchableOpacity>
      </ScrollView>

      <Modal
        visible={showProfileModal}
        animationType="slide"
        presentationStyle="pageSheet"
        onRequestClose={() => setShowProfileModal(false)}
      >
        <SafeAreaView style={styles.modalContainer}>
          <View style={styles.modalHeader}>
            <TouchableOpacity onPress={() => setShowProfileModal(false)} accessibilityRole="button" accessibilityLabel="Đóng">
              <Ionicons name="close" size={24} color={colors.ink} />
            </TouchableOpacity>
            <Text style={styles.modalTitle}>Thông tin cá nhân</Text>
            <View style={{ width: 24 }} />
          </View>

          <ScrollView style={styles.modalContent}>
            <Text style={styles.formLabel}>Họ và tên</Text>
            <View style={styles.inputContainer}>
              <Ionicons name="person-outline" size={20} color={colors.muted} />
              <TextInput
                style={styles.formInput}
                placeholder="Nhập họ và tên"
                placeholderTextColor={colors.muted}
                value={profileForm.fullName}
                onChangeText={(text) =>
                  setProfileForm((prev) => ({ ...prev, fullName: text }))
                }
              />
            </View>

            <Text style={styles.formLabel}>Email</Text>
            <View style={[styles.inputContainer, styles.inputDisabled]}>
              <Ionicons name="mail-outline" size={20} color={colors.muted} />
              <TextInput
                style={[styles.formInput, styles.inputTextDisabled]}
                value={user?.email || ""}
                editable={false}
              />
            </View>

            <Text style={styles.formLabel}>Số điện thoại</Text>
            <View style={styles.inputContainer}>
              <Ionicons name="call-outline" size={20} color={colors.muted} />
              <TextInput
                style={styles.formInput}
                placeholder="Nhập số điện thoại"
                placeholderTextColor={colors.muted}
                keyboardType="phone-pad"
                value={profileForm.phone}
                onChangeText={(text) =>
                  setProfileForm((prev) => ({ ...prev, phone: text }))
                }
              />
            </View>

            <TouchableOpacity
              style={[
                styles.submitButton,
                isUpdating && styles.submitButtonDisabled,
              ]}
              onPress={handleUpdateProfile}
              disabled={isUpdating}
            >
              {isUpdating ? (
                <ActivityIndicator color={colors.white} />
              ) : (
                <>
                  <Ionicons name="checkmark-circle" size={20} color={colors.white} />
                  <Text style={styles.submitButtonText}>Lưu thay đổi</Text>
                </>
              )}
            </TouchableOpacity>
          </ScrollView>
        </SafeAreaView>
      </Modal>

      <Modal
        visible={showPasswordModal}
        animationType="slide"
        presentationStyle="pageSheet"
        onRequestClose={() => setShowPasswordModal(false)}
      >
        <SafeAreaView style={styles.modalContainer}>
          <View style={styles.modalHeader}>
            <TouchableOpacity onPress={() => setShowPasswordModal(false)} accessibilityRole="button" accessibilityLabel="Đóng">
              <Ionicons name="close" size={24} color={colors.ink} />
            </TouchableOpacity>
            <Text style={styles.modalTitle}>Đổi mật khẩu</Text>
            <View style={{ width: 24 }} />
          </View>

          <ScrollView style={styles.modalContent}>
            <Text style={styles.formLabel}>Mật khẩu hiện tại</Text>
            <View style={styles.inputContainer}>
              <Ionicons name="lock-closed-outline" size={20} color={colors.muted} />
              <TextInput
                style={styles.formInput}
                placeholder="Nhập mật khẩu hiện tại"
                placeholderTextColor={colors.muted}
                secureTextEntry
                value={passwordForm.currentPassword}
                onChangeText={(text) =>
                  setPasswordForm((prev) => ({
                    ...prev,
                    currentPassword: text,
                  }))
                }
              />
            </View>

            <Text style={styles.formLabel}>Mật khẩu mới</Text>
            <View style={styles.inputContainer}>
              <Ionicons name="key-outline" size={20} color={colors.muted} />
              <TextInput
                style={styles.formInput}
                placeholder="Nhập mật khẩu mới (ít nhất 8 ký tự)"
                placeholderTextColor={colors.muted}
                secureTextEntry
                value={passwordForm.newPassword}
                onChangeText={(text) =>
                  setPasswordForm((prev) => ({ ...prev, newPassword: text }))
                }
              />
            </View>

            <Text style={styles.formLabel}>Xác nhận mật khẩu mới</Text>
            <View style={styles.inputContainer}>
              <Ionicons
                name="shield-checkmark-outline"
                size={20}
                color={colors.muted}
              />
              <TextInput
                style={styles.formInput}
                placeholder="Nhập lại mật khẩu mới"
                placeholderTextColor={colors.muted}
                secureTextEntry
                value={passwordForm.confirmPassword}
                onChangeText={(text) =>
                  setPasswordForm((prev) => ({
                    ...prev,
                    confirmPassword: text,
                  }))
                }
              />
            </View>

            <TouchableOpacity
              style={[
                styles.submitButton,
                isUpdating && styles.submitButtonDisabled,
              ]}
              onPress={handleChangePassword}
              disabled={isUpdating}
            >
              {isUpdating ? (
                <ActivityIndicator color={colors.white} />
              ) : (
                <>
                  <Ionicons name="key" size={20} color={colors.white} />
                  <Text style={styles.submitButtonText}>Đổi mật khẩu</Text>
                </>
              )}
            </TouchableOpacity>
          </ScrollView>
        </SafeAreaView>
      </Modal>

      <Modal
        visible={showThemeModal}
        animationType="slide"
        presentationStyle="pageSheet"
        onRequestClose={() => setShowThemeModal(false)}
      >
        <SafeAreaView style={styles.modalContainer}>
          <View style={styles.modalHeader}>
            <TouchableOpacity onPress={() => setShowThemeModal(false)} accessibilityRole="button" accessibilityLabel="Đóng">
              <Ionicons name="close" size={24} color={colors.ink} />
            </TouchableOpacity>
            <Text style={styles.modalTitle}>Giao diện</Text>
            <View style={{ width: 24 }} />
          </View>

          <View style={styles.themeOptions}>
            {(
              [
                { key: "light", label: "Sáng", icon: "sunny-outline" },
                { key: "dark", label: "Tối", icon: "moon" },
                {
                  key: "system",
                  label: "Theo hệ thống",
                  icon: "laptop-outline",
                },
              ] as const
            ).map((opt) => {
              const active = selectedTheme === opt.key;
              return (
                <TouchableOpacity
                  key={opt.key}
                  style={[
                    styles.themeOption,
                    active && styles.themeOptionActive,
                  ]}
                  onPress={() => {
                    setSelectedTheme(opt.key);
                    setTheme(opt.key);
                  }}
                  activeOpacity={0.8}
                >
                  <Ionicons
                    name={opt.icon as any}
                    size={20}
                    color={active ? colors.brandDark : colors.muted}
                  />
                  <View style={{ flex: 1 }}>
                    <Text style={styles.themeOptionLabel}>{opt.label}</Text>
                    <Text style={styles.themeOptionHint}>
                      {opt.key === "system"
                        ? "Tự động theo chế độ máy"
                        : opt.key === "dark"
                          ? "Giao diện nền tối"
                          : "Giao diện nền sáng"}
                    </Text>
                  </View>
                  {active && (
                    <Ionicons
                      name="checkmark-circle"
                      size={22}
                      color={colors.brand}
                    />
                  )}
                </TouchableOpacity>
              );
            })}
          </View>
        </SafeAreaView>
      </Modal>
    </SafeAreaView>
  );
}

const darkMuted = { color: dark.muted };

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
  scrollView: {
    flex: 1,
  },
  profileGradient: {
    alignItems: "center",
    paddingTop: 24,
    paddingBottom: 32,
    paddingHorizontal: 20,
    borderBottomLeftRadius: 32,
    borderBottomRightRadius: 32,
  },
  avatarContainer: {
    position: "relative",
    marginBottom: 16,
  },
  avatarCircle: {
    width: 96,
    height: 96,
    borderRadius: 28,
    backgroundColor: colors.white,
    justifyContent: "center",
    alignItems: "center",
    shadowColor: "#000",
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.15,
    shadowRadius: 12,
    elevation: 6,
    overflow: "hidden",
  },
  avatarImage: {
    width: 96,
    height: 96,
    borderRadius: 28,
  },
  avatarLoading: {
    ...StyleSheet.absoluteFillObject,
    backgroundColor: "rgba(0,0,0,0.4)",
    justifyContent: "center",
    alignItems: "center",
    borderRadius: 28,
  },
  editAvatarButton: {
    position: "absolute",
    bottom: -6,
    right: -6,
    width: 44,
    height: 44,
    justifyContent: "center",
    alignItems: "center",
  },
  editAvatarIcon: {
    width: 32,
    height: 32,
    borderRadius: 16,
    backgroundColor: "rgba(0, 0, 0, 0.5)",
    justifyContent: "center",
    alignItems: "center",
    borderWidth: 2,
    borderColor: colors.white,
  },
  userName: {
    fontSize: 24,
    fontWeight: "bold",
    color: colors.white,
    marginBottom: 4,
    textAlign: "center",
  },
  userEmail: {
    fontSize: 14,
    color: "rgba(255, 255, 255, 0.9)",
    marginBottom: 12,
  },
  roleBadge: {
    flexDirection: "row",
    alignItems: "center",
    backgroundColor: "rgba(255, 255, 255, 0.2)",
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: 20,
    gap: 6,
  },
  roleText: {
    fontSize: 13,
    fontWeight: "600",
    color: colors.white,
  },
  infoCard: {
    marginHorizontal: 16,
    marginTop: -16,
    borderRadius: 20,
    padding: 18,
    shadowColor: "#000",
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.1,
    shadowRadius: 12,
    elevation: 5,
  },
  cardTitle: {
    fontSize: 16,
    fontWeight: "700",
    marginBottom: 16,
  },
  infoRow: {
    flexDirection: "row",
    alignItems: "center",
    paddingVertical: 10,
  },
  infoIconBg: {
    width: 40,
    height: 40,
    borderRadius: 12,
    justifyContent: "center",
    alignItems: "center",
    marginRight: 14,
  },
  infoContent: {
    flex: 1,
  },
  infoLabel: {
    fontSize: 12,
    color: colors.muted,
    marginBottom: 2,
  },
  infoText: {
    fontSize: 15,
    fontWeight: "500",
    color: colors.ink,
  },
  menuSection: {
    marginTop: 20,
    paddingHorizontal: 16,
  },
  menuSectionTitle: {
    fontSize: 14,
    fontWeight: "600",
    color: colors.muted,
    marginBottom: 10,
    marginLeft: 4,
  },
  menuCard: {
    borderRadius: 20,
    shadowColor: "#000",
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.05,
    shadowRadius: 8,
    elevation: 2,
    overflow: "hidden",
  },
  menuItem: {
    flexDirection: "row",
    alignItems: "center",
    paddingVertical: 14,
    paddingHorizontal: 16,
  },
  menuItemBorder: {
    borderBottomWidth: 1,
    borderBottomColor: colors.line,
  },
  menuIconBg: {
    width: 40,
    height: 40,
    borderRadius: 12,
    justifyContent: "center",
    alignItems: "center",
    marginRight: 14,
  },
  menuItemLabel: {
    flex: 1,
    fontSize: 15,
    fontWeight: "500",
    color: colors.ink,
  },
  logoutButton: {
    marginHorizontal: 16,
    marginTop: 24,
    borderRadius: 16,
    overflow: "hidden",
  },
  logoutRow: {
    backgroundColor: colors.redSoft,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    paddingVertical: 16,
    gap: 10,
  },
  logoutText: {
    fontSize: 16,
    fontWeight: "700",
    color: colors.red,
  },
  modalContainer: {
    flex: 1,
    backgroundColor: colors.white,
  },
  modalHeader: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    padding: 16,
    borderBottomWidth: 1,
    borderBottomColor: colors.line,
  },
  modalTitle: {
    fontSize: 18,
    fontWeight: "700",
    color: colors.ink,
  },
  modalContent: {
    flex: 1,
    padding: 16,
  },
  formLabel: {
    fontSize: 14,
    fontWeight: "600",
    color: colors.ink,
    marginBottom: 8,
    marginTop: 16,
  },
  inputContainer: {
    flexDirection: "row",
    alignItems: "center",
    backgroundColor: colors.page,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: colors.line,
    paddingHorizontal: 14,
    gap: 10,
  },
  inputDisabled: {
    backgroundColor: colors.page,
  },
  formInput: {
    flex: 1,
    height: 48,
    fontSize: 15,
    color: colors.ink,
  },
  inputTextDisabled: {
    color: colors.muted,
  },
  submitButton: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: colors.brand,
    borderRadius: 12,
    paddingVertical: 14,
    marginTop: 24,
    gap: 8,
  },
  submitButtonDisabled: {
    backgroundColor: colors.muted,
  },
  submitButtonText: {
    fontSize: 16,
    fontWeight: "600",
    color: colors.white,
  },
  themeOptions: {
    padding: 16,
  },
  themeOption: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    backgroundColor: colors.page,
    borderRadius: 16,
    padding: 16,
    marginBottom: 12,
    borderWidth: 1,
    borderColor: colors.line,
  },
  themeOptionActive: {
    borderColor: colors.brand,
    backgroundColor: colors.brandSoft,
  },
  themeOptionLabel: {
    fontSize: 15,
    fontWeight: "600",
    color: colors.ink,
  },
  themeOptionHint: {
    fontSize: 12,
    color: colors.muted,
    marginTop: 2,
  },
});
