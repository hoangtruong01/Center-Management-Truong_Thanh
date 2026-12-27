import {
  View,
  Text,
  ScrollView,
  TouchableOpacity,
  Modal,
} from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { styles } from "@/components/schedule/styles";
import { colors } from "@/lib/theme/colors";

/**
 * Admin branch filter ("Chọn chi nhánh") of the schedule screen. Moved out of
 * app/(tabs)/schedule.tsx unchanged. "" = all branches.
 */

interface Props {
  visible: boolean;
  onClose: () => void;
  branches: { _id: string; name: string }[];
  selectedBranchId: string;
  onSelect: (branchId: string) => void;
}

export default function BranchPickerModal({
  visible,
  onClose,
  branches,
  selectedBranchId,
  onSelect,
}: Props) {
  return (
    <Modal
      visible={visible}
      transparent
      animationType="fade"
      onRequestClose={() => onClose()}
    >
      <TouchableOpacity
        style={styles.pickerOverlay}
        activeOpacity={1}
        onPress={() => onClose()}
      >
        <View style={styles.pickerContainer}>
          <View style={styles.pickerHeader}>
            <Text style={styles.pickerTitle}>Chọn chi nhánh</Text>
            <TouchableOpacity onPress={() => onClose()} accessibilityRole="button" accessibilityLabel="Đóng">
              <Ionicons name="close" size={24} color={colors.muted} />
            </TouchableOpacity>
          </View>
          <ScrollView style={styles.pickerList}>
            <TouchableOpacity
              style={[
                styles.pickerItem,
                !selectedBranchId && styles.pickerItemActive,
              ]}
              onPress={() => {
                onSelect("");
                onClose();
              }}
            >
              <Text
                style={[
                  styles.pickerItemText,
                  !selectedBranchId && styles.pickerItemTextActive,
                ]}
              >
                Tất cả chi nhánh
              </Text>
              {!selectedBranchId && (
                <Ionicons name="checkmark" size={20} color={colors.brand} />
              )}
            </TouchableOpacity>
            {branches.map((branch) => (
              <TouchableOpacity
                key={branch._id}
                style={[
                  styles.pickerItem,
                  selectedBranchId === branch._id && styles.pickerItemActive,
                ]}
                onPress={() => {
                  onSelect(branch._id);
                  onClose();
                }}
              >
                <Text
                  style={[
                    styles.pickerItemText,
                    selectedBranchId === branch._id &&
                      styles.pickerItemTextActive,
                  ]}
                >
                  {branch.name}
                </Text>
                {selectedBranchId === branch._id && (
                  <Ionicons name="checkmark" size={20} color={colors.brand} />
                )}
              </TouchableOpacity>
            ))}
          </ScrollView>
        </View>
      </TouchableOpacity>
    </Modal>
  );
}
