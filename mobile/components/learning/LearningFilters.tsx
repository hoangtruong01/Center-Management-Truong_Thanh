import { ScrollView, StyleSheet } from "react-native";
import { Segments } from "@/components/ui/Choice";
import { countText } from "@/lib/admin/overview";
import { LEARNING_LOOK } from "@/lib/learning/status";
import type { LearningFilter, LearningStatus } from "@/lib/learning/types";

const STATUSES: LearningStatus[] = ["active", "paused", "left", "graduated"];

/** Students by learning status, with the numbers of the server. */
export function LearningFilters({ counts, value, onChange }: { counts: Partial<Record<LearningStatus, number>>; value: LearningFilter; onChange: (v: LearningFilter) => void }) {
  return (
    <ScrollView horizontal showsHorizontalScrollIndicator={false} style={styles.scroll} contentContainerStyle={styles.content}>
      <Segments<LearningFilter>
        label="Lọc theo trạng thái học"
        options={[
          { value: "all", text: "Mọi trạng thái học" },
          ...STATUSES.map((s) => ({ value: s, text: `${LEARNING_LOOK[s].text} (${countText(counts[s])})` })),
        ]}
        value={value}
        onChange={onChange}
      />
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  scroll: { flexGrow: 0, marginBottom: 8 },
  content: { paddingHorizontal: 16 },
});
