import { StyleSheet } from "react-native";
import { colors } from "@/lib/theme/colors";

export const styles = StyleSheet.create({
  classCard: {
    backgroundColor: colors.white,
    borderRadius: 20,
    padding: 18,
    marginBottom: 14,
    shadowColor: "#000",
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.06,
    shadowRadius: 10,
    elevation: 3,
  },
  classHeader: {
    flexDirection: "row",
    alignItems: "center",
    marginBottom: 14,
  },
  subjectIcon: {
    marginRight: 14,
  },
  classMainInfo: {
    flex: 1,
  },
  className: {
    fontSize: 17,
    fontWeight: "700",
    color: colors.ink,
    marginBottom: 3,
  },
  classSubject: {
    fontSize: 14,
    color: colors.muted,
  },
  statusBadge: {
    flexDirection: "row",
    alignItems: "center",
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 20,
  },
  activeBadge: {
    backgroundColor: colors.greenSoft,
  },
  inactiveBadge: {
    backgroundColor: colors.graySoft,
  },
  statusDot: {
    width: 6,
    height: 6,
    borderRadius: 3,
    marginRight: 6,
  },
  activeDot: {
    backgroundColor: colors.green,
  },
  inactiveDot: {
    backgroundColor: colors.muted,
  },
  statusText: {
    fontSize: 12,
    fontWeight: "600",
  },
  activeText: {
    color: colors.green,
  },
  inactiveText: {
    color: colors.muted,
  },
  classDetails: {
    backgroundColor: colors.page,
    borderRadius: 14,
    padding: 14,
    marginBottom: 14,
  },
  detailRow: {
    flexDirection: "row",
    alignItems: "center",
    marginBottom: 10,
  },
  detailIconBg: {
    width: 28,
    height: 28,
    borderRadius: 8,
    backgroundColor: colors.white,
    justifyContent: "center",
    alignItems: "center",
    marginRight: 10,
  },
  detailText: {
    fontSize: 14,
    color: colors.muted,
    flex: 1,
  },
  progressBarBg: {
    width: 60,
    height: 6,
    backgroundColor: colors.line,
    borderRadius: 3,
    overflow: "hidden",
  },
  progressBar: {
    height: "100%",
    backgroundColor: colors.brand,
    borderRadius: 3,
  },
  classFooter: {
    flexDirection: "row",
    alignItems: "center",
    paddingTop: 14,
    borderTopWidth: 1,
    borderTopColor: colors.line,
  },
  actionButton: {
    flex: 1,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    minHeight: 44,
    gap: 8,
  },
  actionDivider: {
    width: 1,
    height: 24,
    backgroundColor: colors.line,
  },
  actionText: {
    fontSize: 14,
    fontWeight: "600",
    color: colors.brandDark,
  },
});
