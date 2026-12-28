import { useState, type ReactNode } from "react";
import { Platform, StyleSheet, Text, TouchableOpacity, View } from "react-native";
import DateTimePicker, { type DateTimePickerEvent } from "@react-native-community/datetimepicker";
import { Ionicons } from "@expo/vector-icons";
import type { LeaveLesson } from "@/lib/leave/api";
import { dayOf, lessonKey } from "@/lib/leave/form";
import { lessonText } from "@/lib/leave/text";
import { localDateKey } from "@/lib/schedule/cancelled-slots";
import { colors } from "@/lib/theme/colors";

export const Field = ({ label, note, error, children }: { label: string; note?: string; error?: string; children: ReactNode }) => (
  <View style={styles.field}>
    <Text style={styles.label}>
      {label}
      {note ? <Text style={styles.note}> {note}</Text> : null}
    </Text>
    {children}
    {error ? (
      <Text style={styles.error} accessibilityLiveRegion="polite">
        {error}
      </Text>
    ) : null}
  </View>
);

/** One row of round buttons, one chosen. */
export function Choices<T extends string>({ options, value, onChange }: { options: { key: T; label: string }[]; value: T | null; onChange: (key: T) => void }) {
  return (
    <View style={styles.choices} accessibilityRole="radiogroup">
      {options.map((o) => {
        const on = o.key === value;
        return (
          <TouchableOpacity
            key={o.key}
            onPress={() => onChange(o.key)}
            style={[styles.choice, on && styles.choiceOn]}
            accessibilityRole="radio"
            accessibilityState={{ checked: on }}
          >
            <Text style={[styles.choiceText, on && styles.choiceTextOn]}>{o.label}</Text>
          </TouchableOpacity>
        );
      })}
    </View>
  );
}

export const LessonChecks = ({ lessons, chosen, onToggle }: { lessons: LeaveLesson[]; chosen: ReadonlySet<string>; onToggle: (key: string) => void }) => (
  <View style={styles.checks}>
    {lessons.map((l, i) => {
      const key = lessonKey(l);
      const on = chosen.has(key);
      return (
        <TouchableOpacity
          key={key}
          onPress={() => onToggle(key)}
          style={[styles.check, i > 0 && styles.checkLine]}
          accessibilityRole="checkbox"
          accessibilityState={{ checked: on }}
          accessibilityLabel={`${lessonText(l.startTime)}, ${l.className}`}
        >
          <View style={[styles.tick, on && styles.tickOn]}>{on && <Ionicons name="checkmark" size={16} color={colors.white} />}</View>
          <View style={styles.words}>
            <Text style={styles.when}>{lessonText(l.startTime)}</Text>
            <Text style={styles.className}>{l.className}</Text>
          </View>
        </TouchableOpacity>
      );
    })}
  </View>
);

/** `value`, `min`, `max`: YYYY-MM-DD. */
export function DayField({ label, value, min, max, onChange }: { label: string; value: string; min: string; max?: string; onChange: (day: string) => void }) {
  const [open, setOpen] = useState(false);
  const shown = value.split("-").reverse().join("/");
  const pick = (event: DateTimePickerEvent, picked?: Date) => {
    if (Platform.OS !== "ios") setOpen(false);
    if (event.type === "set" && picked) onChange(localDateKey(picked));
  };
  return (
    <View style={styles.field}>
      <Text style={styles.label}>{label}</Text>
      <TouchableOpacity onPress={() => setOpen(true)} style={styles.input} accessibilityRole="button" accessibilityLabel={`${label} ${shown}`}>
        <Text style={styles.inputText}>{shown}</Text>
        <Ionicons name="calendar-outline" size={18} color={colors.muted} />
      </TouchableOpacity>
      {open && (
        <DateTimePicker
          value={dayOf(value)}
          mode="date"
          minimumDate={dayOf(min)}
          maximumDate={max ? dayOf(max) : undefined}
          display={Platform.OS === "ios" ? "spinner" : "default"}
          onChange={pick}
        />
      )}
      {open && Platform.OS === "ios" && (
        <TouchableOpacity onPress={() => setOpen(false)} style={styles.done} accessibilityRole="button">
          <Text style={styles.doneText}>Xong</Text>
        </TouchableOpacity>
      )}
    </View>
  );
}

export const styles = StyleSheet.create({
  field: { gap: 6 },
  label: { fontSize: 14, fontWeight: "600", color: colors.ink },
  note: { fontWeight: "500", color: colors.muted },
  error: { fontSize: 13, color: colors.red },
  choices: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
  choice: {
    minHeight: 44,
    borderRadius: 22,
    borderWidth: 1,
    borderColor: colors.line,
    backgroundColor: colors.white,
    paddingHorizontal: 16,
    alignItems: "center",
    justifyContent: "center",
  },
  choiceOn: { backgroundColor: colors.brand, borderColor: colors.brand },
  choiceText: { fontSize: 14, fontWeight: "600", color: colors.ink },
  choiceTextOn: { color: colors.white },
  checks: { backgroundColor: colors.white, borderWidth: 1, borderColor: colors.line, borderRadius: 12, overflow: "hidden" },
  check: { flexDirection: "row", alignItems: "center", gap: 12, minHeight: 56, paddingHorizontal: 14, paddingVertical: 8 },
  checkLine: { borderTopWidth: 1, borderTopColor: colors.line },
  tick: { width: 24, height: 24, borderRadius: 7, borderWidth: 2, borderColor: colors.muted, alignItems: "center", justifyContent: "center" },
  tickOn: { backgroundColor: colors.brand, borderColor: colors.brand },
  words: { flex: 1 },
  when: { fontSize: 15, fontWeight: "700", color: colors.ink },
  className: { fontSize: 13, color: colors.muted },
  input: {
    minHeight: 48,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 8,
    borderWidth: 1,
    borderColor: colors.line,
    borderRadius: 12,
    backgroundColor: colors.white,
    paddingHorizontal: 14,
    paddingVertical: 12,
  },
  inputText: { flex: 1, fontSize: 15, color: colors.ink },
  done: { alignSelf: "flex-end", minHeight: 44, justifyContent: "center", paddingHorizontal: 10 },
  doneText: { fontSize: 15, fontWeight: "700", color: colors.brandDark },
});
