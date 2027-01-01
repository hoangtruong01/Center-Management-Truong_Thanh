import { ActivityIndicator, View, Text, TextInput, TouchableOpacity } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { colors } from "@/lib/theme/colors";
import type { ClassStudent } from "@/lib/classes/students";
import { styles } from "./student-styles";

export function StudentSearch({
  value,
  onChange,
  placeholder,
}: {
  value: string;
  onChange: (text: string) => void;
  placeholder: string;
}) {
  return (
    <View style={styles.search}>
      <Ionicons name="search" size={20} color={colors.muted} />
      <TextInput
        style={styles.searchInput}
        placeholder={placeholder}
        placeholderTextColor={colors.muted}
        value={value}
        onChangeText={onChange}
      />
      {value.length > 0 && (
        <TouchableOpacity onPress={() => onChange("")} accessibilityRole="button" accessibilityLabel="Đóng">
          <Ionicons name="close-circle" size={20} color={colors.muted} />
        </TouchableOpacity>
      )}
    </View>
  );
}

/** First letter, name and email of one student */
export function StudentName({ item }: { item: ClassStudent }) {
  return (
    <>
      <View style={styles.avatar}>
        <Text style={styles.avatarText}>
          {(item.fullName || item.name || "?").charAt(0).toUpperCase()}
        </Text>
      </View>
      <View style={{ flex: 1 }}>
        <Text style={styles.name}>{item.fullName || item.name || "Chưa cập nhật"}</Text>
        {/* BE returns email only to staff (HS/PH get name only) */}
        {!!item.email && (
          <Text style={styles.email}>{item.email}</Text>
        )}
      </View>
    </>
  );
}

export function NoStudents({ title, hint }: { title: string; hint: string }) {
  return (
    <View style={styles.empty}>
      <Ionicons name="people-outline" size={56} color={colors.muted} />
      <Text style={styles.emptyTitle}>{title}</Text>
      <Text style={styles.emptyHint}>{hint}</Text>
    </View>
  );
}

export function LoadingStudents() {
  return (
    <>
      <ActivityIndicator size="large" color={colors.brand} />
      <Text style={styles.loadingText}>Đang tải danh sách học sinh...</Text>
    </>
  );
}
