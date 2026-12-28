import {
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
  ScrollView,
} from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { useChildrenStore, ChildInfo } from "@/lib/stores/children-store";
import { useEnsureChildren } from "@/lib/children/use-ensure-children";
import { colors } from "@/lib/theme/colors";

interface ChildSelectorProps {
  onChildChange?: (child: ChildInfo) => void;
}

export default function ChildSelector({ onChildChange }: ChildSelectorProps) {
  const { children, selectedChild, setSelectedChild } = useChildrenStore();
  useEnsureChildren();

  const archivedNote = selectedChild?.archivedAt ? (
    <View style={styles.archivedNote}>
      <Ionicons name="archive-outline" size={16} color={colors.muted} />
      <Text style={styles.archivedText}>
        Hồ sơ của {selectedChild.name} đã được lưu trữ, chỉ xem lại dữ liệu cũ.
      </Text>
    </View>
  ) : null;

  if (children.length <= 1) return archivedNote;

  const handleSelect = (child: ChildInfo) => {
    setSelectedChild(child);
    onChildChange?.(child);
  };

  return (
    <>
    <View style={styles.container}>
      <Text style={styles.label}>Chọn con:</Text>
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        contentContainerStyle={styles.scroll}
      >
        {children.map((child) => {
          const isSelected = selectedChild?._id === child._id;
          const label = child.archivedAt ? `${child.name} (đã lưu trữ)` : child.name;
          return (
            <TouchableOpacity
              key={child._id}
              style={[styles.chip, isSelected && styles.chipSelected]}
              onPress={() => handleSelect(child)}
              activeOpacity={0.7}
            >
              {isSelected ? (
                <View style={styles.chipOn}>
                  <Ionicons name="person" size={14} color={colors.white} />
                  <Text style={styles.chipTextSelected}>{label}</Text>
                </View>
              ) : (
                <View style={styles.chipInner}>
                  <Ionicons name="person-outline" size={14} color={colors.muted} />
                  <Text style={styles.chipText}>{label}</Text>
                </View>
              )}
            </TouchableOpacity>
          );
        })}
      </ScrollView>
    </View>
    {archivedNote}
    </>
  );
}

const styles = StyleSheet.create({
  archivedNote: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    paddingHorizontal: 12,
    paddingVertical: 8,
    backgroundColor: colors.page,
    borderRadius: 12,
    marginHorizontal: 16,
    marginBottom: 8,
  },
  archivedText: { flex: 1, fontSize: 13, lineHeight: 18, color: colors.ink },
  container: {
    flexDirection: "row",
    alignItems: "center",
    paddingHorizontal: 16,
    paddingVertical: 8,
    backgroundColor: colors.white,
    borderRadius: 12,
    marginHorizontal: 16,
    marginBottom: 8,
  },
  label: {
    fontSize: 13,
    fontWeight: "600",
    color: colors.ink,
    marginRight: 8,
  },
  scroll: {
    flexDirection: "row",
    gap: 8,
  },
  chip: {
    borderRadius: 22,
    overflow: "hidden",
  },
  chipSelected: {},
  chipOn: {
    minHeight: 44,
    backgroundColor: colors.brand,
    flexDirection: "row",
    alignItems: "center",
    paddingHorizontal: 12,
    paddingVertical: 6,
    gap: 4,
    borderRadius: 22,
  },
  chipInner: {
    minHeight: 44,
    flexDirection: "row",
    alignItems: "center",
    paddingHorizontal: 12,
    paddingVertical: 6,
    gap: 4,
    backgroundColor: colors.white,
    borderRadius: 22,
    borderWidth: 1,
    borderColor: colors.line,
  },
  chipText: {
    fontSize: 13,
    fontWeight: "500",
    color: colors.muted,
  },
  chipTextSelected: {
    fontSize: 13,
    fontWeight: "600",
    color: colors.white,
  },
});
