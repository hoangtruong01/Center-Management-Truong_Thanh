import { StyleSheet } from "react-native";
import { colors, dark } from "@/lib/theme/colors";

export const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: colors.page,
  },
  containerDark: {
    backgroundColor: dark.page,
  },
  header: {
    padding: 24,
    paddingTop: 48,
    alignItems: "center",
  },
  headerTitle: {
    fontSize: 24,
    fontWeight: "bold",
    color: colors.white,
    marginTop: 12,
  },
  headerSubtitle: {
    fontSize: 14,
    color: colors.white,
    marginTop: 4,
  },
  loader: {
    marginTop: 48,
  },
  emptyState: {
    alignItems: "center",
    padding: 48,
  },
  emptyText: {
    fontSize: 18,
    fontWeight: "600",
    color: colors.ink,
    marginTop: 16,
  },
  emptySubtext: {
    fontSize: 14,
    color: colors.muted,
    textAlign: "center",
    marginTop: 8,
  },
  listContainer: {
    padding: 16,
  },
  pendingCount: {
    fontSize: 14,
    color: colors.muted,
    marginBottom: 16,
  },
  teacherCard: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    backgroundColor: colors.white,
    padding: 16,
    borderRadius: 12,
    marginBottom: 12,
    shadowColor: "#000",
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.05,
    shadowRadius: 4,
    elevation: 2,
  },
  cardDark: {
    backgroundColor: dark.card,
  },
  teacherInfo: {
    flex: 1,
    flexDirection: "row",
    alignItems: "center",
  },
  avatar: {
    width: 48,
    height: 48,
    borderRadius: 24,
    backgroundColor: colors.brandSoft,
    alignItems: "center",
    justifyContent: "center",
  },
  teacherDetails: {
    flex: 1,
    marginLeft: 12,
  },
  teacherName: {
    fontSize: 16,
    fontWeight: "600",
    color: colors.ink,
  },
  className: {
    fontSize: 14,
    color: colors.muted,
    marginTop: 2,
  },
  textDark: {
    color: dark.text,
  },
  textMuted: {
    color: colors.muted,
  },
  starContainer: {
    flexDirection: "row",
    gap: 4,
  },
  sectionTitle: {
    fontSize: 16,
    fontWeight: "600",
    color: colors.ink,
    marginBottom: 12,
  },
  feedbacksSection: {
    backgroundColor: colors.white,
    margin: 16,
    marginTop: 0,
    padding: 16,
    borderRadius: 16,
  },
  feedbackCard: {
    padding: 12,
    backgroundColor: colors.page,
    borderRadius: 8,
    marginBottom: 8,
  },
  feedbackCardDark: {
    backgroundColor: dark.card,
  },
  feedbackHeader: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    marginBottom: 4,
  },
  feedbackDate: {
    fontSize: 12,
    color: colors.muted,
  },
  feedbackComment: {
    fontSize: 14,
    color: colors.muted,
    fontStyle: "italic",
  },
  overviewCard: {
    backgroundColor: colors.white,
    margin: 16,
    borderRadius: 16,
    padding: 20,
    shadowColor: "#000",
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.05,
    shadowRadius: 8,
    elevation: 2,
  },
  overviewRatingSection: {
    alignItems: "center",
    marginBottom: 24,
  },
  bigRating: {
    fontSize: 56,
    fontWeight: "bold",
  },
  ratingBadge: {
    marginTop: 10,
    paddingHorizontal: 16,
    paddingVertical: 6,
    borderRadius: 16,
  },
  ratingBadgeText: {
    fontSize: 14,
    fontWeight: "600",
  },
  totalFeedbackText: {
    fontSize: 13,
    color: colors.muted,
    marginTop: 8,
  },
  criteriaProgressSection: {
    borderTopWidth: 1,
    borderTopColor: colors.line,
    paddingTop: 16,
  },
  criteriaProgressHeader: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    marginBottom: 16,
  },
  criteriaProgressTitle: {
    fontSize: 15,
    fontWeight: "600",
    color: colors.ink,
  },
  criteriaProgressRow: {
    marginBottom: 14,
  },
  criteriaProgressLabelRow: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    marginBottom: 6,
  },
  criteriaProgressLabel: {
    fontSize: 13,
    color: colors.muted,
  },
  criteriaProgressValue: {
    fontSize: 13,
    fontWeight: "600",
    color: colors.ink,
  },
  progressBarBg: {
    height: 8,
    backgroundColor: colors.page,
    borderRadius: 4,
    overflow: "hidden",
  },
  progressBarFill: {
    height: 8,
    borderRadius: 4,
  },
  quickStatsGrid: {
    flexDirection: "row",
    flexWrap: "wrap",
    paddingHorizontal: 12,
    gap: 8,
    marginBottom: 8,
  },
  quickStatCard: {
    backgroundColor: colors.white,
    borderRadius: 14,
    padding: 16,
    alignItems: "center",
    width: "48%",
    flexGrow: 1,
    shadowColor: "#000",
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.04,
    shadowRadius: 4,
    elevation: 1,
  },
  quickStatValue: {
    fontSize: 24,
    fontWeight: "bold",
    color: colors.ink,
    marginTop: 8,
  },
  quickStatLabel: {
    fontSize: 12,
    color: colors.muted,
    marginTop: 4,
    textAlign: "center",
  },
  feedbacksSectionHeader: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    marginBottom: 16,
  },
  noCommentsState: {
    alignItems: "center",
    paddingVertical: 32,
  },
  noCommentsText: {
    fontSize: 14,
    color: colors.muted,
    marginTop: 8,
  },
  classNameBadge: {
    backgroundColor: colors.page,
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: 6,
    borderWidth: 1,
    borderColor: colors.line,
  },
  classNameBadgeText: {
    fontSize: 11,
    color: colors.muted,
  },
  feedbackHeaderLeft: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
  },
});
