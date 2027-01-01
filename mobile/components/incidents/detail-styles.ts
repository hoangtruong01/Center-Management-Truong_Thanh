import { StyleSheet } from "react-native";
import { colors } from "@/lib/theme/colors";

export const styles = StyleSheet.create({
  modalContainer: {
    flex: 1,
    backgroundColor: colors.page,
  },
  modalHeader: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    paddingHorizontal: 16,
    paddingVertical: 12,
    backgroundColor: colors.white,
    borderBottomWidth: 1,
    borderBottomColor: colors.line,
  },
  closeBtn: {
    width: 40,
    height: 40,
    justifyContent: "center",
    alignItems: "center",
  },
  modalTitle: {
    fontSize: 17,
    fontWeight: "600",
    color: colors.ink,
  },
  modalContent: {
    flex: 1,
  },
  modalContentInner: {
    padding: 20,
  },
  detailStatusSection: {
    alignItems: "center",
    marginBottom: 20,
  },
  detailStatusBadge: {
    flexDirection: "row",
    alignItems: "center",
    paddingHorizontal: 16,
    paddingVertical: 8,
    borderRadius: 20,
    gap: 6,
  },
  detailStatusText: {
    fontSize: 14,
    fontWeight: "600",
  },
  detailInfoCard: {
    backgroundColor: colors.white,
    borderRadius: 16,
    padding: 16,
    marginBottom: 20,
    shadowColor: "#000",
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.05,
    shadowRadius: 8,
    elevation: 2,
  },
  detailInfoRow: {
    flexDirection: "row",
    alignItems: "center",
  },
  detailInfoIcon: {
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: colors.page,
    justifyContent: "center",
    alignItems: "center",
    marginRight: 12,
  },
  detailInfoContent: {
    flex: 1,
  },
  detailInfoLabel: {
    fontSize: 12,
    color: colors.muted,
    marginBottom: 2,
  },
  detailInfoValue: {
    fontSize: 15,
    fontWeight: "500",
    color: colors.ink,
  },
  detailDivider: {
    height: 1,
    backgroundColor: colors.page,
    marginVertical: 12,
  },
  detailSection: {
    marginBottom: 20,
  },
  detailSectionTitle: {
    fontSize: 15,
    fontWeight: "600",
    color: colors.ink,
    marginBottom: 12,
  },
  detailDescriptionCard: {
    backgroundColor: colors.white,
    borderRadius: 12,
    padding: 16,
    shadowColor: "#000",
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.05,
    shadowRadius: 4,
    elevation: 1,
  },
  detailDescription: {
    fontSize: 14,
    color: colors.muted,
    lineHeight: 22,
  },
  adminNoteCard: {
    flexDirection: "row",
    backgroundColor: colors.brandSoft,
    borderRadius: 12,
    padding: 16,
    gap: 12,
    alignItems: "flex-start",
  },
  adminNoteContent: {
    flex: 1,
    fontSize: 14,
    color: colors.brandDark,
    lineHeight: 22,
  },
  resolvedCard: {
    flexDirection: "row",
    backgroundColor: colors.greenSoft,
    borderRadius: 12,
    padding: 16,
    gap: 12,
    alignItems: "center",
  },
  resolvedContent: {
    flex: 1,
  },
  resolvedText: {
    fontSize: 14,
    color: colors.green,
    fontWeight: "500",
  },
  resolvedBy: {
    fontSize: 13,
    color: colors.green,
    marginTop: 2,
  },

});
