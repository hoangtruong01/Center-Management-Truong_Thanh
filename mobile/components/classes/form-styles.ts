import { StyleSheet } from "react-native";
import { colors } from "@/lib/theme/colors";

export const styles = StyleSheet.create({
  editForm: {
    paddingBottom: 32,
  },
  formGroup: {
    marginBottom: 20,
  },
  formLabel: {
    fontSize: 14,
    fontWeight: "600",
    color: colors.ink,
    marginBottom: 8,
  },
  formNote: {
    fontSize: 13,
    lineHeight: 18,
    color: colors.muted,
    marginTop: 8,
  },
  formInput: {
    backgroundColor: colors.page,
    borderWidth: 1,
    borderColor: colors.line,
    borderRadius: 12,
    paddingHorizontal: 16,
    paddingVertical: 14,
    fontSize: 16,
    color: colors.ink,
  },
  formTextarea: {
    height: 100,
    textAlignVertical: "top",
  },
  saveButton: {
    marginTop: 12,
    borderRadius: 12,
    overflow: "hidden",
  },
  saveButtonGradient: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    paddingVertical: 16,
    gap: 8,
  },
  saveButtonText: {
    fontSize: 16,
    fontWeight: "600",
    color: colors.white,
  },
  formPicker: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    backgroundColor: colors.page,
    borderWidth: 1,
    borderColor: colors.line,
    borderRadius: 12,
    paddingHorizontal: 16,
    paddingVertical: 14,
  },
  formPickerText: {
    fontSize: 16,
    color: colors.ink,
  },
  formPickerPlaceholder: {
    fontSize: 16,
    color: colors.muted,
  },
  formPickerActive: {
    borderColor: colors.brand,
    backgroundColor: colors.brandSoft,
  },
  inlineDropdown: {
    marginTop: 4,
    backgroundColor: colors.white,
    borderWidth: 1,
    borderColor: colors.brand,
    borderRadius: 12,
    maxHeight: 220,
  },
  inlineDropdownItem: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: 16,
    paddingVertical: 12,
    borderBottomWidth: 1,
    borderBottomColor: colors.line,
  },
  inlineDropdownItemActive: {
    backgroundColor: colors.brandSoft,
  },
  inlineDropdownText: {
    fontSize: 15,
    color: colors.ink,
  },
  inlineDropdownTextActive: {
    color: colors.brandDark,
    fontWeight: "600",
  },
  inlineDropdownSubtext: {
    fontSize: 12,
    color: colors.muted,
    marginTop: 2,
  },
  inlineDropdownEmpty: {
    padding: 16,
    textAlign: "center",
    color: colors.muted,
    fontSize: 14,
  },
});
