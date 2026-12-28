import { useCallback, useEffect, useRef, useState } from "react";
import {
  ActivityIndicator,
  Alert,
  KeyboardAvoidingView,
  Platform,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from "react-native";
import { router, useLocalSearchParams } from "expo-router";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { useAuthStore } from "@/lib/stores/auth-store";
import { useChildrenStore } from "@/lib/stores/children-store";
import { useEnsureChildren } from "@/lib/children/use-ensure-children";
import { useNetworkStatus } from "@/lib/network-status";
import { friendlyError, hasErrorCode } from "@/lib/errors";
import {
  Assignment,
  fetchAssignment,
  fetchOwnSubmission,
  fetchStudentAssignments,
  formatDue,
  formatScore,
  formatShort,
  pillFor,
  stateOf,
  Submission,
  submitAssignment,
  SUBMISSION_CONTENT_MAX,
  STUDENT_FEEDBACK_ENABLED,
  SUBMISSION_MAX_FILES,
  typeLabel,
  UPLOAD_ENABLED,
} from "@/lib/assignments/api";
import { handedInText } from "@/lib/done-text";
import { openHomework } from "@/lib/home/cards";
import { addAction, celebrate } from "@/lib/stores/done-store";
import { SUBMISSION_FILE_MAX_MB } from "@/lib/assignments/files";
import { useSubmissionAttachments } from "@/lib/assignments/use-attachments";
import { AttachmentPicker, AttachmentRow } from "@/components/assignments/files";
import {
  COLORS,
  LoadingState,
  MessageState,
  Pill,
  ScreenHeader,
  styles as ui,
} from "@/components/assignments/ui";
import { colors } from "@/lib/theme/colors";

const draftKey = (userId: string, assignmentId: string) =>
  `assignment-draft:${userId}:${assignmentId}`;

export default function AssignmentDetailScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const user = useAuthStore((s) => s.user);
  const isParent = user?.role === "parent";
  const isStudent = user?.role === "student";
  const selectedChild = useChildrenStore((s) => s.selectedChild);
  const waitingForChild = useEnsureChildren();
  const studentId = isParent ? selectedChild?._id : user?._id;
  const offline = useNetworkStatus((s) => s.offline);

  const [assignment, setAssignment] = useState<Assignment | null>(null);
  const [submission, setSubmission] = useState<Submission | undefined>();
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [content, setContent] = useState("");
  const [submitting, setSubmitting] = useState(false);
  /** A second press before the button turns gray. */
  const sending = useRef(false);
  const draftLoaded = useRef(false);
  // Names of the files just submitted (the server does not send them back yet)
  const [fileNames, setFileNames] = useState<Record<string, string>>({});
  const attachments = useSubmissionAttachments(user?._id, id, UPLOAD_ENABLED && isStudent);

  const load = useCallback(async () => {
    // Without the child we cannot tell whether the work was handed in
    if (!id || waitingForChild) return;
    try {
      setError(null);
      const [a, s] = await Promise.all([
        fetchAssignment(id),
        studentId ? fetchOwnSubmission(studentId, id) : Promise.resolve(undefined),
      ]);
      setAssignment(a);
      setSubmission(s);
    } catch (e: any) {
      setError(
        e?.response?.status === 404
          ? "Không tìm thấy bài tập, hoặc bạn không có quyền xem bài này."
          : friendlyError(e, "Không tải được bài tập."),
      );
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [id, studentId, waitingForChild]);

  useEffect(() => {
    load();
  }, [load]);

  // Draft kept on the phone so a closed app or lost connection loses nothing
  useEffect(() => {
    if (!isStudent || !user?._id || !id) return;
    AsyncStorage.getItem(draftKey(user._id, id))
      .then((saved) => {
        if (saved) setContent((current) => current || saved);
      })
      .finally(() => {
        draftLoaded.current = true;
      });
  }, [isStudent, user?._id, id]);

  useEffect(() => {
    if (!isStudent || !user?._id || !id || !draftLoaded.current) return;
    const key = draftKey(user._id, id);
    const timer = setTimeout(() => {
      (content.trim() ? AsyncStorage.setItem(key, content) : AsyncStorage.removeItem(key)).catch(
        () => {},
      );
    }, 500);
    return () => clearTimeout(timer);
  }, [content, isStudent, user?._id, id]);

  // Already submitted (e.g. from another phone): files kept here are not needed
  const { clear: clearAttachments, items: attachmentItems } = attachments;
  useEffect(() => {
    if (submission && attachmentItems.length > 0) clearAttachments();
  }, [submission, attachmentItems.length, clearAttachments]);

  const doSubmit = async () => {
    if (!assignment || !user?._id || sending.current) return;
    sending.current = true;
    setSubmitting(true);
    try {
      const created = await submitAssignment({
        assignmentId: assignment._id,
        content,
        fileUrls: attachments.fileUrls,
      });
      const names: Record<string, string> = {};
      attachments.items.forEach((d) => {
        if (d.uploaded) names[d.uploaded.fileUrl] = d.uploaded.fileName;
      });
      setFileNames(names);
      setSubmission(created);
      AsyncStorage.removeItem(draftKey(user._id, assignment._id)).catch(() => {});
      attachments.clear();
      setContent("");
      const shown = celebrate({ ...handedInText(assignment, created), actions: [{ label: "Xem lại bài" }] });
      // Only an offer: nothing is said when it cannot be loaded
      fetchStudentAssignments(user._id)
        .then(({ items }) => {
          const next = openHomework(items).find((i) => i.assignment._id !== assignment._id)?.assignment._id;
          if (next)
            addAction(shown, {
              label: "Bài tiếp theo",
              onPress: () => router.replace({ pathname: "/assignments/[id]", params: { id: next } }),
            });
        })
        .catch(() => {});
    } catch (e: any) {
      // Submitted already (e.g. from another phone): show that submission
      // Backend code once available; English text kept as a fallback.
      if (
        e?.response?.status === 400 &&
        hasErrorCode(e, "ALREADY_SUBMITTED", /already submitted/i)
      ) {
        Alert.alert("Bài này đã được nộp", "Bài nộp trước đó được hiển thị bên dưới.");
        load();
        return;
      }
      Alert.alert(
        "Chưa nộp được bài",
        `${friendlyError(e, "Vui lòng thử lại.")}\nBài làm vẫn được giữ trên máy.`,
      );
    } finally {
      sending.current = false;
      setSubmitting(false);
    }
  };

  const confirmSubmit = () => {
    if (attachments.uploading) {
      Alert.alert("Đang tải tệp lên", "Em đợi tải xong rồi hãy nộp bài.");
      return;
    }
    if (attachments.failed > 0) {
      Alert.alert(
        "Còn tệp chưa tải lên được",
        "Em hãy tải lại hoặc bỏ tệp đó trước khi nộp bài.",
      );
      return;
    }
    if (!content.trim() && attachments.fileUrls.length === 0) {
      Alert.alert(
        "Chưa có bài làm",
        UPLOAD_ENABLED
          ? "Em hãy nhập bài làm hoặc đính kèm ảnh/file trước khi nộp."
          : "Em hãy nhập bài làm trước khi nộp.",
      );
      return;
    }
    Alert.alert(
      "Nộp bài?",
      "Sau khi nộp sẽ không sửa được bài làm.",
      [
        { text: "Xem lại", style: "cancel" },
        { text: "Nộp bài", onPress: doSubmit },
      ],
    );
  };

  if (loading) {
    return (
      <View style={local.container}>
        <ScreenHeader title="Chi tiết bài tập" />
        <LoadingState />
      </View>
    );
  }

  if (error || !assignment) {
    return (
      <View style={local.container}>
        <ScreenHeader title="Chi tiết bài tập" />
        <MessageState
          icon="alert-circle-outline"
          title="Không mở được bài tập"
          text={error || undefined}
          actionLabel="Thử lại"
          onAction={() => {
            setLoading(true);
            load();
          }}
        />
      </View>
    );
  }

  const state = stateOf(assignment, submission);
  const canSubmit = isStudent && !submission;
  const childName = selectedChild?.name || "Con";

  return (
    <KeyboardAvoidingView
      style={local.container}
      behavior={Platform.OS === "ios" ? "padding" : undefined}
    >
      <ScreenHeader title="Chi tiết bài tập" />
      <ScrollView
        contentContainerStyle={local.content}
        keyboardShouldPersistTaps="handled"
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={() => {
              setRefreshing(true);
              load();
            }}
          />
        }
      >
        {canSubmit && state === "overdue" && (
          <Text style={local.banner}>
            Đã quá hạn. Em vẫn nộp được, bài sẽ được ghi là nộp muộn.
          </Text>
        )}

        <View style={ui.card}>
          <Pill
            pill={{
              label: `${typeLabel(assignment.type)} · ${assignment.className}`,
              tone: "brand",
            }}
          />
          <Text style={local.title}>{assignment.title}</Text>
          <Text style={local.meta}>
            {[
              assignment.teacherName,
              `Hạn ${formatDue(assignment.dueDate)}`,
              `Tối đa ${formatScore(assignment.maxScore)} điểm`,
            ]
              .filter(Boolean)
              .join(" · ")}
          </Text>
          {assignment.description ? (
            <Text style={local.body}>{assignment.description}</Text>
          ) : null}
          {assignment.attachments.map((url, i) => (
            <AttachmentRow key={url} url={url} index={i} />
          ))}
        </View>

        {submission ? (
          <SubmissionView
            assignment={assignment}
            submission={submission}
            ownerLabel={isParent ? `Bài ${childName} đã nộp` : "Bài em đã nộp"}
            fileNames={fileNames}
          />
        ) : isParent && !selectedChild ? (
          <View style={ui.card}>
            <Text style={local.meta}>Chưa xem được bài của con. Hãy kéo xuống để tải lại.</Text>
          </View>
        ) : isParent ? (
          <View style={[ui.card, local.row]}>
            <Pill pill={pillFor({ assignment, state })} />
            <Text style={local.meta}>{childName} chưa nộp bài này</Text>
          </View>
        ) : canSubmit ? (
          <View style={ui.card}>
            <Text style={local.sectionTitle}>Bài làm của em</Text>
            {UPLOAD_ENABLED && (
              <Text style={local.meta}>Trả lời (không bắt buộc nếu đã đính kèm ảnh/file)</Text>
            )}
            <TextInput
              value={content}
              onChangeText={setContent}
              placeholder="Nhập bài làm…"
              placeholderTextColor={colors.muted}
              multiline
              maxLength={SUBMISSION_CONTENT_MAX}
              style={local.input}
              textAlignVertical="top"
              accessibilityLabel="Bài làm"
            />
            <Text style={local.counter}>
              {content.length}/{SUBMISSION_CONTENT_MAX} ký tự
              {UPLOAD_ENABLED ? "" : " · Bài đang làm được lưu nháp trên máy."}
            </Text>
            {UPLOAD_ENABLED && (
              <>
                <AttachmentPicker attachments={attachments} disabled={offline || submitting} />
                <Text style={local.counter}>
                  Tối đa {SUBMISSION_MAX_FILES} ảnh hoặc file, mỗi file đến{" "}
                  {SUBMISSION_FILE_MAX_MB} MB. Bài đang làm được lưu nháp trên máy.
                </Text>
              </>
            )}
            {!UPLOAD_ENABLED && (
              <Text style={local.note}>
                Gửi kèm ảnh hoặc file bài làm sẽ có trong bản cập nhật tới.
              </Text>
            )}
          </View>
        ) : null}
      </ScrollView>

      {canSubmit && (
        <View style={local.footer}>
          <TouchableOpacity
            onPress={confirmSubmit}
            disabled={submitting || offline}
            style={[local.submit, (submitting || offline) && local.submitDisabled]}
            accessibilityRole="button"
            accessibilityState={{ disabled: submitting || offline }}
          >
            {submitting ? (
              <ActivityIndicator color={colors.white} />
            ) : (
              <Text style={local.submitText}>Nộp bài</Text>
            )}
          </TouchableOpacity>
          <Text style={local.footerNote}>
            {offline
              ? "Mất kết nối máy chủ. Bài làm vẫn được giữ, nộp lại khi có mạng."
              : attachments.uploading
                ? "Đang tải tệp lên, đợi xong rồi hãy nộp bài."
                : "Nộp rồi sẽ không sửa được bài làm."}
          </Text>
        </View>
      )}
    </KeyboardAvoidingView>
  );
}

function SubmissionView({
  assignment,
  submission,
  ownerLabel,
  fileNames,
}: {
  assignment: Assignment;
  submission: Submission;
  ownerLabel: string;
  fileNames?: Record<string, string>;
}) {
  const max = submission.maxScore ?? assignment.maxScore;
  return (
    <>
      {submission.graded ? (
        <View style={[ui.card, local.scoreCard]}>
          <View style={local.scoreCircle}>
            <Text style={local.scoreValue}>{formatScore(submission.grade ?? 0)}</Text>
            <Text style={local.scoreMax}>/ {formatScore(max)}</Text>
          </View>
          <View style={{ flex: 1, gap: 4 }}>
            <Text style={local.sectionTitle}>Đã chấm</Text>
            <Text style={local.meta}>
              {submission.status === "late" ? "Nộp muộn" : "Nộp đúng hạn"} lúc{" "}
              {formatShort(submission.submittedAt)}
            </Text>
          </View>
        </View>
      ) : null}
      {submission.graded && STUDENT_FEEDBACK_ENABLED && submission.feedback ? (
        <View style={[ui.card, local.feedbackCard]}>
          <Text style={local.sectionTitle}>Nhận xét của giáo viên</Text>
          <Text style={local.body}>{submission.feedback}</Text>
        </View>
      ) : null}
      {submission.graded ? null : (
        <View style={[ui.card, local.row]}>
          <Pill
            pill={
              submission.status === "late"
                ? { label: "Nộp muộn", tone: "amber" }
                : { label: "Đã nộp", tone: "green" }
            }
          />
          <Text style={[local.meta, { flex: 1 }]}>
            Nộp lúc {formatShort(submission.submittedAt)} · Đang chờ giáo viên chấm
          </Text>
        </View>
      )}

      <View style={ui.card}>
        <Text style={local.sectionTitle}>{ownerLabel}</Text>
        {submission.content ? <Text style={local.body}>{submission.content}</Text> : null}
        {submission.fileUrls.map((url, i) => (
          <AttachmentRow
            key={url}
            url={url}
            index={i}
            name={fileNames?.[url] || submission.fileNames[url]}
            size={submission.fileSizes[url]}
          />
        ))}
        {!submission.content && submission.fileUrls.length === 0 ? (
          <Text style={local.meta}>Không có nội dung.</Text>
        ) : null}
      </View>
    </>
  );
}

const local = StyleSheet.create({
  container: { flex: 1, backgroundColor: COLORS.background },
  content: { padding: 16, gap: 10, paddingBottom: 24 },
  banner: {
    backgroundColor: colors.amberSoft,
    color: colors.amber,
    borderRadius: 12,
    padding: 12,
    fontSize: 13,
    lineHeight: 19,
  },
  title: { fontSize: 18, fontWeight: "700", color: COLORS.text },
  meta: { fontSize: 13, color: COLORS.muted },
  body: { fontSize: 14, color: colors.ink, lineHeight: 21 },
  sectionTitle: { fontSize: 15, fontWeight: "700", color: COLORS.text },
  row: { flexDirection: "row", alignItems: "center", gap: 10 },
  input: {
    minHeight: 140,
    borderWidth: 1,
    borderColor: colors.line,
    borderRadius: 10,
    padding: 10,
    fontSize: 15,
    color: COLORS.text,
  },
  counter: { fontSize: 12, color: COLORS.muted },
  note: {
    fontSize: 12,
    color: colors.brandDark,
    backgroundColor: colors.brandSoft,
    borderRadius: 8,
    padding: 8,
  },
  scoreCard: { flexDirection: "row", alignItems: "center", gap: 16 },
  feedbackCard: { borderLeftWidth: 4, borderLeftColor: colors.green },
  scoreCircle: {
    width: 84,
    height: 84,
    borderRadius: 42,
    backgroundColor: colors.greenSoft,
    alignItems: "center",
    justifyContent: "center",
  },
  scoreValue: { fontSize: 28, fontWeight: "800", color: colors.green },
  scoreMax: { fontSize: 12, color: colors.green },
  footer: {
    backgroundColor: colors.white,
    paddingHorizontal: 16,
    paddingTop: 12,
    paddingBottom: 20,
    borderTopWidth: 1,
    borderTopColor: COLORS.border,
    gap: 6,
  },
  submit: {
    minHeight: 50,
    borderRadius: 12,
    backgroundColor: COLORS.primary,
    alignItems: "center",
    justifyContent: "center",
  },
  submitDisabled: { opacity: 0.5 },
  submitText: { color: colors.white, fontSize: 16, fontWeight: "700" },
  footerNote: { fontSize: 12, color: COLORS.muted, textAlign: "center" },
});
