import { useCallback, useState } from "react";
import {
  ActivityIndicator,
  Alert,
  FlatList,
  RefreshControl,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from "react-native";
import { router, useFocusEffect, useLocalSearchParams } from "expo-router";
import { Ionicons } from "@expo/vector-icons";
import { friendlyError } from "@/lib/errors";
import {
  deleteAssignment,
  manageErrorMessage,
  MSG_DELETE_LOCKED,
  setFlash,
  takeFlash,
} from "@/lib/assignments/manage";
import {
  AssignmentSubmissions,
  fetchAssignmentSubmissions,
  formatDue,
  formatScore,
  formatShort,
  StatePill,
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
import { colors } from "@/lib/theme/colors";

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
  const [deleting, setDeleting] = useState(false);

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

  const [flash, setFlashText] = useState<string | null>(null);

  // Reload when coming back from grading or editing
  useFocusEffect(
    useCallback(() => {
      load();
      const message = takeFlash();
      if (message) {
        setFlashText(message);
        const t = setTimeout(() => setFlashText(null), 3000);
        return () => clearTimeout(t);
      }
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

  // Submissions are listed here, so the delete lock is known before asking the server
  const deleteLocked = submissions.length > 0 || data.grades.size > 0;

  const doDelete = async () => {
    setDeleting(true);
    try {
      await deleteAssignment(assignment._id);
      setFlash(`Đã xoá bài “${assignment.title}”`);
      router.back();
    } catch (e) {
      const known = manageErrorMessage(e, "delete");
      Alert.alert(
        "Chưa xoá được bài",
        known?.message ?? friendlyError(e, "Chưa xoá được bài, thử lại."),
        [{ text: "Đóng", onPress: known?.leave ? () => router.back() : undefined }],
      );
      if (!known?.leave) load();
    } finally {
      setDeleting(false);
    }
  };

  const confirmDelete = () => {
    if (deleteLocked) {
      Alert.alert("Không xoá được bài", MSG_DELETE_LOCKED + ".");
      return;
    }
    Alert.alert(
      `Xoá bài “${assignment.title}”?`,
      "Học sinh sẽ không thấy bài này nữa.",
      [
        { text: "Huỷ", style: "cancel" },
        { text: "Xoá", style: "destructive", onPress: doDelete },
      ],
    );
  };

  const openMenu = () =>
    Alert.alert(assignment.title, undefined, [
      {
        text: "Sửa bài",
        onPress: () => router.push(`/assignments/form?id=${assignment._id}` as any),
      },
      { text: "Xoá bài", style: "destructive", onPress: confirmDelete },
      { text: "Huỷ", style: "cancel" },
    ]);

  const renderSubmission = ({ item }: { item: Submission }) => {
    const detail = [
      `Nộp ${formatShort(item.submittedAt)}`,
      item.fileUrls.length > 0 ? `${item.fileUrls.length} tệp` : null,
      item.content ? "có bài viết" : null,
    ]
      .filter(Boolean)
      .join(" · ");
    const pill: StatePill = item.graded
      ? {
          label: `${formatScore(item.grade ?? 0)} / ${formatScore(item.maxScore ?? assignment.maxScore)}`,
          tone: "green",
        }
      : item.status === "late"
        ? { label: "Nộp muộn", tone: "amber" }
        : { label: "Đúng hạn", tone: "green" };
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
        right={
          <TouchableOpacity
            onPress={openMenu}
            disabled={deleting}
            style={[ui.headerAction, { paddingHorizontal: 10 }]}
            accessibilityRole="button"
            accessibilityLabel="Sửa hoặc xoá bài"
          >
            {deleting ? (
              <ActivityIndicator color={colors.white} />
            ) : (
              <Ionicons name="ellipsis-horizontal" size={20} color={colors.white} />
            )}
          </TouchableOpacity>
        }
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

      {flash && (
        <View style={local.flash} accessibilityLiveRegion="polite">
          <Ionicons name="checkmark-circle" size={18} color={colors.green} />
          <Text style={local.flashText}>{flash}</Text>
        </View>
      )}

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
              <View style={[local.avatar, { backgroundColor: colors.page }]}>
                <Text style={[local.avatarText, { color: colors.muted }]}>{initials(item.name)}</Text>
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
  countText: { color: colors.white, fontSize: 13 },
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
    backgroundColor: colors.brandSoft,
    alignItems: "center",
    justifyContent: "center",
  },
  avatarText: { color: colors.brandDark, fontWeight: "700" },
  name: { fontSize: 15, fontWeight: "600", color: COLORS.text },
  detail: { fontSize: 12, color: COLORS.muted },
  flash: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    marginHorizontal: 16,
    marginTop: 12,
    padding: 12,
    borderRadius: 12,
    backgroundColor: colors.greenSoft,
  },
  flashText: { flex: 1, fontSize: 14, fontWeight: "600", color: colors.green },
});
