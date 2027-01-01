import { View, Text, TouchableOpacity } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { classFillPercent, classSizeText, hasClassLimit } from "@/lib/format/numbers";
import { classSize } from "@/lib/classes/admin-class-list";
import { scheduleText } from "@/lib/classes/labels";
import { getSubjectLabel } from "@/lib/constants/subjects";
import { SubjectTile } from "@/components/ui/icons";
import type { Class } from "@/lib/stores";
import { colors } from "@/lib/theme/colors";
import { styles } from "./card-styles";

interface Props {
  item: Class;
  onOpen: () => void;
  /** Admin only */
  onEdit?: () => void;
}

export function ClassCard({ item, onOpen, onEdit }: Props) {
  return (
    <TouchableOpacity
      style={styles.classCard}
      activeOpacity={0.7}
      onPress={onOpen}
    >
      <View style={styles.classHeader}>
        <View style={styles.subjectIcon}>
          <SubjectTile subject={item.subject} size={48} off={!item.isActive} />
        </View>
        <View style={styles.classMainInfo}>
          <Text style={styles.className}>{item.name}</Text>
          <Text style={styles.classSubject}>
            {getSubjectLabel(item.subject)}
          </Text>
        </View>
        <View
          style={[
            styles.statusBadge,
            item.isActive ? styles.activeBadge : styles.inactiveBadge,
          ]}
        >
          <View
            style={[
              styles.statusDot,
              item.isActive ? styles.activeDot : styles.inactiveDot,
            ]}
          />
          <Text
            style={[
              styles.statusText,
              item.isActive ? styles.activeText : styles.inactiveText,
            ]}
          >
            {item.isActive ? "Đang học" : "Kết thúc"}
          </Text>
        </View>
      </View>

      <View style={styles.classDetails}>
        {item.schedule && item.schedule.length > 0 && (
          <View style={styles.detailRow}>
            <View style={styles.detailIconBg}>
              <Ionicons name="calendar-outline" size={14} color={colors.brand} />
            </View>
            <Text style={styles.detailText}>
              {scheduleText(item.schedule)}
            </Text>
          </View>
        )}

        <View style={styles.detailRow}>
          <View style={styles.detailIconBg}>
            <Ionicons name="people-outline" size={14} color={colors.green} />
          </View>
          <Text style={styles.detailText}>
            {classSizeText(classSize(item), item.maxStudents)} học sinh
          </Text>
          {hasClassLimit(item.maxStudents) && (
            <View style={styles.progressBarBg}>
              <View
                style={[
                  styles.progressBar,
                  {
                    width: `${classFillPercent(classSize(item), item.maxStudents)}%`,
                  },
                ]}
              />
            </View>
          )}
        </View>
      </View>

      <View style={styles.classFooter}>
        <TouchableOpacity
          style={styles.actionButton}
          onPress={onOpen}
        >
          <Ionicons
            name="information-circle-outline"
            size={18}
            color={colors.brand}
          />
          <Text style={styles.actionText}>Chi tiết</Text>
        </TouchableOpacity>
        {onEdit && (
          <>
            <View style={styles.actionDivider} />
            <TouchableOpacity
              style={styles.actionButton}
              onPress={onEdit}
            >
              <Ionicons name="create-outline" size={18} color={colors.amber} />
              <Text style={[styles.actionText, { color: colors.amber }]}>
                Sửa
              </Text>
            </TouchableOpacity>
          </>
        )}
      </View>
    </TouchableOpacity>
  );
}
