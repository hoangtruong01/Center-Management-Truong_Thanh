import { ScrollView, Text, TouchableOpacity, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { colors } from "@/lib/theme/colors";
import { styles } from "./form-styles";

export interface PickerOption {
  value: string;
  label?: string;
  /** Second line, smaller */
  sub?: string;
}

interface Props {
  label: string;
  placeholder: string;
  options: PickerOption[];
  /** Shown instead of an empty list */
  emptyText?: string;
  value: string;
  isOpen: boolean;
  onToggle: () => void;
  onSelect: (value: string) => void;
}

/** A box that opens its choices right under it */
export function PickerField(props: Props) {
  const { label, placeholder, options, emptyText, value, isOpen, onToggle, onSelect } = props;

  return (
    <View style={styles.formGroup}>
      <Text style={styles.formLabel}>{label}</Text>
      <TouchableOpacity
        style={[styles.formPicker, isOpen && styles.formPickerActive]}
        onPress={onToggle}
      >
        <Text style={value ? styles.formPickerText : styles.formPickerPlaceholder}>
          {value ? options.find((o) => o.value === value)?.label : placeholder}
        </Text>
        <Ionicons
          name={isOpen ? "chevron-up" : "chevron-down"}
          size={20}
          color={colors.muted}
        />
      </TouchableOpacity>
      {isOpen && (
        <ScrollView
          style={styles.inlineDropdown}
          nestedScrollEnabled
          showsVerticalScrollIndicator={false}
        >
          {options.length === 0 && emptyText ? (
            <Text style={styles.inlineDropdownEmpty}>{emptyText}</Text>
          ) : (
            options.map((item) => {
              const isSelected = item.value === value;
              const text = (
                <Text
                  style={[
                    styles.inlineDropdownText,
                    isSelected && styles.inlineDropdownTextActive,
                  ]}
                >
                  {item.label}
                </Text>
              );
              return (
                <TouchableOpacity
                  key={item.value}
                  style={[
                    styles.inlineDropdownItem,
                    isSelected && styles.inlineDropdownItemActive,
                  ]}
                  onPress={() => onSelect(item.value)}
                >
                  {item.sub === undefined ? (
                    text
                  ) : (
                    <View style={{ flex: 1 }}>
                      {text}
                      <Text style={styles.inlineDropdownSubtext}>{item.sub}</Text>
                    </View>
                  )}
                  {isSelected && (
                    <Ionicons name="checkmark" size={18} color={colors.brand} />
                  )}
                </TouchableOpacity>
              );
            })
          )}
        </ScrollView>
      )}
    </View>
  );
}
