/** Leaderboard for students, parents and teachers. */
import { ActivityIndicator, RefreshControl, ScrollView, Text, TouchableOpacity, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { Ionicons } from "@expo/vector-icons";
import { IconText } from "@/components/ui/IconText";
import { DASH } from "@/lib/format/date";
import { fixedOrDash } from "@/lib/format/numbers";
import { ownRows, type OwnRow } from "@/lib/leaderboard/rows";
import { useLeaderboard } from "@/lib/leaderboard/use-leaderboard";
import { goBack } from "@/lib/navigation/go-back";
import { rankTotal } from "@/lib/stores/leaderboard-store";
import { colors } from "@/lib/theme/colors";
import { styles } from "./own-styles";

const TABS = [
  { id: "score", label: "Top điểm", icon: "stats-chart" },
  { id: "attendance", label: "Chuyên cần", icon: "calendar" },
] as const;

export function OwnBoard() {
  const { user, leaderboard, myRank, loading, error, board, setBoard, refreshing, onRefresh } = useLeaderboard();
  const role = user?.role;
  // An account without a branch gets an empty board
  const noBranch = role !== "teacher" && role !== "admin" && !user?.branchId;
  const ownLabel = role === "parent" ? "Con bạn" : "Bạn";
  const isScore = board === "score";
  const rows = ownRows(leaderboard, board, user?._id);
  const hasPodium = rows.length >= 3;
  const myPlace = !myRank ? null : !isScore ? myRank.attendanceRank : leaderboard?.ownUnscored ? null : myRank.scoreRank;
  const summary = leaderboard?.summary;

  const back = (
    <TouchableOpacity onPress={() => goBack()} style={styles.backButton} accessibilityRole="button" accessibilityLabel="Quay lại">
      <Ionicons name="arrow-back" size={24} color={colors.ink} />
    </TouchableOpacity>
  );

  if (loading && !leaderboard) {
    return (
      <SafeAreaView style={styles.container} edges={["top", "left", "right"]}>
        <View style={styles.header}>
          {back}
          <Text style={styles.headerTitle}>Bảng xếp hạng</Text>
          <View style={{ width: 40 }} />
        </View>
        <View style={styles.loadingContainer}>
          <ActivityIndicator size="large" color={colors.brandDark} />
          <Text style={styles.loadingText}>Đang tải bảng xếp hạng...</Text>
        </View>
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView style={styles.container} edges={["top", "left", "right"]}>
      <View style={styles.header}>
        {back}
        <IconText icon="trophy" size={22} color={colors.sun} style={styles.headerTitle}>
          Bảng xếp hạng
        </IconText>
        <View style={{ width: 40 }} />
      </View>

      <View style={styles.tabContainer}>
        {TABS.map((tab) => (
          <TouchableOpacity
            key={tab.id}
            style={[styles.tabButton, board === tab.id && styles.tabButtonActive]}
            onPress={() => setBoard(tab.id)}
          >
            <IconText icon={tab.icon} style={[styles.tabText, board === tab.id && styles.tabTextActive]}>
              {tab.label}
            </IconText>
          </TouchableOpacity>
        ))}
      </View>

      <ScrollView
        style={styles.content}
        showsVerticalScrollIndicator={false}
        contentContainerStyle={{ paddingBottom: 100 }}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} colors={[colors.brand]} />}
      >
        {summary && (
          <View style={styles.summaryBanner}>
            <View style={styles.summaryItem}>
              <Ionicons name="people" size={20} color={colors.brandDark} />
              <Text style={styles.summaryValue}>{summary.totalStudents ?? DASH}</Text>
              <Text style={styles.summaryLabel}>Học sinh</Text>
            </View>
            <View style={styles.summaryDivider} />
            <View style={styles.summaryItem}>
              <Ionicons name="school" size={20} color={colors.amber} />
              <Text style={styles.summaryValue}>{fixedOrDash(summary.averageScore, 1)}</Text>
              <Text style={styles.summaryLabel}>TB điểm</Text>
            </View>
            <View style={styles.summaryDivider} />
            <View style={styles.summaryItem}>
              <Ionicons name="calendar" size={20} color={colors.green} />
              <Text style={styles.summaryValue}>
                {typeof summary.averageAttendanceRate === "number" ? `${summary.averageAttendanceRate.toFixed(0)}%` : DASH}
              </Text>
              <Text style={styles.summaryLabel}>Chuyên cần</Text>
            </View>
          </View>
        )}

        {error && (
          <View style={styles.errorBanner}>
            <Ionicons name="alert-circle-outline" size={18} color={colors.red} />
            <Text style={styles.errorText}>{error}</Text>
            <TouchableOpacity onPress={onRefresh} accessibilityRole="button" accessibilityLabel="Thử lại">
              <Text style={styles.errorRetry}>Thử lại</Text>
            </TouchableOpacity>
          </View>
        )}

        {noBranch && !error ? (
          <View style={styles.emptyContainer}>
            <Ionicons name="business-outline" size={64} color={colors.line} />
            <Text style={styles.emptyText}>Chưa có bảng xếp hạng</Text>
            <Text style={styles.emptyHint}>Tài khoản chưa được gắn với cơ sở nào. Vui lòng liên hệ trung tâm.</Text>
          </View>
        ) : (
          <>
            {hasPodium ? (
              <View style={styles.podiumContainer}>
                <PodiumItem row={rows[1]} isScore={isScore} ownLabel={ownLabel} />
                <PodiumItem row={rows[0]} isScore={isScore} ownLabel={ownLabel} isFirst />
                <PodiumItem row={rows[2]} isScore={isScore} ownLabel={ownLabel} />
              </View>
            ) : rows.length === 0 && !error ? (
              <View style={styles.emptyContainer}>
                <Ionicons name={isScore ? "trophy-outline" : "calendar-outline"} size={64} color={colors.line} />
                <Text style={styles.emptyText}>{isScore ? "Chưa có dữ liệu xếp hạng" : "Chưa có dữ liệu chuyên cần"}</Text>
              </View>
            ) : null}

            {/* The others (all rows when there are fewer than 3) */}
            <View style={styles.listContainer}>
              {rows.slice(hasPodium ? 3 : 0).map((row) => (
                <View key={row.key} style={[styles.listItem, row.own && styles.listItemHighlight]}>
                  <Text style={styles.listRank}>{row.rank}</Text>
                  <View style={[styles.listAvatar, !isScore && { backgroundColor: colors.greenSoft }]}>
                    <Text style={[styles.listAvatarText, !isScore && { color: colors.green }]}>{row.initial}</Text>
                  </View>
                  <View style={styles.listInfo}>
                    <Text style={styles.listName}>{row.name}</Text>
                    {(row.detail || row.own) && <Text style={styles.listSubtext}>{row.detail ?? ownLabel}</Text>}
                  </View>
                  <View style={styles.listScoreContainer}>
                    <Text style={[styles.listScore, !isScore && { color: colors.green }]}>{row.value}</Text>
                    {isScore && <Text style={styles.listScoreLabel}>điểm</Text>}
                  </View>
                </View>
              ))}
            </View>
          </>
        )}
      </ScrollView>

      {/* Rank of the student */}
      {role === "student" && myRank && !myPlace && !noBranch && (
        <View style={styles.myRankFooter}>
          <Text style={styles.myRankLabel}>
            {isScore ? "Bạn chưa có điểm nên chưa được xếp hạng" : "Bạn chưa có buổi điểm danh nên chưa được xếp hạng"}
          </Text>
        </View>
      )}
      {role === "student" && !!myPlace && (
        <View style={styles.myRankFooter}>
          <View style={styles.myRankContainer}>
            <Text style={styles.myRankLabel}>Hạng của bạn:</Text>
            <View style={styles.myRankInfo}>
              <View style={styles.myRankBadge}>
                <Text style={styles.myRankText}>#{myPlace}</Text>
              </View>
              <Text style={styles.myRankTotal}>/ {rankTotal(myRank, board) || DASH} học sinh</Text>
            </View>
          </View>
        </View>
      )}
    </SafeAreaView>
  );
}

interface PodiumProps {
  row: OwnRow;
  isScore: boolean;
  ownLabel: string;
  isFirst?: boolean;
}

/**
 * The size follows the order of the rows; the number, the cup and the colours
 * follow the server's rank (equal results share one).
 */
function PodiumItem({ row, isScore, ownLabel, isFirst = false }: PodiumProps) {
  const { rank } = row;
  const size = isFirst ? 80 : 64;
  const medal = rank === 1 ? colors.sun : rank === 2 ? colors.line : colors.sunSoft;
  const valueColor = !isScore ? colors.green : rank === 1 ? colors.amber : colors.brandDark;
  return (
    <View style={[styles.podiumItem, isFirst ? { zIndex: 10 } : { marginTop: 40 }]}>
      <View style={styles.podiumAvatarContainer}>
        <View style={[styles.podiumAvatar, { borderColor: medal, width: size, height: size }]}>
          <Text style={[styles.avatarText, isFirst && { fontSize: 24 }]}>{row.initial}</Text>
        </View>
        <View style={[styles.rankBadge, { backgroundColor: medal }]}>
          {rank === 1 ? (
            <Ionicons name="trophy" size={14} color={colors.white} />
          ) : (
            <Text style={[styles.rankText, rank === 3 && { color: colors.amber }]}>{rank}</Text>
          )}
        </View>
      </View>
      <Text style={[styles.podiumName, isFirst && { fontWeight: "bold", fontSize: 16 }]} numberOfLines={1}>
        {row.name}
      </Text>
      <Text style={[styles.podiumScore, { color: valueColor }, isFirst && { fontSize: 18 }]}>
        {isScore ? `${row.value} điểm` : row.value}
      </Text>
      {row.short && <Text style={styles.podiumDetail}>{row.short}</Text>}
      {row.own && <Text style={styles.ownTag}>{ownLabel}</Text>}
    </View>
  );
}
