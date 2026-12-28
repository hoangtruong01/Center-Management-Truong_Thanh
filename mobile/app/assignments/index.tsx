import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  RefreshControl,
  ScrollView,
  SectionList,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from "react-native";
import { router, useFocusEffect } from "expo-router";
import { Ionicons } from "@expo/vector-icons";
import { useAuthStore } from "@/lib/stores/auth-store";
import { useChildrenStore } from "@/lib/stores/children-store";
import ChildSelector from "@/components/ChildSelector";
import { friendlyError } from "@/lib/errors";
import {
  AssignmentItem,
  fetchStudentAssignments,
  fetchTeacherAssignments,
  formatDue,
  formatScore,
  pillFor,
  TeacherAssignmentRow,
  typeLabel,
} from "@/lib/assignments/api";
import { takeFlash } from "@/lib/assignments/manage";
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

export default function AssignmentsScreen() {
  const role = useAuthStore((s) => s.user?.role);
  if (role === "teacher" || role === "admin") return <TeacherAssignments />;
  return <StudentAssignments />;
}

// ---------------- Student / parent ----------------

type Tab = "todo" | "submitted" | "graded";

function StudentAssignments() {
  const user = useAuthStore((s) => s.user);
  const isParent = user?.role === "parent";
  const { children, selectedChild, fetchChildren } = useChildrenStore();
  const studentId = isParent ? selectedChild?._id : user?._id;

  const [items, setItems] = useState<AssignmentItem[]>([]);
  const [classes, setClasses] = useState<{ _id: string; name: string }[]>([]);
  const [partial, setPartial] = useState(false);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [tab, setTab] = useState<Tab>("todo");
  const [classFilter, setClassFilter] = useState<string | null>(null);
  const requestSeq = useRef(0);

  useEffect(() => {
    if (isParent && user?._id && children.length === 0) fetchChildren(user._id);
  }, [isParent, user?._id]);

  const load = useCallback(async () => {
    if (!studentId) return;
    const requestId = ++requestSeq.current;
    try {
      setError(null);
      const data = await fetchStudentAssignments(studentId, { asParent: isParent });
      if (requestId !== requestSeq.current) return;
      setItems(data.items);
      setClasses(data.classes);
      setPartial(data.partial);
    } catch (e) {
      if (requestId !== requestSeq.current) return;
      setError(friendlyError(e, "Không tải được danh sách bài tập."));
    } finally {
      if (requestId === requestSeq.current) {
        setLoading(false);
        setRefreshing(false);
      }
    }
  }, [studentId, isParent]);

  useEffect(() => {
    // Don't show the previous child's assignments while loading the new ones
    setItems([]);
    setClassFilter(null);
    setLoading(true);
    load();
  }, [load]);

  const onRefresh = () => {
    setRefreshing(true);
    load();
  };

  const inClass = classFilter
    ? items.filter((i) => i.assignment.classId === classFilter)
    : items;

  const todo = useMemo(
    () =>
      inClass
        .filter((i) => !i.submission)
        .sort((a, b) => a.assignment.dueDate.getTime() - b.assignment.dueDate.getTime()),
    [inClass],
  );
  const bySubmittedDesc = (a: AssignmentItem, b: AssignmentItem) =>
    (b.submission?.submittedAt.getTime() ?? 0) - (a.submission?.submittedAt.getTime() ?? 0);
  const submitted = inClass.filter((i) => i.submission && !i.submission.graded).sort(bySubmittedDesc);
  const graded = inClass.filter((i) => i.submission?.graded).sort(bySubmittedDesc);

  const visible = isParent
    ? [...todo, ...[...submitted, ...graded].sort(bySubmittedDesc)]
    : tab === "todo"
      ? todo
      : tab === "submitted"
        ? submitted
        : graded;

  // Parent summary
  const overdueCount = todo.filter((i) => i.state === "overdue").length;
  const gradedScores = graded
    .map((i) => {
      const max = i.submission?.maxScore ?? i.assignment.maxScore;
      return max > 0 ? ((i.submission?.grade ?? 0) / max) * 10 : null;
    })
    .filter((v): v is number => v !== null);
  const average =
    gradedScores.length > 0
      ? Math.round((gradedScores.reduce((a, b) => a + b, 0) / gradedScores.length) * 10) / 10
      : null;

  const childName = selectedChild?.name;

  const renderBody = () => {
    if (isParent && !selectedChild) {
      return (
        <MessageState
          icon="people-outline"
          title="Chưa có thông tin học sinh"
          text="Tài khoản chưa được liên kết với học sinh nào."
        />
      );
    }
    if (loading) return <LoadingState />;
    if (error) {
      return (
        <MessageState
          icon="cloud-offline-outline"
          title="Không tải được bài tập"
          text={error}
          actionLabel="Thử lại"
          onAction={() => {
            setLoading(true);
            load();
          }}
        />
      );
    }
    return (
      <ScrollView
        contentContainerStyle={local.list}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} />}
      >
        {isParent && (
          <View style={local.statsRow}>
            <Stat value={String(todo.length)} label="Chưa nộp" />
            <Stat value={String(overdueCount)} label="Quá hạn" color={colors.red} />
            <Stat
              value={average === null ? "–" : formatScore(average)}
              label="Điểm TB bài tập"
              color={colors.green}
            />
          </View>
        )}

        {partial && (
          <Text style={local.warning}>
            Một số lớp chưa tải được bài tập. Kéo xuống để thử lại.
          </Text>
        )}

        {visible.length === 0 ? (
          <MessageState
            icon="document-text-outline"
            title={
              tab === "todo" && !isParent
                ? "Không có bài nào cần làm"
                : "Chưa có bài tập nào"
            }
          />
        ) : (
          visible.map((item) => (
            <AssignmentCard key={item.assignment._id} item={item} />
          ))
        )}

        {isParent && visible.length > 0 && (
          <Text style={local.hint}>
            Bấm vào một bài để xem đề, bài {childName || "con"} đã nộp và điểm.
            Phụ huynh chỉ xem, không nộp thay.
          </Text>
        )}
      </ScrollView>
    );
  };

  return (
    <View style={local.container}>
      <ScreenHeader title={isParent ? "Bài tập của con" : "Bài tập"} />
      {isParent && <ChildSelector />}

      {!isParent && (
        <View style={local.controls}>
          <Segmented<Tab>
            value={tab}
            onChange={setTab}
            options={[
              { key: "todo", label: `Cần làm${todo.length ? ` (${todo.length})` : ""}` },
              { key: "submitted", label: "Đã nộp" },
              { key: "graded", label: "Đã chấm" },
            ]}
          />
        </View>
      )}

      {classes.length > 1 && (
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          style={local.chipsScroll}
          contentContainerStyle={local.chips}
        >
          <Chip label="Tất cả lớp" active={!classFilter} onPress={() => setClassFilter(null)} />
          {classes.map((c) => (
            <Chip
              key={c._id}
              label={c.name}
              active={classFilter === c._id}
              onPress={() => setClassFilter(c._id)}
            />
          ))}
        </ScrollView>
      )}

      {renderBody()}
    </View>
  );
}

function AssignmentCard({ item }: { item: AssignmentItem }) {
  const { assignment, state } = item;
  const pill = pillFor(item);
  const meta =
    item.submission && (state === "submitted" || state === "late" || state === "graded")
      ? `Nộp lúc ${formatDue(item.submission.submittedAt)}`
      : `Hạn: ${formatDue(assignment.dueDate)} · Điểm tối đa ${formatScore(assignment.maxScore)}`;
  return (
    <TouchableOpacity
      style={[ui.card, state === "overdue" && local.cardOverdue]}
      onPress={() => router.push(`/assignments/${assignment._id}`)}
      accessibilityRole="button"
      accessibilityLabel={`${assignment.title}, ${pill.label}`}
    >
      <View style={local.cardTop}>
        <Text style={local.cardClass} numberOfLines={1}>
          {assignment.className} · {typeLabel(assignment.type)}
        </Text>
        <Pill pill={pill} />
      </View>
      <Text style={local.cardTitle}>{assignment.title}</Text>
      <Text style={local.cardMeta}>{meta}</Text>
    </TouchableOpacity>
  );
}

function Chip({ label, active, onPress }: { label: string; active: boolean; onPress: () => void }) {
  return (
    <TouchableOpacity
      onPress={onPress}
      style={[local.chip, active && local.chipActive]}
      accessibilityRole="button"
      accessibilityState={{ selected: active }}
    >
      <Text style={[local.chipText, active && local.chipTextActive]}>{label}</Text>
    </TouchableOpacity>
  );
}

function Stat({ value, label, color }: { value: string; label: string; color?: string }) {
  return (
    <View style={local.stat}>
      <Text style={[local.statValue, color ? { color } : null]}>{value}</Text>
      <Text style={local.statLabel}>{label}</Text>
    </View>
  );
}

// ---------------- Teacher ----------------

function TeacherAssignments() {
  const [rows, setRows] = useState<TeacherAssignmentRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [flash, setFlashText] = useState<string | null>(null);
  const flashTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const load = useCallback(async () => {
    try {
      setError(null);
      setRows(await fetchTeacherAssignments());
    } catch (e) {
      setError(friendlyError(e, "Không tải được danh sách bài đã giao."));
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  // Reload when coming back from the form or a deleted assignment
  useFocusEffect(
    useCallback(() => {
      load();
      const message = takeFlash();
      if (message) {
        setFlashText(message);
        if (flashTimer.current) clearTimeout(flashTimer.current);
        flashTimer.current = setTimeout(() => setFlashText(null), 3000);
      }
    }, [load]),
  );

  useEffect(
    () => () => {
      if (flashTimer.current) clearTimeout(flashTimer.current);
    },
    [],
  );

  const sections = useMemo(() => {
    const groups = new Map<string, { title: string; data: TeacherAssignmentRow[] }>();
    rows.forEach((r) => {
      const key = r.assignment.classId;
      if (!groups.has(key)) groups.set(key, { title: r.assignment.className, data: [] });
      groups.get(key)!.data.push(r);
    });
    return Array.from(groups.values()).map((g) => ({
      ...g,
      data: g.data.sort((a, b) => b.assignment.dueDate.getTime() - a.assignment.dueDate.getTime()),
    }));
  }, [rows]);

  return (
    <View style={local.container}>
      <ScreenHeader
        title="Bài tập đã giao"
        subtitle="Chọn một bài để xem bài nộp và chấm điểm"
        right={
          <TouchableOpacity
            onPress={() => router.push("/assignments/form" as any)}
            style={ui.headerAction}
            accessibilityRole="button"
            accessibilityLabel="Giao bài mới"
          >
            <Ionicons name="add" size={18} color={colors.white} />
            <Text style={ui.headerActionText}>Giao bài</Text>
          </TouchableOpacity>
        }
      />
      {flash && (
        <View style={local.flash} accessibilityLiveRegion="polite">
          <Ionicons name="checkmark-circle" size={18} color={colors.green} />
          <Text style={local.flashText}>{flash}</Text>
        </View>
      )}
      {loading ? (
        <LoadingState />
      ) : error ? (
        <MessageState
          icon="cloud-offline-outline"
          title="Không tải được bài tập"
          text={error}
          actionLabel="Thử lại"
          onAction={() => {
            setLoading(true);
            load();
          }}
        />
      ) : (
        <SectionList
          sections={sections}
          keyExtractor={(r) => r.assignment._id}
          contentContainerStyle={local.list}
          stickySectionHeadersEnabled={false}
          refreshControl={
            <RefreshControl
              refreshing={refreshing}
              onRefresh={() => {
                setRefreshing(true);
                load();
              }}
            />
          }
          renderSectionHeader={({ section }) => (
            <Text style={[ui.sectionLabel, { marginTop: 6 }]}>{section.title}</Text>
          )}
          renderItem={({ item }) => <TeacherRow row={item} />}
          ListEmptyComponent={
            <MessageState
              icon="document-text-outline"
              title="Chưa có bài tập nào cho các lớp bạn dạy"
              text="Bấm “Giao bài” để giao bài đầu tiên cho lớp."
              actionLabel="Giao bài"
              onAction={() => router.push("/assignments/form" as any)}
            />
          }
        />
      )}
    </View>
  );
}

function TeacherRow({ row }: { row: TeacherAssignmentRow }) {
  const { assignment } = row;
  const myId = useAuthStore((s) => s.user?._id);
  const byColleague =
    !!assignment.createdById && !!myId && assignment.createdById !== String(myId);
  const counts =
    row.submitted === undefined
      ? "Chưa tải được số bài nộp"
      : `Đã nộp ${row.submitted}${row.classSize !== undefined ? `/${row.classSize}` : ""} · Đã chấm ${row.graded ?? 0}${row.late ? ` · ${row.late} nộp muộn` : ""}`;
  return (
    <TouchableOpacity
      style={ui.card}
      onPress={() => router.push(`/assignments/submissions/${assignment._id}`)}
      accessibilityRole="button"
    >
      <View style={local.cardTop}>
        <Text style={local.cardClass}>{typeLabel(assignment.type)}</Text>
        <Ionicons name="chevron-forward" size={18} color={colors.muted} />
      </View>
      <Text style={local.cardTitle}>{assignment.title}</Text>
      <Text style={local.cardMeta}>Hạn: {formatDue(assignment.dueDate)}</Text>
      {byColleague && (
        <Text style={local.cardMeta}>Giao bởi {assignment.teacherName || "giáo viên khác"}</Text>
      )}
      <Text style={local.counts}>{counts}</Text>
    </TouchableOpacity>
  );
}

const local = StyleSheet.create({
  container: { flex: 1, backgroundColor: COLORS.background },
  controls: { paddingHorizontal: 16, paddingTop: 12 },
  chipsScroll: { flexGrow: 0 },
  chips: { paddingHorizontal: 16, paddingTop: 12, gap: 8 },
  chip: {
    minHeight: 44,
    paddingHorizontal: 14,
    borderRadius: 18,
    borderWidth: 1,
    borderColor: colors.line,
    backgroundColor: colors.white,
    justifyContent: "center",
  },
  chipActive: { backgroundColor: COLORS.primary, borderColor: COLORS.primary },
  chipText: { fontSize: 13, color: colors.ink },
  chipTextActive: { color: colors.white, fontWeight: "600" },
  list: { padding: 16, gap: 10, flexGrow: 1 },
  cardOverdue: { borderWidth: 1, borderColor: colors.redSoft },
  cardTop: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    gap: 8,
  },
  cardClass: { flex: 1, fontSize: 12, fontWeight: "600", color: COLORS.primary },
  cardTitle: { fontSize: 16, fontWeight: "700", color: COLORS.text },
  cardMeta: { fontSize: 13, color: COLORS.muted },
  counts: { fontSize: 13, fontWeight: "600", color: colors.ink },
  statsRow: { flexDirection: "row", gap: 8 },
  stat: { flex: 1, backgroundColor: colors.white, borderRadius: 14, padding: 12, gap: 2 },
  statValue: { fontSize: 22, fontWeight: "800", color: COLORS.text },
  statLabel: { fontSize: 12, color: COLORS.muted },
  warning: {
    backgroundColor: colors.amberSoft,
    color: colors.amber,
    borderRadius: 12,
    padding: 10,
    fontSize: 13,
  },
  hint: { fontSize: 12, color: COLORS.muted, lineHeight: 18 },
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
