import { StyleSheet } from "react-native";
import { colors } from "@/lib/theme/colors";

export const styles = StyleSheet.create({
  formGroup: {
    marginBottom: 20,
  },
  formLabel: {
    fontSize: 14,
    fontWeight: "600",
    color: colors.ink,
    marginBottom: 8,
  },
  formLabelRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    marginBottom: 8,
  },
  addScheduleBtn: {
    padding: 4,
  },
  scheduleFormItem: {
    backgroundColor: colors.page,
    borderRadius: 12,
    padding: 12,
    marginBottom: 12,
  },
  scheduleFormRow: {
    flexDirection: "row",
    alignItems: "flex-end",
    gap: 12,
    marginBottom: 12,
  },
  scheduleFormField: {
    flex: 1,
  },
  scheduleFormLabel: {
    fontSize: 12,
    color: colors.muted,
    marginBottom: 6,
  },
  dayPickerRow: {
    flexDirection: "row",
    gap: 4,
  },
  dayPickerItem: {
    width: 36,
    height: 36,
    borderRadius: 8,
    backgroundColor: colors.white,
    justifyContent: "center",
    alignItems: "center",
    borderWidth: 1,
    borderColor: colors.line,
  },
  dayPickerItemActive: {
    backgroundColor: colors.brand,
    borderColor: colors.brand,
  },
  dayPickerText: {
    fontSize: 12,
    fontWeight: "600",
    color: colors.muted,
  },
  dayPickerTextActive: {
    color: colors.white,
  },
  timeInput: {
    backgroundColor: colors.white,
    borderWidth: 1,
    borderColor: colors.line,
    borderRadius: 8,
    paddingHorizontal: 12,
    paddingVertical: 10,
    fontSize: 14,
    color: colors.ink,
    textAlign: "center",
  },
  removeScheduleBtn: {
    width: 40,
    height: 40,
    borderRadius: 8,
    backgroundColor: colors.redSoft,
    justifyContent: "center",
    alignItems: "center",
  },
});
