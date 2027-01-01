import { Modal, ScrollView, Text, TouchableOpacity, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { Ionicons } from "@expo/vector-icons";
import type { ClassDetail } from "@/lib/classes/use-class-detail";
import { colors } from "@/lib/theme/colors";
import { AddStudent } from "./AddStudent";
import { ClassEditForm } from "./ClassEditForm";
import { ClassInfo } from "./ClassInfo";
import { ClassStudents } from "./ClassStudents";
import { styles } from "./modal-styles";

interface Props {
  detail: ClassDetail;
  isAdmin: boolean;
}

export function ClassDetailModal({ detail, isAdmin }: Props) {
  const { selectedClass, view, isEditing, setIsEditing } = detail;

  const title =
    view === "add"
      ? "Thêm học sinh"
      : view === "students"
        ? "Danh sách học sinh"
        : isEditing
          ? "Chỉnh sửa lớp học"
          : "Chi tiết lớp học";

  return (
    <Modal
      visible={detail.isVisible}
      animationType="slide"
      presentationStyle="pageSheet"
      onRequestClose={detail.close}
    >
      <SafeAreaView style={styles.modalContainer}>
        <View style={styles.modalHeader}>
          <TouchableOpacity
            onPress={detail.back}
            style={styles.backButton}
            accessibilityRole="button"
            accessibilityLabel="Quay lại"
          >
            <Ionicons name="arrow-back" size={24} color={colors.ink} />
          </TouchableOpacity>
          <Text style={styles.modalTitle}>{title}</Text>
          {view !== "add" && (isAdmin || isEditing) ? (
            <TouchableOpacity
              onPress={() => setIsEditing(!isEditing)}
              style={styles.editButton}
              accessibilityRole="button"
              accessibilityLabel={isEditing ? "Đóng" : "Sửa"}
            >
              <Ionicons
                name={isEditing ? "close" : "create-outline"}
                size={22}
                color={isEditing ? colors.muted : colors.brand}
              />
            </TouchableOpacity>
          ) : (
            <View style={{ width: 40 }} />
          )}
        </View>

        {!selectedClass ? null : view === "add" ? (
          <AddStudent detail={detail} selectedClass={selectedClass} />
        ) : view === "students" ? (
          <ClassStudents detail={detail} selectedClass={selectedClass} isAdmin={isAdmin} />
        ) : (
          <ScrollView
            style={{ flex: 1 }}
            contentContainerStyle={{ padding: 16 }}
            showsVerticalScrollIndicator={false}
          >
            {isEditing ? (
              <ClassEditForm
                editForm={detail.editForm}
                setEditForm={detail.setEditForm}
                handleSaveEdit={detail.handleSaveEdit}
              />
            ) : (
              <ClassInfo selectedClass={selectedClass} onOpenStudents={detail.openStudents} />
            )}
          </ScrollView>
        )}
      </SafeAreaView>
    </Modal>
  );
}
