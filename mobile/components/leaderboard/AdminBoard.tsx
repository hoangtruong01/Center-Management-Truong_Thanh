/** Leaderboard for the admin: every branch or one of them. */
import { useEffect, useState } from "react";
import { ActivityIndicator, RefreshControl, ScrollView, Text, TouchableOpacity, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { Ionicons } from "@expo/vector-icons";
import { DuoIcon } from "@/components/ui/icons";
import { IconText } from "@/components/ui/IconText";
import { decimalText } from "@/lib/format/numbers";
import { adminRows, type AdminRow, type Board } from "@/lib/leaderboard/rows";
import { useLeaderboard } from "@/lib/leaderboard/use-leaderboard";
import { useBranchesStore } from "@/lib/stores/branches-store";
import { colors } from "@/lib/theme/colors";
import { styles } from "./admin-styles";
import { BranchPicker } from "./BranchPicker";

const BOARDS: Record<
  Board,
  { label: string; desc: string; icon: string; color: string }
> = {
  score: {
    label: "Top điểm",
    desc: "Điểm trung bình cao",
    icon: "trophy",
    color: colors.amber,
  },
  attendance: {
    label: "Chuyên cần",
    desc: "Đi học đầy đủ",
    icon: "checkbox",
    color: colors.green,
  },
};

/** Gold, silver, bronze. */
const medalColors = { 1: colors.sun, 2: colors.muted, 3: colors.amber };

export function AdminBoard() {
  const { branches, fetchBranches } = useBranchesStore();
  const [branch, setBranch] = useState("");
  const { leaderboard, loading, board, setBoard, refreshing, onRefresh } = useLeaderboard(branch);

  useEffect(() => {
    void fetchBranches();
  }, [fetchBranches]);

  const rows = adminRows(leaderboard, board);
  const summary = leaderboard?.summary;
  const rankStyle = (rank: number) => (rank <= 3 ? { borderColor: medalColors[rank as 1 | 2 | 3], borderWidth: 2 } : {});

  // The size and the place follow the order of the rows; the number, the crown
  // and the colours follow the server's rank (equal results share one).
  const podium = (item: AdminRow, place: 1 | 2 | 3) => {
    const isFirst = place === 1;
    const rankColor = medalColors[item.rank as 1 | 2 | 3] ?? medalColors[3];
    const baseHeight = { 1: styles.podiumBase1, 2: styles.podiumBase2, 3: styles.podiumBase3 }[place];
    return (
      <View style={[styles.podiumItem, isFirst && styles.podiumItemFirst]}>
        {item.rank === 1 && (
          <View style={styles.crownIcon}>
            <DuoIcon name="trophy" size={24} color={medalColors[1]} />
          </View>
        )}
        <View style={styles.podiumAvatarContainer}>
          <View
            style={[
              styles.podiumAvatarCircle,
              isFirst && styles.podiumAvatarCircleFirst,
              { borderColor: rankColor },
            ]}
          >
            <Text style={isFirst ? styles.podiumAvatarTextFirst : styles.podiumAvatarText}>
              {item.initial}
            </Text>
          </View>
          <View style={[styles.podiumRankBadge, { backgroundColor: rankColor }]}>
            <Text style={styles.podiumRankText}>{item.rank}</Text>
          </View>
        </View>
        <Text style={isFirst ? styles.podiumNameFirst : styles.podiumName} numberOfLines={1}>
          {item.name || "-"}
        </Text>
        <Text style={isFirst ? styles.podiumMetricFirst : styles.podiumMetric}>{item.metric}</Text>
        <View style={[styles.podiumBase, baseHeight, { backgroundColor: rankColor }]} />
      </View>
    );
  };

  return (
    <SafeAreaView style={styles.container} edges={["left", "right"]}>
      <ScrollView
        style={styles.scrollView}
        contentContainerStyle={styles.scrollContent}
        refreshControl={
          <RefreshControl refreshing={refreshing} onRefresh={onRefresh} />
        }
        showsVerticalScrollIndicator={false}
      >
        {/* Header */}
        <View style={[styles.header, { backgroundColor: colors.brand }]}>
          <View style={styles.headerContent}>
            <Ionicons name="trophy" size={28} color={colors.white} />
            <View style={styles.headerInfo}>
              <Text style={styles.headerValue}>Bảng xếp hạng</Text>
              <Text style={styles.headerSubtitle}>
                Tôn vinh học sinh xuất sắc
              </Text>
            </View>
          </View>
        </View>

        <BranchPicker branches={branches} selected={branch} onSelect={setBranch} />

        {/* Category Selector */}
        <View style={styles.section}>
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            contentContainerStyle={styles.categoryContainer}
          >
            {(Object.keys(BOARDS) as Board[]).map(
              (category) => (
                <TouchableOpacity
                  key={category}
                  style={[
                    styles.categoryCard,
                    board === category && styles.categoryCardActive,
                  ]}
                  onPress={() => setBoard(category)}
                >
                  <View
                    style={[
                      styles.categoryIcon,
                      {
                        backgroundColor:
                          board === category
                            ? BOARDS[category].color
                            : `${BOARDS[category].color}20`,
                      },
                    ]}
                  >
                    <Ionicons
                      name={BOARDS[category].icon as any}
                      size={20}
                      color={
                        board === category
                          ? colors.white
                          : BOARDS[category].color
                      }
                    />
                  </View>
                  <Text
                    style={[
                      styles.categoryLabel,
                      board === category &&
                        styles.categoryLabelActive,
                    ]}
                  >
                    {BOARDS[category].label}
                  </Text>
                  <Text style={styles.categoryDesc}>
                    {BOARDS[category].desc}
                  </Text>
                </TouchableOpacity>
              ),
            )}
          </ScrollView>
        </View>

        {/* Loading */}
        {loading && !leaderboard && (
          <View style={styles.loadingContainer}>
            <ActivityIndicator size="large" color={colors.brandDark} />
            <Text style={styles.loadingText}>Đang tải bảng xếp hạng...</Text>
          </View>
        )}

        {/* Top 3 Podium */}
        {rows.length >= 3 && (
          <View style={styles.section}>
            <IconText icon="trophy" tone="amber" style={styles.sectionTitle}>Top 3 xuất sắc</IconText>
            <View style={styles.podiumContainer}>
              {podium(rows[1], 2)}
              {podium(rows[0], 1)}
              {podium(rows[2], 3)}
            </View>
          </View>
        )}

        {/* Empty state */}
        {!loading && rows.length === 0 && (
          <View style={styles.section}>
            <View style={styles.emptyContainer}>
              <Ionicons name="trophy-outline" size={64} color={colors.line} />
              <Text style={styles.emptyText}>Chưa có dữ liệu xếp hạng</Text>
              <Text style={styles.emptySubtext}>
                Dữ liệu sẽ xuất hiện khi có điểm số và điểm danh
              </Text>
            </View>
          </View>
        )}

        {/* Full Ranking List */}
        {rows.length > 0 && (
          <View style={styles.section}>
            <IconText icon="podium" tone="brand" style={styles.sectionTitle}>Bảng xếp hạng đầy đủ</IconText>
            <View style={styles.rankingList}>
              {rows.map((item, index) => (
                <View
                  key={index}
                  style={[styles.rankingItem, rankStyle(item.rank)]}
                >
                  <View style={styles.rankBadge}>
                    {item.rank <= 3 ? (
                      <IconText
                        icon="medal"
                        size={18}
                        color={medalColors[item.rank as 1 | 2 | 3]}
                        style={styles.rankMedalText}
                      >
                        {item.rank}
                      </IconText>
                    ) : (
                      <Text style={styles.rankBadgeText}>#{item.rank}</Text>
                    )}
                  </View>
                  <View style={styles.rankAvatarContainer}>
                    <View
                      style={[
                        styles.rankAvatarCircle,
                        {
                          backgroundColor:
                            board === "score"
                              ? colors.amberSoft
                              : colors.greenSoft,
                        },
                      ]}
                    >
                      <Text
                        style={[
                          styles.rankAvatarText,
                          {
                            color:
                              board === "score"
                                ? colors.amber
                                : colors.green,
                          },
                        ]}
                      >
                        {item.initial}
                      </Text>
                    </View>
                  </View>
                  <View style={styles.rankInfo}>
                    <Text style={styles.rankName}>{item.name}</Text>
                    <Text style={styles.rankClass}>{item.className}</Text>
                  </View>
                  <View style={styles.rankMetricContainer}>
                    <Text
                      style={[
                        styles.rankMetric,
                        {
                          color: BOARDS[board].color,
                        },
                      ]}
                    >
                      {item.metric}
                    </Text>
                    <Text style={styles.rankDetail}>{item.detail}</Text>
                  </View>
                </View>
              ))}
            </View>
          </View>
        )}

        {/* Stats Summary */}
        {summary && (
          <View style={styles.section}>
            <IconText icon="stats-chart" tone="violet" style={styles.sectionTitle}>Thống kê</IconText>
            <View style={styles.statsGrid}>
              <View style={styles.statCard}>
                <View style={styles.statCardBody}>
                  <Ionicons name="people" size={24} color={colors.amber} />
                  <Text style={styles.statValue}>
                    {summary.totalStudents}
                  </Text>
                  <Text style={styles.statLabel}>Học sinh</Text>
                </View>
              </View>
              <View style={styles.statCard}>
                <View style={styles.statCardBody}>
                  <Ionicons name="star" size={24} color={colors.green} />
                  <Text style={styles.statValue}>
                    {summary.averageScore > 0 ? decimalText(summary.averageScore, 1) : "—"}
                  </Text>
                  <Text style={styles.statLabel}>Điểm TB</Text>
                </View>
              </View>
              <View style={styles.statCard}>
                <View style={styles.statCardBody}>
                  <Ionicons name="checkbox" size={24} color={colors.brandDark} />
                  <Text style={styles.statValue}>
                    {summary.averageAttendanceRate > 0 ? `${decimalText(summary.averageAttendanceRate)}%` : "—"}
                  </Text>
                  <Text style={styles.statLabel}>Chuyên cần</Text>
                </View>
              </View>
              <View style={styles.statCard}>
                <View style={styles.statCardBody}>
                  <Ionicons name="podium" size={24} color={colors.violet} />
                  <Text style={styles.statValue}>
                    {leaderboard?.score?.length ?? 0}
                  </Text>
                  <Text style={styles.statLabel}>Có xếp hạng</Text>
                </View>
              </View>
            </View>
          </View>
        )}
      </ScrollView>
    </SafeAreaView>
  );
}
