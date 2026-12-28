import { useState } from "react";
import { Platform, StyleSheet, Text, TouchableOpacity, View } from "react-native";
import DateTimePicker, { DateTimePickerEvent } from "@react-native-community/datetimepicker";
import { Ionicons } from "@expo/vector-icons";
import { dateToYmd, ymdToDate, ymdToVN } from "@/lib/finance/expense";
import { colors } from "@/lib/theme/colors";

/**
 * "Ngày chi" of an expense: a date picker instead of free text, so the value
 * is always YYYY-MM-DD (what the server's @IsDateString accepts).
 * `value` and `onChange` use YYYY-MM-DD.
 */
export default function ExpenseDateField({
  value,
  onChange,
  inputStyle,
}: {
  value: string;
  onChange: (ymd: string) => void;
  inputStyle?: any;
}) {
  const [open, setOpen] = useState(false);

  const onPick = (event: DateTimePickerEvent, picked?: Date) => {
    if (Platform.OS !== "ios") setOpen(false);
    if (event.type !== "set" || !picked) return;
    onChange(dateToYmd(picked));
  };

  const shown = ymdToVN(value);

  return (
    <View>
      <TouchableOpacity
        style={[inputStyle, local.row]}
        onPress={() => setOpen(true)}
        accessibilityRole="button"
        accessibilityLabel={`Ngày chi ${shown || "hôm nay"}, bấm để đổi`}
      >
        <Text style={shown ? local.value : local.placeholder}>{shown || "Hôm nay"}</Text>
        <Ionicons name="calendar-outline" size={18} color={colors.muted} />
      </TouchableOpacity>
      {open && (
        <View>
          <DateTimePicker
            value={ymdToDate(value)}
            mode="date"
            display={Platform.OS === "ios" ? "spinner" : "default"}
            onChange={onPick}
          />
          {Platform.OS === "ios" && (
            <TouchableOpacity onPress={() => setOpen(false)} style={local.done} accessibilityRole="button">
              <Text style={local.doneText}>Xong</Text>
            </TouchableOpacity>
          )}
        </View>
      )}
    </View>
  );
}

const local = StyleSheet.create({
  row: { flexDirection: "row", alignItems: "center", justifyContent: "space-between" },
  value: { fontSize: 15, color: colors.ink },
  placeholder: { fontSize: 15, color: colors.muted },
  done: { alignSelf: "flex-end", paddingHorizontal: 16, paddingVertical: 8 },
  doneText: { fontSize: 15, fontWeight: "600", color: colors.brandDark },
});
