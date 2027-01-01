import { StyleSheet } from "react-native";
import { colors } from "@/lib/theme/colors";

export const styles = StyleSheet.create({
  detailHeader: {
    alignItems: "center",
    marginBottom: 24,
  },
  detailHeaderIconBg: {
    marginBottom: 16,
  },
  detailClassName: {
    fontSize: 22,
    fontWeight: "700",
    color: colors.ink,
    textAlign: "center",
    marginBottom: 8,
  },
  detailSubjectBadge: {
    paddingHorizontal: 16,
    paddingVertical: 6,
    borderRadius: 20,
    marginBottom: 12,
  },
  detailSubjectText: {
    fontSize: 14,
    fontWeight: "600",
  },
  detailStatusBadge: {
    flexDirection: "row",
    alignItems: "center",
    paddingHorizontal: 16,
    paddingVertical: 8,
    borderRadius: 20,
  },
  detailStatusDot: {
    width: 8,
    height: 8,
    borderRadius: 4,
    marginRight: 8,
  },
  detailStatusText: {
    fontSize: 14,
    fontWeight: "600",
  },
  infoGrid: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 10,
    marginBottom: 24,
  },
  infoCard: {
    width: "48%",
    backgroundColor: colors.white,
    borderRadius: 14,
    padding: 14,
    borderWidth: 1,
    borderColor: colors.line,
  },
  infoLabel: {
    fontSize: 12,
    color: colors.muted,
    marginTop: 8,
    marginBottom: 4,
  },
  infoValue: {
    fontSize: 15,
    fontWeight: "600",
    color: colors.ink,
  },
  scheduleSection: {
    marginBottom: 24,
  },
  sectionLabel: {
    fontSize: 16,
    fontWeight: "600",
    color: colors.ink,
    marginBottom: 12,
  },
  scheduleItem: {
    flexDirection: "row",
    alignItems: "center",
    backgroundColor: colors.brandSoft,
    borderRadius: 12,
    padding: 12,
    marginBottom: 8,
  },
  scheduleDayBadge: {
    width: 40,
    height: 40,
    borderRadius: 12,
    backgroundColor: colors.brand,
    justifyContent: "center",
    alignItems: "center",
    marginRight: 12,
  },
  scheduleDayText: {
    fontSize: 14,
    fontWeight: "700",
    color: colors.white,
  },
  scheduleInfo: {
    flex: 1,
  },
  scheduleDay: {
    fontSize: 15,
    fontWeight: "600",
    color: colors.ink,
    marginBottom: 2,
  },
  scheduleTimeRow: {
    flexDirection: "row",
    flexWrap: "wrap",
    columnGap: 12,
  },
  scheduleTime: {
    fontSize: 13,
    color: colors.muted,
  },
  descriptionSection: {
    marginBottom: 24,
  },
  descriptionText: {
    fontSize: 14,
    color: colors.muted,
    lineHeight: 22,
    backgroundColor: colors.page,
    padding: 16,
    borderRadius: 12,
  },
  studentsButton: {
    marginBottom: 16,
    backgroundColor: colors.brandSoft,
    borderRadius: 14,
    paddingHorizontal: 16,
    paddingVertical: 14,
    flexDirection: "row",
    alignItems: "center",
    borderWidth: 1,
    borderColor: colors.brandSoft,
  },
  studentsButtonText: {
    flex: 1,
    marginLeft: 12,
  },
  studentsButtonTitle: {
    fontSize: 15,
    fontWeight: "600",
    color: colors.brandDark,
  },
  studentsButtonSub: {
    fontSize: 13,
    color: colors.muted,
    marginTop: 2,
  },
});
