import { useCallback, useEffect, useState } from "react";
import {
  ActivityIndicator,
  Alert,
  KeyboardAvoidingView,
  Platform,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from "react-native";
import { router, useLocalSearchParams } from "expo-router";
import { AttachmentRow } from "@/components/assignments/files";
import { useNetworkStatus } from "@/lib/network-status";
import { friendlyError, hasErrorCode } from "@/lib/errors";
import {
  AssignmentSubmissions,
  fetchAssignmentSubmissions,
  formatScore,
  formatShort,
  gradeErrorMessage,
  gradeSubmission,
  REGRADE_ENABLED,
} from "@/lib/assignments/api";
import {
  MSG_SCORE_REQUIRED,
  parseScore,
  scoreError as scoreErrorFor,
} from "@/lib/assignments/score";
import {
  COLORS,
  LoadingState,
  MessageState,
  ScreenHeader,
  styles as ui,
} from "@/components/assignments/ui";
import { showDone } from "@/lib/stores/done-store";
import { colors } from "@/lib/theme/colors";


export default function GradeSubmissionScreen() {
  const { submissionId, assignmentId } = useLocalSearchParams<{
    submissionId: string;
    assignmentId: string;
  }>();
  const offline = useNetworkStatus((s) => s.offline);

  const [data, setData] = useState<AssignmentSubmissions | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [scoreText, setScoreText] = useState("");
  const [feedback, setFeedback] = useState("");
  const [saving, setSaving] = useState(false);
  // Changing the grade of a submission already graded
  const [editing, setEditing] = useState(false);

  const load = useCallback(async () => {
    if (!assignmentId) return;
    try {
      setError(null);
      setData(await fetchAssignmentSubmissions(assignmentId));
    } catch (e) {
      setError(friendlyError(e, "Không tải được bài nộp."));
    } finally {
      setLoading(false);
    }
  }, [assignmentId]);

  useEffect(() => {
    load();
  }, [load]);

  // Fresh form for each submission
  useEffect(() => {
    setScoreText("");
    setFeedback("");
    setEditing(false);
  }, [submissionId]);

  if (loading || !data) {
    return (
      <View style={local.container}>
        <ScreenHeader title="Chấm bài" />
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

  const { assignment, submissions, grades } = data;
  const index = submissions.findIndex((s) => s._id === submissionId);
  const submission = submissions[index];
  if (!submission) {
    return (
      <View style={local.container}>
        <ScreenHeader title="Chấm bài" />
        <MessageState icon="alert-circle-outline" title="Không tìm thấy bài nộp" />
      </View>
    );
  }

  const max = assignment.maxScore;
  const grade = grades.get(submission.studentId);
  const currentScore = grade?.score ?? submission.grade ?? 0;
  const currentFeedback = grade?.feedback ?? submission.feedback ?? "";
  const regrading = submission.graded && editing;
  const showForm = !submission.graded || regrading;
  const score = parseScore(scoreText);
  // Same rules as the server: number, ≤ 2 decimals, 0 … maxScore.
  const scoreError = scoreErrorFor(scoreText, max);

  const goTo = (id: string) =>
    router.replace(`/assignments/grade/${id}?assignmentId=${assignment._id}`);

  const previous = index > 0 ? submissions[index - 1] : undefined;
  const nextUngraded = submissions.find((s, i) => i !== index && !s.graded);

  const save = async () => {
    if (scoreText.trim() === "" || scoreError) {
      Alert.alert("Chưa lưu được", scoreError || MSG_SCORE_REQUIRED);
      return;
    }
    setSaving(true);
    try {
      const result = await gradeSubmission({
        submissionId: submission._id,
        score,
        feedback,
        regrade: regrading,
      });
      if (regrading) {
        const before = result.previousScore ?? currentScore;
        showDone(`Đã đổi điểm từ ${formatScore(before)} thành ${formatScore(score)} trên ${formatScore(max)}`);
        setEditing(false);
        load();
        return;
      }
      if (nextUngraded) {
        // The next screen loads fresh data, this one included as graded
        goTo(nextUngraded._id);
        showDone(`Đã lưu điểm của ${submission.studentName || "học sinh"}`);
      } else {
        router.back();
        showDone("Đã lưu điểm, đã chấm hết các bài nộp");
      }
    } catch (e: any) {
      // Server without regrade: ALREADY_GRADED (English text kept as a fallback).
      if (hasErrorCode(e, "ALREADY_GRADED", /already been graded/i)) {
        Alert.alert("Bài này đã được chấm", "Điểm đã có được hiển thị bên dưới.");
        setEditing(false);
        load();
      } else {
        Alert.alert(
          "Chưa lưu được điểm",
          gradeErrorMessage(e) ?? friendlyError(e, "Vui lòng thử lại."),
        );
      }
    } finally {
      setSaving(false);
    }
  };

  return (
    <KeyboardAvoidingView
      style={local.container}
      behavior={Platform.OS === "ios" ? "padding" : undefined}
    >
      <ScreenHeader
        title={`Chấm bài: ${submission.studentName || "Học sinh"}`}
        subtitle={`${submission.status === "late" ? "Nộp muộn" : "Nộp đúng hạn"} ${formatShort(submission.submittedAt)}`}
      />
      <ScrollView contentContainerStyle={local.content} keyboardShouldPersistTaps="handled">
        <View style={ui.card}>
          <Text style={local.sectionTitle}>Bài làm</Text>
          {submission.content ? <Text style={local.body}>{submission.content}</Text> : null}
          {submission.fileUrls.map((url, i) => (
            <AttachmentRow
              key={url}
              url={url}
              index={i}
              name={submission.fileNames[url]}
              size={submission.fileSizes[url]}
            />
          ))}
          {!submission.content && submission.fileUrls.length === 0 ? (
            <Text style={local.muted}>Không có nội dung.</Text>
          ) : null}
        </View>

        {!showForm ? (
          <View style={ui.card}>
            <Text style={local.sectionTitle}>
              Điểm: {formatScore(currentScore)} / {formatScore(max)}
            </Text>
            {currentFeedback ? <Text style={local.body}>{currentFeedback}</Text> : null}
            {REGRADE_ENABLED ? (
              <TouchableOpacity
                onPress={() => {
                  setScoreText(formatScore(currentScore));
                  setFeedback(currentFeedback);
                  setEditing(true);
                }}
                disabled={offline}
                style={[local.editButton, offline && local.disabled]}
                accessibilityRole="button"
              >
                <Text style={local.editText}>Sửa điểm</Text>
              </TouchableOpacity>
            ) : (
              <Text style={local.muted}>Sửa điểm sẽ có khi hệ thống hỗ trợ.</Text>
            )}
          </View>
        ) : (
          <View style={ui.card}>
            {regrading && (
              <Text style={local.regradeNote}>
                Điểm hiện tại: {formatScore(currentScore)}/{formatScore(max)}. Lưu sẽ thay điểm
                cũ.
              </Text>
            )}
            <Text style={local.sectionTitle} nativeID="scoreLabel">
              Điểm (tối đa {formatScore(max)})
            </Text>
            <View style={local.scoreRow}>
              <TextInput
                value={scoreText}
                onChangeText={setScoreText}
                keyboardType="decimal-pad"
                style={[local.scoreInput, scoreError ? local.inputError : null]}
                accessibilityLabelledBy="scoreLabel"
                accessibilityLabel="Điểm"
                placeholder="0"
                placeholderTextColor={colors.muted}
              />
              <Text style={local.muted}>/ {formatScore(max)}</Text>
            </View>
            {scoreError ? <Text style={local.error}>{scoreError}</Text> : null}
            <Text style={local.sectionTitle}>Nhận xét</Text>
            <TextInput
              value={feedback}
              onChangeText={setFeedback}
              multiline
              textAlignVertical="top"
              style={local.feedback}
              placeholder="Nhận xét cho học sinh (không bắt buộc)"
              placeholderTextColor={colors.muted}
              accessibilityLabel="Nhận xét"
            />
          </View>
        )}
      </ScrollView>

      <View style={local.footer}>
        {regrading ? (
          <TouchableOpacity
            onPress={() => setEditing(false)}
            disabled={saving}
            style={local.secondary}
            accessibilityRole="button"
          >
            <Text style={local.secondaryText}>Hủy sửa</Text>
          </TouchableOpacity>
        ) : (
          <TouchableOpacity
            onPress={() => previous && goTo(previous._id)}
            disabled={!previous}
            style={[local.secondary, !previous && local.disabled]}
            accessibilityRole="button"
          >
            <Text style={local.secondaryText}>Bài trước</Text>
          </TouchableOpacity>
        )}
        {!showForm ? (
          <TouchableOpacity
            onPress={() => (nextUngraded ? goTo(nextUngraded._id) : router.back())}
            style={local.primary}
            accessibilityRole="button"
          >
            <Text style={local.primaryText}>{nextUngraded ? "Bài chưa chấm tiếp" : "Xong"}</Text>
          </TouchableOpacity>
        ) : (
          <TouchableOpacity
            onPress={save}
            disabled={saving || offline}
            style={[local.primary, (saving || offline) && local.disabled]}
            accessibilityRole="button"
          >
            {saving ? (
              <ActivityIndicator color={colors.white} />
            ) : (
              <Text style={local.primaryText}>
                {offline
                  ? "Mất kết nối"
                  : regrading
                    ? "Lưu điểm mới"
                    : nextUngraded
                      ? "Lưu và chấm bài tiếp"
                      : "Lưu điểm"}
              </Text>
            )}
          </TouchableOpacity>
        )}
      </View>
    </KeyboardAvoidingView>
  );
}

const local = StyleSheet.create({
  container: { flex: 1, backgroundColor: COLORS.background },
  content: { padding: 16, gap: 10, paddingBottom: 24 },
  sectionTitle: { fontSize: 15, fontWeight: "700", color: COLORS.text },
  body: { fontSize: 14, color: colors.ink, lineHeight: 21 },
  muted: { fontSize: 13, color: COLORS.muted },
  scoreRow: { flexDirection: "row", alignItems: "center", gap: 10 },
  scoreInput: {
    width: 96,
    height: 48,
    borderWidth: 1,
    borderColor: colors.brand,
    borderRadius: 10,
    fontSize: 20,
    fontWeight: "700",
    textAlign: "center",
    color: COLORS.text,
  },
  inputError: { borderColor: colors.red },
  error: { fontSize: 13, color: colors.red },
  feedback: {
    minHeight: 96,
    borderWidth: 1,
    borderColor: colors.line,
    borderRadius: 10,
    padding: 10,
    fontSize: 14,
    color: COLORS.text,
  },
  footer: {
    flexDirection: "row",
    gap: 10,
    backgroundColor: colors.white,
    paddingHorizontal: 16,
    paddingTop: 12,
    paddingBottom: 20,
    borderTopWidth: 1,
    borderTopColor: COLORS.border,
  },
  secondary: {
    flex: 1,
    minHeight: 50,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: colors.line,
    alignItems: "center",
    justifyContent: "center",
  },
  secondaryText: { fontSize: 15, fontWeight: "600", color: colors.ink },
  primary: {
    flex: 2,
    minHeight: 50,
    borderRadius: 12,
    backgroundColor: COLORS.primary,
    alignItems: "center",
    justifyContent: "center",
  },
  primaryText: { fontSize: 15, fontWeight: "700", color: colors.white },
  disabled: { opacity: 0.5 },
  editButton: {
    alignSelf: "flex-start",
    minHeight: 44,
    paddingHorizontal: 16,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: colors.brandSoft,
    backgroundColor: colors.brandSoft,
    alignItems: "center",
    justifyContent: "center",
  },
  editText: { fontSize: 14, fontWeight: "600", color: colors.brandDark },
  regradeNote: {
    fontSize: 13,
    color: colors.amber,
    backgroundColor: colors.amberSoft,
    borderRadius: 8,
    padding: 10,
  },
});
