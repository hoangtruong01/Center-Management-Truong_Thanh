import { View, Text, TextInput, TouchableOpacity } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { RadioList } from "@/components/ui/Choice";
import { FEE_POLICIES } from "@/lib/classes/fee-policy";
import type { ClassDetail } from "@/lib/classes/use-class-detail";
import { colors } from "@/lib/theme/colors";
import { styles } from "./form-styles";

type Props = Pick<ClassDetail, "editForm" | "setEditForm" | "handleSaveEdit">;

export function ClassEditForm({ editForm, setEditForm, handleSaveEdit }: Props) {
  return (
    <View style={styles.editForm}>
      <View style={styles.formGroup}>
        <Text style={styles.formLabel}>Tên lớp</Text>
        <TextInput
          style={styles.formInput}
          value={editForm.name}
          onChangeText={(text) =>
            setEditForm({ ...editForm, name: text })
          }
          placeholder="Nhập tên lớp"
        />
      </View>
      <View style={styles.formGroup}>
        <Text style={styles.formLabel}>Sĩ số tối đa</Text>
        <TextInput
          style={styles.formInput}
          value={editForm.maxStudents}
          onChangeText={(text) =>
            setEditForm({ ...editForm, maxStudents: text })
          }
          placeholder="30"
          keyboardType="numeric"
        />
      </View>
      <View style={styles.formGroup}>
        <Text style={styles.formLabel}>Mô tả</Text>
        <TextInput
          style={[styles.formInput, styles.formTextarea]}
          value={editForm.description}
          onChangeText={(text) =>
            setEditForm({ ...editForm, description: text })
          }
          placeholder="Mô tả lớp học..."
          multiline
          numberOfLines={4}
        />
      </View>
      <View style={styles.formGroup}>
        <Text style={styles.formLabel}>Khi học sinh vào lớp giữa kỳ</Text>
        <RadioList label="Khi học sinh vào lớp giữa kỳ" options={FEE_POLICIES} value={editForm.midTermFeePolicy} onChange={(midTermFeePolicy) => setEditForm({ ...editForm, midTermFeePolicy })} />
        <Text style={styles.formNote}>Chỉ áp dụng cho em vào lớp từ bây giờ. Khoản thu đã có không đổi.</Text>
      </View>
      <TouchableOpacity
        style={styles.saveButton}
        onPress={handleSaveEdit}
      >
        <View style={[styles.saveButtonGradient, { backgroundColor: colors.brand }]}>
          <Ionicons name="checkmark" size={20} color={colors.white} />
          <Text style={styles.saveButtonText}>Lưu thay đổi</Text>
        </View>
      </TouchableOpacity>
    </View>
  );
}
