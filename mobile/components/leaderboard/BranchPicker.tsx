import { useState } from "react";
import { Modal, ScrollView, Text, TouchableOpacity, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { IconText } from "@/components/ui/IconText";
import { colors } from "@/lib/theme/colors";
import { styles } from "./branch-picker-styles";

interface Props {
  branches: { _id: string; name: string }[];
  /** "" = every branch. */
  selected: string;
  onSelect: (branchId: string) => void;
}

export function BranchPicker({ branches, selected, onSelect }: Props) {
  const [open, setOpen] = useState(false);
  const name = selected ? branches.find((b) => b._id === selected)?.name || "Cơ sở" : "Tất cả cơ sở";
  const choose = (branchId: string) => {
    onSelect(branchId);
    setOpen(false);
  };

  return (
    <>
      <View style={styles.branchPickerSection}>
        <TouchableOpacity
          style={styles.branchPickerTrigger}
          onPress={() => setOpen(true)}
        >
          <Ionicons name="business" size={18} color={colors.brandDark} />
          <Text style={styles.branchPickerText} numberOfLines={1}>{name}</Text>
          <Ionicons name="chevron-down" size={18} color={colors.muted} />
        </TouchableOpacity>
      </View>

      <Modal visible={open} transparent animationType="fade" onRequestClose={() => setOpen(false)}>
        <TouchableOpacity style={styles.pickerOverlay} activeOpacity={1} onPress={() => setOpen(false)}>
          <View style={styles.pickerContainer}>
            <Text style={styles.pickerTitle}>Chọn cơ sở</Text>
            <ScrollView style={{ maxHeight: 300 }}>
              <TouchableOpacity
                style={[styles.pickerOption, !selected && styles.pickerOptionActive]}
                onPress={() => choose("")}
              >
                <IconText icon="business" style={[styles.pickerOptionText, !selected && styles.pickerOptionTextActive]}>
                  Tất cả cơ sở
                </IconText>
                {!selected && <Ionicons name="checkmark-circle" size={20} color={colors.brandDark} />}
              </TouchableOpacity>
              {branches.map((branch) => (
                <TouchableOpacity
                  key={branch._id}
                  style={[styles.pickerOption, selected === branch._id && styles.pickerOptionActive]}
                  onPress={() => choose(branch._id)}
                >
                  <IconText icon="location" style={[styles.pickerOptionText, selected === branch._id && styles.pickerOptionTextActive]}>
                    {branch.name}
                  </IconText>
                  {selected === branch._id && <Ionicons name="checkmark-circle" size={20} color={colors.brandDark} />}
                </TouchableOpacity>
              ))}
            </ScrollView>
          </View>
        </TouchableOpacity>
      </Modal>
    </>
  );
}
