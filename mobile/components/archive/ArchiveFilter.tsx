import { StyleSheet, Text, TouchableOpacity, View } from "react-native";
import { useArchivedSessionsStore } from "@/lib/archive/archived-sessions";
import { colors } from "@/lib/theme/colors";

/** "Đang hoạt động" / "Đã lưu trữ (n)" at the top of the admin's timetable. */
export default function ArchiveFilter({
  archived,
  onChange,
}: {
  archived: boolean;
  onChange: (archived: boolean) => void;
}) {
  const count = useArchivedSessionsStore((s) => s.items?.length);
  const options = [
    { value: false, label: "Đang hoạt động" },
    { value: true, label: count === undefined ? "Đã lưu trữ" : `Đã lưu trữ (${count})` },
  ];
  return (
    <View style={styles.row}>
      {options.map(({ value, label }) => {
        const selected = archived === value;
        return (
          <TouchableOpacity
            key={label}
            style={[styles.option, selected && styles.selected]}
            onPress={() => onChange(value)}
            accessibilityRole="button"
            accessibilityState={{ selected }}
          >
            <Text style={[styles.label, selected && styles.selectedLabel]} numberOfLines={1}>
              {label}
            </Text>
          </TouchableOpacity>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: "row", gap: 8, marginBottom: 10 },
  option: {
    flex: 1,
    minHeight: 44,
    paddingHorizontal: 12,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: colors.line,
    backgroundColor: colors.white,
    alignItems: "center",
    justifyContent: "center",
  },
  selected: { borderColor: colors.brand, backgroundColor: colors.brandSoft },
  label: { fontSize: 14, fontWeight: "600", color: colors.muted },
  selectedLabel: { color: colors.brandDark },
});
