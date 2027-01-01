import {
  ActivityIndicator,
  KeyboardAvoidingView,
  Modal,
  Platform,
  ScrollView,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { Ionicons } from "@expo/vector-icons";
import { branchChoices } from "@/lib/branches/status";
import { GRADE_LEVELS } from "@/lib/classes/labels";
import type { CreateClass, CreatePicker } from "@/lib/classes/use-create-class";
import { SUBJECTS } from "@/lib/constants/subjects";
import { RadioList } from "@/components/ui/Choice";
import { FEE_POLICIES } from "@/lib/classes/fee-policy";
import { useBranchesStore, useUsersStore } from "@/lib/stores";
import { colors } from "@/lib/theme/colors";
import { DateField } from "./DateField";
import { PickerField } from "./PickerField";
import type { PickerOption } from "./PickerField";
import { ScheduleFields } from "./ScheduleFields";
import { styles } from "./form-styles";
import { styles as modalStyles } from "./modal-styles";

const SUBJECT_OPTIONS = SUBJECTS.map((s) => ({ value: s, label: s }));
const GRADE_OPTIONS = GRADE_LEVELS.map((g) => ({ value: g, label: `Lớp ${g}` }));

/** Form "Tạo lớp học mới" (admin only) */
export function CreateClassModal({ create }: { create: CreateClass }) {
  const { branches } = useBranchesStore();
  const { users } = useUsersStore();
  const { createForm, setField, isCreating, openPicker, setOpenPicker } = create;

  const picker = (kind: CreatePicker, field: "branchId" | "subject" | "grade" | "teacherId", options: PickerOption[]) => ({
    options,
    value: createForm[field],
    isOpen: openPicker === kind,
    onToggle: () => setOpenPicker(openPicker === kind ? null : kind),
    onSelect: (value: string) => {
      setField(field, value);
      setOpenPicker(null);
    },
  });

  return (
    <Modal
      visible={create.isVisible}
      animationType="slide"
      presentationStyle="pageSheet"
      onRequestClose={create.close}
    >
      <SafeAreaView style={modalStyles.modalContainer}>
        <KeyboardAvoidingView
          behavior={Platform.OS === "ios" ? "padding" : "height"}
          style={{ flex: 1 }}
        >
          <View style={modalStyles.modalHeader}>
            <TouchableOpacity
              onPress={create.close}
              style={modalStyles.backButton}
              accessibilityRole="button"
              accessibilityLabel="Đóng"
            >
              <Ionicons name="close" size={24} color={colors.ink} />
            </TouchableOpacity>
            <Text style={modalStyles.modalTitle}>Tạo lớp học mới</Text>
            <View style={{ width: 40 }} />
          </View>

          <ScrollView style={modalStyles.modalContent} showsVerticalScrollIndicator={false}>
            <PickerField
              label="Cơ sở *"
              placeholder="Chọn cơ sở"
              emptyText="Không có cơ sở nào đang hoạt động"
              {...picker("branch", "branchId", branchChoices(branches).map((b) => ({ value: b._id, label: b.name })))}
            />
            <PickerField
              label="Môn học *"
              placeholder="Chọn môn học"
              {...picker("subject", "subject", SUBJECT_OPTIONS)}
            />
            <PickerField
              label="Khối lớp *"
              placeholder="Chọn khối lớp"
              {...picker("grade", "grade", GRADE_OPTIONS)}
            />

            {/* Filled in from subject and grade */}
            <View style={styles.formGroup}>
              <Text style={styles.formLabel}>Tên lớp</Text>
              <TextInput
                style={styles.formInput}
                value={createForm.name}
                onChangeText={(text) => setField("name", text)}
                placeholder="Tên lớp sẽ được tự động tạo"
              />
            </View>

            <PickerField
              label="Giáo viên *"
              placeholder="Chọn giáo viên"
              emptyText="Không có giáo viên nào"
              {...picker(
                "teacher",
                "teacherId",
                users
                  .filter((u) => u.role === "teacher")
                  .map((u) => ({
                    value: u._id,
                    label: u.fullName || u.name || "Giáo viên",
                    sub: u.email,
                  })),
              )}
            />

            <View style={styles.formGroup}>
              <Text style={styles.formLabel}>Sĩ số tối đa</Text>
              <TextInput
                style={styles.formInput}
                value={createForm.maxStudents}
                onChangeText={(text) => setField("maxStudents", text)}
                placeholder="30"
                keyboardType="numeric"
              />
            </View>

            <View style={styles.formGroup}>
              <Text style={styles.formLabel}>Khi học sinh vào lớp giữa kỳ</Text>
              <RadioList label="Khi học sinh vào lớp giữa kỳ" options={FEE_POLICIES} value={create.feePolicy} onChange={create.setFeePolicy} />
            </View>

            <ScheduleFields
              schedules={create.schedules}
              addSchedule={create.addSchedule}
              removeSchedule={create.removeSchedule}
              updateSchedule={create.updateSchedule}
            />

            <DateField
              label="Ngày bắt đầu"
              placeholder="Chọn ngày bắt đầu"
              value={createForm.startDate}
              onChange={(date) => setField("startDate", date)}
            />
            <DateField
              label="Ngày kết thúc"
              placeholder="Chọn ngày kết thúc"
              value={createForm.endDate}
              onChange={(date) => setField("endDate", date)}
            />

            <View style={styles.formGroup}>
              <Text style={styles.formLabel}>Mô tả</Text>
              <TextInput
                style={[styles.formInput, styles.formTextarea]}
                value={createForm.description}
                onChangeText={(text) => setField("description", text)}
                placeholder="Mô tả lớp học..."
                multiline
                numberOfLines={4}
              />
            </View>

            <TouchableOpacity
              style={[styles.saveButton, isCreating && { opacity: 0.7 }]}
              onPress={create.handleCreateClass}
              disabled={isCreating}
            >
              <View style={[styles.saveButtonGradient, { backgroundColor: colors.brand }]}>
                {isCreating ? (
                  <ActivityIndicator size="small" color={colors.white} />
                ) : (
                  <>
                    <Ionicons name="add-circle" size={20} color={colors.white} />
                    <Text style={styles.saveButtonText}>Tạo lớp học</Text>
                  </>
                )}
              </View>
            </TouchableOpacity>

            <View style={{ height: 40 }} />
          </ScrollView>
        </KeyboardAvoidingView>
      </SafeAreaView>
    </Modal>
  );
}
