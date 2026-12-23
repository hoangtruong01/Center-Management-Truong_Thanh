import { useCallback, useState } from "react";
import {
  FlatList,
  RefreshControl,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from "react-native";
import { router, useFocusEffect, useLocalSearchParams } from "expo-router";
import { friendlyError } from "@/lib/errors";
import {
  AssignmentSubmissions,
  fetchAssignmentSubmissions,
  formatDue,
  formatScore,
  formatShort,
  Submission,
} from "@/lib/assignments/api";
import {
  COLORS,
  LoadingState,
  MessageState,
  Pill,
  ScreenHeader,
  Segmented,
  styles as ui,
} from "@/components/assignments/ui";

type Tab = "ungraded" | "graded" | "missing";

const initials = (name?: string) =>
  (name || "HS")
    .split(" ")
    .filter(Boolean)
    .slice(-2)
    .map((w) => w[0]?.toUpperCase())
    .join("");

export default function AssignmentSubmissionsScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const [data, setData] = useState<AssignmentSubmissions | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [tab, setTab] = useState<Tab>("ungraded");

  const load = useCallback(async () => {
    if (!id) return;
    try {
      setError(null);
      setData(await fetchAssignmentSubmissions(id));
    } catch (e: any) {
      setError(
        e?.response?.status === 404
          ? "Không tìm thấy bài tập, hoặc bạn không dạy lớp này."
          : friendlyError(e, "Không tải được danh sách bài nộp."),
      );
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [id]);

  // Reload when coming back from grading
  useFocusEffect(
    useCallback(() => {
      load();
    }, [load]),
  );

  if (loading || !data) {
    return (
      <View style={local.container}>
        <ScreenHeader title="Bài nộp" />
        {loading ? (
          <LoadingState />
        ) : (
          <MessageState
            icon="alert-circle-outline"
            title="Không mở được bài nộp"
            text={error || undefined}
            actionLabel="Thử lại"
            onAction={() => {
              setLoading(true);
              load();
            }}
          />
        )}
      </View>
    );
  }

  const { assignment, submissions, notSubmitted, rosterKnown } = data;
  const ungraded = submissions.filter((s) => !s.graded);
  const graded = submissions.filter((s) => s.graded);
  const late = submissions.filter((s) => s.status === "late").length;
  const classSize = rosterKnown ? submissions.length + notSubmitted.length : undefined;

  const openGrading = (s: Submission) =>
    router.push(`/assignments/grade/${s._id}?assignmentId=${assignment._id}`);

  const renderSubmission = ({ item }: { item: Submission }) => {
    const detail = [
      `Nộp ${formatShort(item.submittedAt)}`,
      item.fileUrls.length > 0 ? `${item.fileUrls.length} tệp` : null,
      item.content ? "có bài viết" : null,
    ]
      .filter(Boolean)
      .join(" · ");
    const pill = item.graded
      ? {
          label: `${formatScore(item.grade ?? 0)} / ${formatScore(item.maxScore ?? assignment.maxScore)}`,
          color: "#047857",
          background: "#D1FAE5",
        }
      : item.status === "late"
        ? { label: "Nộp muộn", color: "#92400E", background: "#FEF3C7" }
        : { label: "Đúng hạn", color: "#047857", background: "#D1FAE5" };
    return (
      <TouchableOpacity
        style={local.row}
        onPress={() => openGrading(item)}
        accessibilityRole="button"
        accessibilityLabel={`${item.studentName || "Học sinh"}, ${pill.label}`}
      >
        <View style={local.avatar}>
          <Text style={local.avatarText}>{initials(item.studentName)}</Text>
        </View>
        <View style={{ flex: 1, gap: 2 }}>
          <Text style={local.name}>{item.studentName || "Học sinh"}</Text>
          <Text style={local.detail}>{detail}</Text>
        </View>
        <Pill pill={pill} />
      </TouchableOpacity>
    );
  };

  const refreshControl = (
    <RefreshControl
      refreshing={refreshing}
      onRefresh={() => {
        setRefreshing(true);
        load();
      }}
    />
  );

  return (
    <View style={local.container}>
      <ScreenHeader
        title={assignment.title}
        subtitle={`${assignment.className} · Hạn ${formatDue(assignment.dueDate)}`}
      >
        <View style={local.counts}>
          <Text style={local.countText}>
            <Text style={local.countValue}>{submissions.length}</Text>
            {classSize !== undefined ? `/${classSize}` : ""} đã nộp
          </Text>
          <Text style={local.countText}>
            <Text style={local.countValue}>{graded.length}</Text> đã chấm
          </Text>
          {late > 0 && (
            <Text style={local.countText}>
              <Text style={local.countValue}>{late}</Text> nộp muộn
            </Text>
          )}
        </View>
      </ScreenHeader>

      <View style={local.controls}>
        <Segmented<Tab>
          value={tab}
          onChange={setTab}
          options={[
            { key: "ungraded", label: `Chưa chấm (${ungraded.length})` },
            { key: "graded", label: `Đã chấm (${graded.length})` },
            {
              key: "missing",
              label: rosterKnown ? `Chưa nộp (${notSubmitted.length})` : "Chưa nộp",
            },
          ]}
        />
      </View>

      {tab === "missing" ? (
        <FlatList
          data={notSubmitted}
          keyExtractor={(s) => s._id}
          contentContainerStyle={local.list}
          refreshControl={refreshControl}
          renderItem={({ item }) => (
            <View style={local.row}>
              <View style={[local.avatar, { backgroundColor: "#F3F4F6" }]}>
                <Text style={[local.avatarText, { color: "#6B7280" }]}>{initials(item.name)}</Text>
              </View>
              <Text style={[local.name, { flex: 1 }]}>{item.name}</Text>
            </View>
          )}
          ListEmptyComponent={
            <MessageState
              icon={rosterKnown ? "checkmark-done-outline" : "help-circle-outline"}
              title={rosterKnown ? "Cả lớp đã nộp bài" : "Chưa lấy được sĩ số lớp"}
            />
          }
        />
      ) : (
        <FlatList
          data={tab === "ungraded" ? ungraded : graded}
          keyExtractor={(s) => s._id}
          renderItem={renderSubmission}
          contentContainerStyle={local.list}
          refreshControl={refreshControl}
          ListEmptyComponent={
            <MessageState
              icon="document-text-outline"
              title={tab === "ungraded" ? "Không có bài nào chờ chấm" : "Chưa chấm bài nào"}
            />
          }
        />
      )}
    </View>
  );
}

const local = StyleSheet.create({
  container: { flex: 1, backgroundColor: COLORS.background },
  counts: { flexDirection: "row", gap: 16, marginTop: 10 },
  countText: { color: "#FFFFFF", fontSize: 13 },
  countValue: { fontSize: 18, fontWeight: "700" },
  controls: { paddingHorizontal: 16, paddingTop: 12 },
  list: { padding: 16, gap: 8, flexGrow: 1 },
  row: {
    ...ui.card,
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    paddingVertical: 12,
  },
  avatar: {
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: "#DBEAFE",
    alignItems: "center",
    justifyContent: "center",
  },
  avatarText: { color: "#1D4ED8", fontWeight: "700" },
  name: { fontSize: 15, fontWeight: "600", color: COLORS.text },
  detail: { fontSize: 12, color: COLORS.muted },
});
