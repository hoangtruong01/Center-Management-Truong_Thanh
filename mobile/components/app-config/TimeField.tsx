import { useState } from "react";
import { Platform, Text, TouchableOpacity, View } from "react-native";
import DateTimePicker, { type DateTimePickerEvent } from "@react-native-community/datetimepicker";
import { Ionicons } from "@expo/vector-icons";
import { styles } from "@/components/leave/fields";
import { colors } from "@/lib/theme/colors";

const two = (n: number) => String(n).padStart(2, "0");

/** `value`: HH:mm. Next to DayField, same look. */
export function TimeField({ label, value, onChange }: { label: string; value: string; onChange: (time: string) => void }) {
  const [open, setOpen] = useState(false);
  const [hour, minute] = value.split(":").map(Number);
  const pick = (event: DateTimePickerEvent, picked?: Date) => {
    if (Platform.OS !== "ios") setOpen(false);
    if (event.type === "set" && picked) onChange(`${two(picked.getHours())}:${two(picked.getMinutes())}`);
  };
  return (
    <View style={styles.field}>
      <Text style={styles.label}>{label}</Text>
      <TouchableOpacity onPress={() => setOpen(true)} style={styles.input} accessibilityRole="button" accessibilityLabel={`${label} ${value}`}>
        <Text style={styles.inputText}>{value}</Text>
        <Ionicons name="time-outline" size={18} color={colors.muted} />
      </TouchableOpacity>
      {open && (
        <DateTimePicker value={new Date(2027, 0, 1, hour, minute)} mode="time" is24Hour display={Platform.OS === "ios" ? "spinner" : "default"} onChange={pick} />
      )}
      {open && Platform.OS === "ios" && (
        <TouchableOpacity onPress={() => setOpen(false)} style={styles.done} accessibilityRole="button">
          <Text style={styles.doneText}>Xong</Text>
        </TouchableOpacity>
      )}
    </View>
  );
}
