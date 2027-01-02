import { StyleSheet, Text, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { markingText, stateOf, type Marking } from "@/lib/attendance/marking-time";
import { colors, tones, type Tone } from "@/lib/theme/colors";
import type { AttendanceRecordRow, AttendanceStatus } from "./AttendanceModal";

/** Read-only parts of the attendance sheet (ATT-02, ATT-06). */

const MARKS: Record<AttendanceStatus, { label: string; tone: Tone; icon: keyof typeof Ionicons.glyphMap }> = {
  present: { label: "Có mặt", tone: "green", icon: "checkmark" },
  late: { label: "Đi muộn", tone: "amber", icon: "time" },
  absent: { label: "Vắng", tone: "red", icon: "close" },
  excused: { label: "Có phép", tone: "violet", icon: "document-text-outline" },
};

interface NoteProps {
  marking: Marking;
  now: Date;
  /** The lesson was closed while the teacher was saving. */
  refused: boolean;
  /** Students whose choice is not saved. */
  unsaved: number;
  /** Those choices are on the phone, sent when the lesson is open again. */
  kept: boolean;
}

export function LockNote({ marking, now, refused, unsaved, kept }: NoteProps) {
  const paused = stateOf(marking, now) === "paused";
  const title = markingText(marking, now);
  return (
    <View style={styles.note} accessibilityRole="alert">
      <Ionicons name={paused ? "time-outline" : "lock-closed"} size={18} color={colors.ink} />
      <View style={styles.noteBody}>
        <Text style={styles.noteTitle}>{refused ? `Chưa lưu được. ${title}` : title}</Text>
        {!paused && <Text style={styles.noteText}>Cần sửa thì báo admin.</Text>}
        {unsaved > 0 && (
          <Text style={styles.noteText}>
            {!paused
              ? `Lựa chọn của bạn cho ${unsaved} em chưa được lưu, ghi ở dưới tên từng em để bạn báo admin.`
              : kept
                ? `Lựa chọn của bạn cho ${unsaved} em đã lưu trên máy và tự gửi khi mở lại. Bạn nhớ mở app lúc đó.`
                : `Lựa chọn của bạn cho ${unsaved} em vẫn giữ ở đây nhưng chưa lưu. Bấm "Lưu trên máy" để app tự gửi khi mở lại.`}
          </Text>
        )}
      </View>
    </View>
  );
}

export function ClosingNote({ text }: { text: string }) {
  return (
    <View style={styles.until}>
      <Ionicons name="lock-open-outline" size={16} color={colors.brandDark} />
      <Text style={styles.untilText}>{text}</Text>
    </View>
  );
}

/** What is saved for the student, instead of the buttons. */
export function SavedMark({ status }: { status: AttendanceStatus | null }) {
  const mark = status && MARKS[status];
  const tone = tones[mark ? mark.tone : "gray"];
  return (
    <View style={[styles.mark, { backgroundColor: tone.soft }]}>
      {mark && <Ionicons name={mark.icon} size={14} color={tone.color} />}
      <Text style={[styles.markText, { color: tone.color }]}>{mark ? mark.label : "Chưa điểm danh"}</Text>
    </View>
  );
}

export function UnsavedMark({ record, kept }: { record: AttendanceRecordRow; kept: boolean }) {
  if (!record.unsaved) return null;
  return <Text style={styles.unsaved}>Bạn chọn: {MARKS[record.unsaved].label} ({kept ? "chờ gửi" : "chưa lưu"})</Text>;
}

const styles = StyleSheet.create({
  note: {
    flexDirection: "row",
    gap: 10,
    paddingHorizontal: 16,
    paddingVertical: 12,
    backgroundColor: tones.gray.soft,
  },
  noteBody: { flex: 1, gap: 2 },
  noteTitle: { fontSize: 15, fontWeight: "700", color: colors.ink },
  noteText: { fontSize: 13, lineHeight: 18, color: colors.ink },
  until: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    paddingHorizontal: 16,
    paddingVertical: 10,
    backgroundColor: colors.brandSoft,
  },
  untilText: { flex: 1, fontSize: 13, color: colors.brandDark },
  mark: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    marginLeft: 8,
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 10,
  },
  markText: { fontSize: 13, fontWeight: "700" },
  unsaved: { marginTop: 2, fontSize: 13, fontWeight: "600", color: colors.amber },
});
