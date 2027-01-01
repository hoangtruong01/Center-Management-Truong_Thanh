import { useState } from "react";
import { Platform, Text, TouchableOpacity, View } from "react-native";
import DateTimePicker from "@react-native-community/datetimepicker";
import type { DateTimePickerEvent } from "@react-native-community/datetimepicker";
import { Ionicons } from "@expo/vector-icons";
import { toLocalDateString } from "@/lib/date";
import { colors } from "@/lib/theme/colors";
import { styles } from "./form-styles";

interface Props {
  label: string;
  placeholder: string;
  /** yyyy-mm-dd, or empty */
  value: string;
  onChange: (value: string) => void;
}

export function DateField({ label, placeholder, value, onChange }: Props) {
  const [isOpen, setIsOpen] = useState(false);

  return (
    <>
      <View style={styles.formGroup}>
        <Text style={styles.formLabel}>{label}</Text>
        <TouchableOpacity style={styles.formPicker} onPress={() => setIsOpen(true)}>
          <Text style={value ? styles.formPickerText : styles.formPickerPlaceholder}>
            {value
              ? new Date(value).toLocaleDateString("vi-VN", {
                  day: "2-digit",
                  month: "2-digit",
                  year: "numeric",
                })
              : placeholder}
          </Text>
          <Ionicons name="calendar-outline" size={20} color={colors.muted} />
        </TouchableOpacity>
      </View>
      {isOpen && (
        <DateTimePicker
          value={value ? new Date(value) : new Date()}
          mode="date"
          display={Platform.OS === "ios" ? "inline" : "calendar"}
          onChange={(event: DateTimePickerEvent, date?: Date) => {
            setIsOpen(Platform.OS === "ios");
            if (date) onChange(toLocalDateString(date));
          }}
        />
      )}
    </>
  );
}
