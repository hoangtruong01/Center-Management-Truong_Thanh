import { StyleSheet, Text, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { Chip, HomeCard, HomeRow } from "@/components/home/HomeCard";
import { IconTile } from "@/components/ui/icons";
import { PressScale } from "@/components/ui/PressScale";
import { callPhone } from "@/lib/call-phone";
import { CENTER_LINES } from "@/lib/guide/center";
import { LEARNING_LOOK, learningLine, type LearningNow } from "@/lib/learning/status";
import { colors } from "@/lib/theme/colors";

interface Props {
  now: LearningNow;
  name: string;
  /** Seen by a parent, not by the student. */
  parent: boolean;
}

/** Paused, left or finished: since when, and whom to call to come back. Nothing for a student who is learning. */
export function LearningCard({ now, name, parent }: Props) {
  if (now.status === "active") return null;
  return (
    <HomeCard title={parent ? "Việc học của con" : "Việc học của em"}>
      <HomeRow
        lead={<IconTile name="school" tone={LEARNING_LOOK[now.status].tone} />}
        title={name}
        detail={learningLine(now)}
        end={<Chip {...LEARNING_LOOK[now.status]} />}
      />
      <View style={styles.back}>
        <Text style={styles.ask}>{parent ? "Muốn cho con học lại?" : "Muốn học lại?"}</Text>
        <Text style={styles.text}>{CENTER_LINES.length ? "Gọi trung tâm để được xếp lớp." : "Liên hệ trung tâm để được xếp lớp."}</Text>
        {CENTER_LINES.map(({ label }) => (
          <PressScale key={label} onPress={() => callPhone(label)} style={styles.line} accessibilityLabel={`Gọi ${label}`}>
            <Ionicons name="call-outline" size={18} color={colors.brandDark} />
            <Text style={styles.number}>{label}</Text>
          </PressScale>
        ))}
      </View>
    </HomeCard>
  );
}

const styles = StyleSheet.create({
  back: { gap: 4, borderRadius: 14, padding: 12, backgroundColor: colors.brandSoft },
  ask: { fontSize: 15, fontWeight: "700", color: colors.ink },
  text: { fontSize: 14, lineHeight: 20, color: colors.ink },
  line: { flexDirection: "row", alignItems: "center", gap: 8, minHeight: 44 },
  number: { fontSize: 16, fontWeight: "700", color: colors.brandDark },
});
