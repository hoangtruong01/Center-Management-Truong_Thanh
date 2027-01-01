import { StyleSheet } from "react-native";
import { colors, dark } from "@/lib/theme/colors";

export const styles = StyleSheet.create({
  textDark: {
    color: dark.text,
  },
  textMuted: {
    color: colors.muted,
  },
  modalOverlay: {
    flex: 1,
    backgroundColor: "rgba(0,0,0,0.5)",
    justifyContent: "flex-end",
  },
  modalContent: {
    backgroundColor: colors.white,
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    maxHeight: "90%",
  },
  modalContentDark: {
    backgroundColor: dark.card,
  },
  modalHeader: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    padding: 16,
    borderBottomWidth: 1,
    borderBottomColor: colors.line,
  },
  modalTitle: {
    fontSize: 18,
    fontWeight: "600",
    color: colors.ink,
  },
  modalBody: {
    padding: 16,
  },
  evaluatingTeacher: {
    fontSize: 14,
    color: colors.muted,
    marginBottom: 16,
  },
  bold: {
    fontWeight: "600",
    color: colors.ink,
  },
  privacyNotice: {
    flexDirection: "row",
    alignItems: "center",
    backgroundColor: colors.brandSoft,
    padding: 12,
    borderRadius: 8,
    marginBottom: 20,
    gap: 8,
  },
  privacyText: {
    fontSize: 14,
    color: colors.brandDark,
  },
  criteriaInput: {
    marginBottom: 16,
  },
  criteriaInputLabel: {
    fontSize: 14,
    fontWeight: "500",
    color: colors.ink,
    marginBottom: 8,
  },
  averageContainer: {
    flexDirection: "row",
    justifyContent: "center",
    alignItems: "center",
    backgroundColor: colors.amberSoft,
    padding: 12,
    borderRadius: 8,
    marginBottom: 16,
    gap: 8,
  },
  averageLabel: {
    fontSize: 14,
    color: colors.amber,
  },
  averageValue: {
    fontSize: 18,
    fontWeight: "bold",
    color: colors.amber,
  },
  commentLabel: {
    fontSize: 14,
    fontWeight: "500",
    color: colors.ink,
    marginBottom: 8,
  },
  commentInput: {
    borderWidth: 1,
    borderColor: colors.line,
    borderRadius: 8,
    padding: 12,
    fontSize: 14,
    minHeight: 100,
    textAlignVertical: "top",
    color: colors.ink,
  },
  inputDark: {
    borderColor: colors.gray,
    backgroundColor: dark.card,
    color: dark.text,
  },
  charCount: {
    fontSize: 12,
    color: colors.muted,
    textAlign: "right",
    marginTop: 4,
    marginBottom: 16,
  },
  submitButton: {
    backgroundColor: colors.brand,
    padding: 16,
    borderRadius: 12,
    alignItems: "center",
    marginBottom: 32,
  },
  submitButtonDisabled: {
    backgroundColor: colors.muted,
  },
  submitButtonText: {
    color: colors.white,
    fontSize: 16,
    fontWeight: "600",
  },

});
