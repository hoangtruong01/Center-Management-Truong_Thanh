import { Dimensions, StyleSheet } from "react-native";
import { colors } from "@/lib/theme/colors";

const { width } = Dimensions.get("window");

export const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: colors.page,
  },
  scrollView: {
    flex: 1,
  },
  scrollContent: {
    paddingBottom: 32,
  },
  loadingContainer: {
    alignItems: "center",
    justifyContent: "center",
    paddingVertical: 60,
  },
  loadingText: {
    marginTop: 16,
    fontSize: 16,
    color: colors.muted,
  },
  emptyContainer: {
    alignItems: "center",
    justifyContent: "center",
    paddingVertical: 60,
    backgroundColor: colors.white,
    borderRadius: 16,
  },
  emptyText: {
    marginTop: 16,
    fontSize: 16,
    color: colors.muted,
    fontWeight: "600",
  },
  emptySubtext: {
    marginTop: 8,
    fontSize: 13,
    color: colors.line,
  },
  header: {
    paddingTop: 16,
    paddingBottom: 20,
    paddingHorizontal: 20,
    borderBottomLeftRadius: 24,
    borderBottomRightRadius: 24,
  },
  headerContent: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
  },
  headerInfo: {
    flex: 1,
  },
  headerValue: {
    fontSize: 24,
    fontWeight: "700",
    color: colors.white,
  },
  headerSubtitle: {
    fontSize: 14,
    color: colors.white,
    marginTop: 4,
  },
  section: {
    marginTop: 24,
    paddingHorizontal: 16,
  },
  sectionTitle: {
    fontSize: 18,
    fontWeight: "700",
    color: colors.ink,
    marginBottom: 12,
  },
  categoryContainer: {
    paddingHorizontal: 0,
    gap: 12,
  },
  categoryCard: {
    backgroundColor: colors.white,
    borderRadius: 16,
    padding: 16,
    width: 140,
    alignItems: "center",
    marginRight: 12,
    shadowColor: "#000",
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.05,
    shadowRadius: 8,
    elevation: 2,
  },
  categoryCardActive: {
    borderWidth: 2,
    borderColor: colors.brand,
  },
  categoryIcon: {
    width: 44,
    height: 44,
    borderRadius: 22,
    justifyContent: "center",
    alignItems: "center",
    marginBottom: 8,
  },
  categoryLabel: {
    fontSize: 14,
    fontWeight: "600",
    color: colors.ink,
    textAlign: "center",
  },
  categoryLabelActive: {
    color: colors.brandDark,
  },
  categoryDesc: {
    fontSize: 11,
    color: colors.muted,
    textAlign: "center",
    marginTop: 4,
  },
  podiumContainer: {
    flexDirection: "row",
    justifyContent: "center",
    alignItems: "flex-end",
    paddingTop: 20,
    paddingBottom: 10,
    backgroundColor: colors.white,
    borderRadius: 16,
    marginTop: 8,
  },
  podiumItem: {
    alignItems: "center",
    width: (width - 64) / 3,
  },
  podiumItemFirst: {
    marginBottom: 20,
  },
  crownIcon: {
    marginBottom: 4,
  },
  podiumAvatarContainer: {
    position: "relative",
    alignItems: "center",
  },
  podiumAvatarCircle: {
    width: 56,
    height: 56,
    borderRadius: 28,
    backgroundColor: colors.page,
    justifyContent: "center",
    alignItems: "center",
    borderWidth: 3,
  },
  podiumAvatarCircleFirst: {
    width: 72,
    height: 72,
    borderRadius: 36,
  },
  podiumAvatarText: {
    fontSize: 20,
    fontWeight: "bold",
    color: colors.muted,
  },
  podiumAvatarTextFirst: {
    fontSize: 26,
    fontWeight: "bold",
    color: colors.muted,
  },
  podiumRankBadge: {
    position: "absolute",
    bottom: -4,
    right: -4,
    width: 20,
    height: 20,
    borderRadius: 10,
    justifyContent: "center",
    alignItems: "center",
  },
  podiumRankText: {
    fontSize: 12,
    fontWeight: "700",
    color: colors.white,
  },
  podiumName: {
    fontSize: 12,
    fontWeight: "600",
    color: colors.ink,
    marginTop: 8,
    maxWidth: 80,
    textAlign: "center",
  },
  podiumNameFirst: {
    fontSize: 14,
    fontWeight: "700",
    color: colors.ink,
    marginTop: 8,
    maxWidth: 100,
    textAlign: "center",
  },
  podiumMetric: {
    fontSize: 16,
    fontWeight: "700",
    color: colors.amber,
    marginTop: 4,
  },
  podiumMetricFirst: {
    fontSize: 20,
    fontWeight: "800",
    color: colors.amber,
    marginTop: 4,
  },
  podiumBase: {
    width: "80%",
    borderRadius: 8,
    marginTop: 8,
  },
  podiumBase1: {
    height: 60,
  },
  podiumBase2: {
    height: 40,
  },
  podiumBase3: {
    height: 30,
  },
  rankingList: {
    backgroundColor: colors.white,
    borderRadius: 16,
    overflow: "hidden",
    shadowColor: "#000",
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.05,
    shadowRadius: 8,
    elevation: 2,
  },
  rankingItem: {
    flexDirection: "row",
    alignItems: "center",
    padding: 14,
    borderBottomWidth: 1,
    borderBottomColor: colors.line,
  },
  rankBadge: {
    width: 32,
    alignItems: "center",
  },
  rankBadgeText: {
    fontSize: 16,
  },
  rankMedalText: {
    fontSize: 16,
    fontWeight: "700",
    color: colors.ink,
  },
  rankAvatarContainer: {
    marginRight: 12,
  },
  rankAvatarCircle: {
    width: 40,
    height: 40,
    borderRadius: 20,
    justifyContent: "center",
    alignItems: "center",
  },
  rankAvatarText: {
    fontSize: 16,
    fontWeight: "bold",
  },
  rankInfo: {
    flex: 1,
  },
  rankName: {
    fontSize: 15,
    fontWeight: "600",
    color: colors.ink,
  },
  rankClass: {
    fontSize: 12,
    color: colors.muted,
    marginTop: 2,
  },
  rankMetricContainer: {
    alignItems: "flex-end",
  },
  rankMetric: {
    fontSize: 18,
    fontWeight: "700",
  },
  rankDetail: {
    fontSize: 11,
    color: colors.muted,
    marginTop: 2,
  },
  statsGrid: {
    flexDirection: "row",
    flexWrap: "wrap",
    marginHorizontal: -6,
  },
  statCard: {
    width: (width - 44) / 2,
    marginHorizontal: 6,
    marginBottom: 12,
    borderRadius: 16,
    backgroundColor: colors.white,
    shadowColor: "#000",
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.1,
    shadowRadius: 8,
    elevation: 3,
  },
  statCardBody: {
    padding: 16,
    alignItems: "center",
  },
  statValue: {
    fontSize: 28,
    fontWeight: "800",
    color: colors.ink,
    marginTop: 8,
  },
  statLabel: {
    fontSize: 14,
    fontWeight: "600",
    color: colors.muted,
    marginTop: 4,
  },
});
