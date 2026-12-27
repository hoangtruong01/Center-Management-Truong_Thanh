import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  TouchableOpacity,
  ActivityIndicator,
  RefreshControl,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { Ionicons } from "@expo/vector-icons";
import { IconText } from "@/components/ui/IconText";
import { colors } from "@/lib/theme/colors";
import { DASH } from "@/lib/format/date";
import { goBack } from "@/lib/navigation/go-back";
import { fixedOrDash } from "@/lib/format/numbers";
import { useState, useEffect, useCallback } from "react";
import {
  useAuthStore,
  useLeaderboardStore,
  isOwnRow,
  leaderboardRowKey,
  rankTotal,
} from "@/lib/stores";

const leaderboardTypes = [
  { id: "score", label: "Top điểm", icon: "stats-chart" },
  { id: "attendance", label: "Chuyên cần", icon: "calendar" },
] as const;

type LeaderboardType = "score" | "attendance";

export default function LeaderboardScreen() {
  const [activeTab, setActiveTab] = useState<LeaderboardType>("score");
  const [refreshing, setRefreshing] = useState(false);

  const { user } = useAuthStore();
  const {
    leaderboard,
    myRank,
    loading,
    error,
    fetchLeaderboard,
    fetchTeacherLeaderboard,
    fetchMyRank,
  } = useLeaderboardStore();

  const role = user?.role;
  // Non-admins are always limited to their own branch by the server (another
  // branchId → 403); an account without a branch gets an empty board.
  const noBranch = role !== "teacher" && role !== "admin" && !user?.branchId;
  const ownLabel = role === "parent" ? "Con bạn" : "Bạn";

  const load = useCallback(async () => {
    if (role === "teacher") {
      await fetchTeacherLeaderboard({ limit: 20 });
    } else {
      const params: { branchId?: string; limit: number } = { limit: 20 };
      if (role === "admin" && user?.branchId) params.branchId = user.branchId;
      await fetchLeaderboard(params);
    }
    if (role === "student") {
      await fetchMyRank();
    }
  }, [fetchLeaderboard, fetchTeacherLeaderboard, fetchMyRank, role, user?.branchId]);

  // Fetch leaderboard data on mount
  useEffect(() => {
    load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Pull to refresh
  const onRefresh = useCallback(async () => {
    setRefreshing(true);
    await load();
    setRefreshing(false);
  }, [load]);

  // Get current leaderboard data based on active tab
  const currentScoreData = leaderboard?.score || [];
  const currentAttendanceData = leaderboard?.attendance || [];

  // Find current user's rank
  const getMyRankForTab = () => {
    if (!myRank) return null;
    if (activeTab === "score") {
      return leaderboard?.ownUnscored ? null : myRank.scoreRank;
    }
    return myRank.attendanceRank;
  };

  const myCurrentRank = getMyRankForTab();

  // Render loading state
  if (loading && !leaderboard) {
    return (
      <SafeAreaView style={styles.container} edges={["top", "left", "right"]}>
        <View style={styles.header}>
          <TouchableOpacity
            onPress={() => goBack()}
            style={styles.backButton}
            accessibilityRole="button"
            accessibilityLabel="Quay lại"
          >
            <Ionicons name="arrow-back" size={24} color="#1F2937" />
          </TouchableOpacity>
          <Text style={styles.headerTitle}>Bảng xếp hạng</Text>
          <View style={{ width: 40 }} />
        </View>
        <View style={styles.loadingContainer}>
          <ActivityIndicator size="large" color="#3B82F6" />
          <Text style={styles.loadingText}>Đang tải bảng xếp hạng...</Text>
        </View>
      </SafeAreaView>
    );
  }

  // Podium: the size and the place follow the order of the rows; the number,
  // the cup and the colours follow the server's rank (equal results share one).
  // Render score item for podium
  const renderScorePodiumItem = (
    item: (typeof currentScoreData)[0],
    place: 1 | 2 | 3,
  ) => {
    const isFirst = place === 1;
    const { rank } = item;
    const avatarSize = isFirst ? 80 : 64;
    const borderColor =
      rank === 1 ? "#F59E0B" : rank === 2 ? "#E5E7EB" : "#FEE2E2";
    const badgeColor =
      rank === 1 ? "#F59E0B" : rank === 2 ? "#E5E7EB" : "#FCA5A5";

    return (
      <View
        style={[
          styles.podiumItem,
          !isFirst && { marginTop: 40 },
          isFirst && { zIndex: 10 },
        ]}
      >
        <View style={styles.podiumAvatarContainer}>
          <View
            style={[
              styles.podiumAvatar,
              { borderColor, width: avatarSize, height: avatarSize },
            ]}
          >
            <Text style={[styles.avatarText, isFirst && { fontSize: 24 }]}>
              {item.studentName?.charAt(0) || "?"}
            </Text>
          </View>
          <View style={[styles.rankBadge, { backgroundColor: badgeColor }]}>
            {rank === 1 ? (
              <Ionicons name="trophy" size={14} color="#FFFFFF" />
            ) : (
              <Text
                style={[
                  styles.rankText,
                  rank === 3 && { color: "#7F1D1D" },
                ]}
              >
                {rank}
              </Text>
            )}
          </View>
        </View>
        <Text
          style={[
            styles.podiumName,
            isFirst && { fontWeight: "bold", fontSize: 16 },
          ]}
          numberOfLines={1}
        >
          {item.studentName}
        </Text>
        <Text
          style={[
            styles.podiumScore,
            isFirst && { fontSize: 18 },
            rank === 1 && { color: "#D97706" },
          ]}
        >
          {fixedOrDash(item.averageScore, 1)} điểm
        </Text>
        {typeof item.totalGrades === "number" && (
          <Text style={styles.podiumDetail}>{item.totalGrades} bài KT</Text>
        )}
        {isOwnRow(item, user?._id) && (
          <Text style={styles.ownTag}>{ownLabel}</Text>
        )}
      </View>
    );
  };

  // Render attendance item for podium
  const renderAttendancePodiumItem = (
    item: (typeof currentAttendanceData)[0],
    place: 1 | 2 | 3,
  ) => {
    const isFirst = place === 1;
    const { rank } = item;
    const avatarSize = isFirst ? 80 : 64;
    const borderColor =
      rank === 1 ? "#10B981" : rank === 2 ? "#E5E7EB" : "#FEE2E2";
    const badgeColor =
      rank === 1 ? "#10B981" : rank === 2 ? "#E5E7EB" : "#FCA5A5";

    return (
      <View
        style={[
          styles.podiumItem,
          !isFirst && { marginTop: 40 },
          isFirst && { zIndex: 10 },
        ]}
      >
        <View style={styles.podiumAvatarContainer}>
          <View
            style={[
              styles.podiumAvatar,
              { borderColor, width: avatarSize, height: avatarSize },
            ]}
          >
            <Text style={[styles.avatarText, isFirst && { fontSize: 24 }]}>
              {item.studentName?.charAt(0) || "?"}
            </Text>
          </View>
          <View style={[styles.rankBadge, { backgroundColor: badgeColor }]}>
            {rank === 1 ? (
              <Ionicons name="trophy" size={14} color="#FFFFFF" />
            ) : (
              <Text
                style={[
                  styles.rankText,
                  rank === 3 && { color: "#7F1D1D" },
                ]}
              >
                {rank}
              </Text>
            )}
          </View>
        </View>
        <Text
          style={[
            styles.podiumName,
            isFirst && { fontWeight: "bold", fontSize: 16 },
          ]}
          numberOfLines={1}
        >
          {item.studentName}
        </Text>
        <Text
          style={[
            styles.podiumScore,
            { color: "#10B981" },
            isFirst && { fontSize: 18 },
          ]}
        >
          {fixedOrDash(item.attendanceRate, 1)}%
        </Text>
        {typeof item.presentCount === "number" &&
          typeof item.totalSessions === "number" && (
            <Text style={styles.podiumDetail}>
              {item.presentCount}/{item.totalSessions} buổi
            </Text>
          )}
        {isOwnRow(item, user?._id) && (
          <Text style={styles.ownTag}>{ownLabel}</Text>
        )}
      </View>
    );
  };

  return (
    <SafeAreaView style={styles.container} edges={["top", "left", "right"]}>
      <View style={styles.header}>
        <TouchableOpacity
          onPress={() => goBack()}
          style={styles.backButton}
          accessibilityRole="button"
          accessibilityLabel="Quay lại"
        >
          <Ionicons name="arrow-back" size={24} color="#1F2937" />
        </TouchableOpacity>
        <IconText icon="trophy" size={22} color={colors.sun} style={styles.headerTitle}>
          Bảng xếp hạng
        </IconText>
        <View style={{ width: 40 }} />
      </View>

      {/* Tabs */}
      <View style={styles.tabContainer}>
        {leaderboardTypes.map((tab) => (
          <TouchableOpacity
            key={tab.id}
            style={[
              styles.tabButton,
              activeTab === tab.id && styles.tabButtonActive,
            ]}
            onPress={() => setActiveTab(tab.id)}
          >
            <IconText
              icon={tab.icon}
              style={[
                styles.tabText,
                activeTab === tab.id && styles.tabTextActive,
              ]}
            >
              {tab.label}
            </IconText>
          </TouchableOpacity>
        ))}
      </View>

      <ScrollView
        style={styles.content}
        showsVerticalScrollIndicator={false}
        contentContainerStyle={{ paddingBottom: 100 }}
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={onRefresh}
            colors={["#3B82F6"]}
          />
        }
      >
        {/* Summary Stats Banner */}
        {leaderboard?.summary && (
          <View style={styles.summaryBanner}>
            <View style={styles.summaryItem}>
              <Ionicons name="people" size={20} color="#3B82F6" />
              <Text style={styles.summaryValue}>
                {leaderboard.summary.totalStudents ?? DASH}
              </Text>
              <Text style={styles.summaryLabel}>Học sinh</Text>
            </View>
            <View style={styles.summaryDivider} />
            <View style={styles.summaryItem}>
              <Ionicons name="school" size={20} color="#F59E0B" />
              <Text style={styles.summaryValue}>
                {fixedOrDash(leaderboard.summary.averageScore, 1)}
              </Text>
              <Text style={styles.summaryLabel}>TB điểm</Text>
            </View>
            <View style={styles.summaryDivider} />
            <View style={styles.summaryItem}>
              <Ionicons name="calendar" size={20} color="#10B981" />
              <Text style={styles.summaryValue}>
                {typeof leaderboard.summary.averageAttendanceRate === "number"
                  ? `${leaderboard.summary.averageAttendanceRate.toFixed(0)}%`
                  : DASH}
              </Text>
              <Text style={styles.summaryLabel}>Chuyên cần</Text>
            </View>
          </View>
        )}

        {error && (
          <View style={styles.errorBanner}>
            <Ionicons name="alert-circle-outline" size={18} color="#B91C1C" />
            <Text style={styles.errorText}>{error}</Text>
            <TouchableOpacity
              onPress={onRefresh}
              accessibilityRole="button"
              accessibilityLabel="Thử lại"
            >
              <Text style={styles.errorRetry}>Thử lại</Text>
            </TouchableOpacity>
          </View>
        )}

        {noBranch && !error ? (
          <View style={styles.emptyContainer}>
            <Ionicons name="business-outline" size={64} color="#D1D5DB" />
            <Text style={styles.emptyText}>Chưa có bảng xếp hạng</Text>
            <Text style={styles.emptyHint}>
              Tài khoản chưa được gắn với cơ sở nào. Vui lòng liên hệ trung tâm.
            </Text>
          </View>
        ) : activeTab === "score" ? (
          // SCORE LEADERBOARD
          <>
            {currentScoreData.length >= 3 ? (
              <View style={styles.podiumContainer}>
                {/* Row 2 */}
                {renderScorePodiumItem(currentScoreData[1], 2)}
                {/* Row 1 */}
                {renderScorePodiumItem(currentScoreData[0], 1)}
                {/* Row 3 */}
                {renderScorePodiumItem(currentScoreData[2], 3)}
              </View>
            ) : currentScoreData.length === 0 && !error ? (
              <View style={styles.emptyContainer}>
                <Ionicons name="trophy-outline" size={64} color="#D1D5DB" />
                <Text style={styles.emptyText}>Chưa có dữ liệu xếp hạng</Text>
              </View>
            ) : null}

            {/* List remaining (all rows when there are fewer than 3) */}
            <View style={styles.listContainer}>
              {currentScoreData
                .slice(currentScoreData.length >= 3 ? 3 : 0)
                .map((item, index) => (
                <View
                  key={leaderboardRowKey(item, index)}
                  style={[
                    styles.listItem,
                    isOwnRow(item, user?._id) && styles.listItemHighlight,
                  ]}
                >
                  <Text style={styles.listRank}>{item.rank}</Text>
                  <View style={styles.listAvatar}>
                    <Text style={styles.listAvatarText}>
                      {item.studentName?.charAt(0) || "?"}
                    </Text>
                  </View>
                  <View style={styles.listInfo}>
                    <Text style={styles.listName}>{item.studentName}</Text>
                    {typeof item.totalGrades === "number" ? (
                      <Text style={styles.listSubtext}>
                        {item.totalGrades} bài kiểm tra
                      </Text>
                    ) : isOwnRow(item, user?._id) ? (
                      <Text style={styles.listSubtext}>{ownLabel}</Text>
                    ) : null}
                  </View>
                  <View style={styles.listScoreContainer}>
                    <Text style={styles.listScore}>
                      {fixedOrDash(item.averageScore, 1)}
                    </Text>
                    <Text style={styles.listScoreLabel}>điểm</Text>
                  </View>
                </View>
              ))}
            </View>
          </>
        ) : (
          // ATTENDANCE LEADERBOARD
          <>
            {currentAttendanceData.length >= 3 ? (
              <View style={styles.podiumContainer}>
                {/* Row 2 */}
                {renderAttendancePodiumItem(currentAttendanceData[1], 2)}
                {/* Row 1 */}
                {renderAttendancePodiumItem(currentAttendanceData[0], 1)}
                {/* Row 3 */}
                {renderAttendancePodiumItem(currentAttendanceData[2], 3)}
              </View>
            ) : currentAttendanceData.length === 0 && !error ? (
              <View style={styles.emptyContainer}>
                <Ionicons name="calendar-outline" size={64} color="#D1D5DB" />
                <Text style={styles.emptyText}>Chưa có dữ liệu chuyên cần</Text>
              </View>
            ) : null}

            {/* List remaining (all rows when there are fewer than 3) */}
            <View style={styles.listContainer}>
              {currentAttendanceData
                .slice(currentAttendanceData.length >= 3 ? 3 : 0)
                .map((item, index) => (
                <View
                  key={leaderboardRowKey(item, index)}
                  style={[
                    styles.listItem,
                    isOwnRow(item, user?._id) && styles.listItemHighlight,
                  ]}
                >
                  <Text style={styles.listRank}>{item.rank}</Text>
                  <View
                    style={[styles.listAvatar, { backgroundColor: "#D1FAE5" }]}
                  >
                    <Text style={[styles.listAvatarText, { color: "#10B981" }]}>
                      {item.studentName?.charAt(0) || "?"}
                    </Text>
                  </View>
                  <View style={styles.listInfo}>
                    <Text style={styles.listName}>{item.studentName}</Text>
                    {typeof item.presentCount === "number" &&
                    typeof item.totalSessions === "number" ? (
                      <Text style={styles.listSubtext}>
                        {item.presentCount}/{item.totalSessions} buổi
                      </Text>
                    ) : isOwnRow(item, user?._id) ? (
                      <Text style={styles.listSubtext}>{ownLabel}</Text>
                    ) : null}
                  </View>
                  <View style={styles.listScoreContainer}>
                    <Text style={[styles.listScore, { color: "#10B981" }]}>
                      {fixedOrDash(item.attendanceRate, 1)}%
                    </Text>
                  </View>
                </View>
              ))}
            </View>
          </>
        )}
      </ScrollView>

      {/* My Rank Footer - Only show for students */}
      {user?.role === "student" && myRank && !myCurrentRank && !noBranch && (
        <View style={styles.myRankFooter}>
          <Text style={styles.myRankLabel}>
            {activeTab === "score"
              ? "Bạn chưa có điểm nên chưa được xếp hạng"
              : "Bạn chưa có buổi điểm danh nên chưa được xếp hạng"}
          </Text>
        </View>
      )}
      {user?.role === "student" && myCurrentRank && (
        <View style={styles.myRankFooter}>
          <View style={styles.myRankContainer}>
            <Text style={styles.myRankLabel}>Hạng của bạn:</Text>
            <View style={styles.myRankInfo}>
              <View
                style={[
                  styles.myRankBadge,
                  activeTab === "attendance" && { backgroundColor: "#10B981" },
                ]}
              >
                <Text style={styles.myRankText}>#{myCurrentRank}</Text>
              </View>
              <Text style={styles.myRankTotal}>
                / {rankTotal(myRank, activeTab) || DASH} học sinh
              </Text>
            </View>
          </View>
        </View>
      )}
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: "#F3F4F6",
  },
  header: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: 16,
    paddingVertical: 12,
    backgroundColor: "#FFFFFF",
  },
  backButton: {
    padding: 8,
    borderRadius: 8,
    backgroundColor: "#F9FAFB",
  },
  headerTitle: {
    fontSize: 18,
    fontWeight: "bold",
    color: "#1F2937",
  },
  loadingContainer: {
    flex: 1,
    justifyContent: "center",
    alignItems: "center",
  },
  loadingText: {
    marginTop: 16,
    fontSize: 16,
    color: "#6B7280",
  },
  tabContainer: {
    flexDirection: "row",
    padding: 4,
    backgroundColor: "#FFFFFF",
    marginHorizontal: 16,
    marginVertical: 8,
    borderRadius: 12,
  },
  tabButton: {
    flex: 1,
    paddingVertical: 10,
    alignItems: "center",
    borderRadius: 10,
  },
  tabButtonActive: {
    backgroundColor: "#3B82F6",
  },
  tabText: {
    fontSize: 14,
    fontWeight: "500",
    color: "#6B7280",
  },
  tabTextActive: {
    color: "#FFFFFF",
    fontWeight: "600",
  },
  content: {
    flex: 1,
  },
  summaryBanner: {
    flexDirection: "row",
    backgroundColor: "#FFFFFF",
    marginHorizontal: 16,
    marginBottom: 8,
    borderRadius: 14,
    paddingVertical: 14,
    paddingHorizontal: 12,
    shadowColor: "#000",
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.04,
    shadowRadius: 6,
    elevation: 2,
  },
  summaryItem: {
    flex: 1,
    alignItems: "center",
  },
  summaryValue: {
    fontSize: 18,
    fontWeight: "bold",
    color: "#1F2937",
    marginTop: 4,
  },
  summaryLabel: {
    fontSize: 11,
    color: "#6B7280",
    marginTop: 2,
  },
  summaryDivider: {
    width: 1,
    backgroundColor: "#E5E7EB",
    marginVertical: 4,
  },
  emptyContainer: {
    alignItems: "center",
    justifyContent: "center",
    paddingVertical: 60,
    backgroundColor: "#FFFFFF",
    borderBottomLeftRadius: 32,
    borderBottomRightRadius: 32,
  },
  emptyText: {
    marginTop: 16,
    fontSize: 16,
    color: "#9CA3AF",
  },
  podiumContainer: {
    flexDirection: "row",
    justifyContent: "center",
    paddingTop: 24,
    paddingBottom: 40,
    paddingHorizontal: 16,
    backgroundColor: "#FFFFFF",
    borderBottomLeftRadius: 32,
    borderBottomRightRadius: 32,
    shadowColor: "#000",
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.05,
    shadowRadius: 12,
    elevation: 4,
  },
  podiumItem: {
    alignItems: "center",
    width: 100,
  },
  podiumAvatarContainer: {
    marginBottom: 12,
    position: "relative",
    alignItems: "center",
  },
  podiumAvatar: {
    width: 64,
    height: 64,
    borderRadius: 999,
    backgroundColor: "#F3F4F6",
    justifyContent: "center",
    alignItems: "center",
    borderWidth: 3,
  },
  avatarText: {
    fontSize: 18,
    fontWeight: "bold",
    color: "#4B5563",
  },
  rankBadge: {
    position: "absolute",
    bottom: -8,
    width: 24,
    height: 24,
    borderRadius: 12,
    justifyContent: "center",
    alignItems: "center",
    borderWidth: 2,
    borderColor: "#FFFFFF",
  },
  rankText: {
    fontSize: 12,
    fontWeight: "bold",
    color: "#374151",
  },
  podiumName: {
    fontSize: 14,
    fontWeight: "600",
    color: "#1F2937",
    marginBottom: 4,
    textAlign: "center",
    width: "100%",
  },
  podiumScore: {
    fontSize: 14,
    fontWeight: "bold",
    color: "#3B82F6",
  },
  podiumDetail: {
    fontSize: 12,
    color: "#9CA3AF",
    marginTop: 2,
  },
  ownTag: {
    marginTop: 4,
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: 999,
    backgroundColor: "#DBEAFE",
    color: "#1D4ED8",
    fontSize: 11,
    fontWeight: "600",
    overflow: "hidden",
  },
  emptyHint: {
    marginTop: 6,
    paddingHorizontal: 32,
    fontSize: 13,
    color: "#9CA3AF",
    textAlign: "center",
  },
  errorBanner: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    marginHorizontal: 16,
    marginTop: 12,
    padding: 12,
    borderRadius: 12,
    backgroundColor: "#FEF2F2",
  },
  errorText: {
    flex: 1,
    fontSize: 13,
    color: "#B91C1C",
  },
  errorRetry: {
    fontSize: 13,
    fontWeight: "600",
    color: "#1D4ED8",
  },
  listContainer: {
    padding: 16,
  },
  listItem: {
    flexDirection: "row",
    alignItems: "center",
    backgroundColor: "#FFFFFF",
    borderRadius: 16,
    padding: 16,
    marginBottom: 12,
    shadowColor: "#000",
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.03,
    shadowRadius: 8,
    elevation: 2,
  },
  listItemHighlight: {
    backgroundColor: "#EFF6FF",
    borderWidth: 2,
    borderColor: "#3B82F6",
  },
  listRank: {
    fontSize: 16,
    fontWeight: "bold",
    color: "#6B7280",
    width: 30,
    textAlign: "center",
    marginRight: 12,
  },
  listAvatar: {
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: "#EFF6FF",
    justifyContent: "center",
    alignItems: "center",
    marginRight: 12,
  },
  listAvatarText: {
    fontSize: 16,
    fontWeight: "bold",
    color: "#3B82F6",
  },
  listInfo: {
    flex: 1,
  },
  listName: {
    fontSize: 15,
    fontWeight: "600",
    color: "#1F2937",
  },
  listSubtext: {
    fontSize: 13,
    color: "#9CA3AF",
    marginTop: 2,
  },
  listScoreContainer: {
    alignItems: "flex-end",
  },
  listScore: {
    fontSize: 18,
    fontWeight: "bold",
    color: "#3B82F6",
  },
  listScoreLabel: {
    fontSize: 12,
    color: "#9CA3AF",
  },
  myRankFooter: {
    position: "absolute",
    bottom: 0,
    left: 0,
    right: 0,
    backgroundColor: "#FFFFFF",
    padding: 16,
    paddingBottom: 28,
    borderTopWidth: 1,
    borderTopColor: "#E5E7EB",
    shadowColor: "#000",
    shadowOffset: { width: 0, height: -4 },
    shadowOpacity: 0.05,
    shadowRadius: 12,
    elevation: 8,
  },
  myRankContainer: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
  },
  myRankLabel: {
    fontSize: 16,
    fontWeight: "600",
    color: "#4B5563",
  },
  myRankInfo: {
    flexDirection: "row",
    alignItems: "center",
  },
  myRankBadge: {
    backgroundColor: "#3B82F6",
    paddingHorizontal: 14,
    paddingVertical: 6,
    borderRadius: 12,
    marginRight: 8,
  },
  myRankText: {
    color: "#FFFFFF",
    fontWeight: "bold",
    fontSize: 16,
  },
  myRankTotal: {
    fontSize: 14,
    color: "#6B7280",
  },
});
