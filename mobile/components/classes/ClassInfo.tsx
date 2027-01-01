import { View, Text, TouchableOpacity } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { classSizeText } from "@/lib/format/numbers";
import { classSize } from "@/lib/classes/admin-class-list";
import {
  branchName,
  DAYS_OF_WEEK,
  DAYS_OF_WEEK_FULL,
  teacherName,
} from "@/lib/classes/labels";
import { getSubjectLabel, getSubjectStyle } from "@/lib/constants/subjects";
import { SubjectTile } from "@/components/ui/icons";
import { IconText } from "@/components/ui/IconText";
import type { Class } from "@/lib/stores";
import { colors } from "@/lib/theme/colors";
import { styles } from "./info-styles";

interface Props {
  selectedClass: Class;
  onOpenStudents: () => void;
}

export function ClassInfo({ selectedClass, onOpenStudents }: Props) {
  return (
    <>
      {/* Class Header */}
      <View style={styles.detailHeader}>
        <View style={styles.detailHeaderIconBg}>
          <SubjectTile subject={selectedClass.subject} size={72} />
        </View>
        <Text style={styles.detailClassName}>
          {selectedClass.name}
        </Text>
        <View
          style={[
            styles.detailSubjectBadge,
            { backgroundColor: getSubjectStyle(selectedClass.subject).soft },
          ]}
        >
          <Text
            style={[
              styles.detailSubjectText,
              { color: getSubjectStyle(selectedClass.subject).color },
            ]}
          >
            {getSubjectLabel(selectedClass.subject)}
          </Text>
        </View>
        <View
          style={[
            styles.detailStatusBadge,
            {
              backgroundColor: selectedClass.isActive
                ? colors.greenSoft
                : colors.page,
            },
          ]}
        >
          <View
            style={[
              styles.detailStatusDot,
              {
                backgroundColor: selectedClass.isActive
                  ? colors.green
                  : colors.muted,
              },
            ]}
          />
          <Text
            style={[
              styles.detailStatusText,
              {
                color: selectedClass.isActive
                  ? colors.green
                  : colors.muted,
              },
            ]}
          >
            {selectedClass.isActive ? "Đang học" : "Đã kết thúc"}
          </Text>
        </View>
      </View>

      {/* Student Details Button */}
      <TouchableOpacity
        style={styles.studentsButton}
        onPress={onOpenStudents}
        activeOpacity={0.7}
      >
        <Ionicons name="people" size={20} color={colors.brand} />
        <View style={styles.studentsButtonText}>
          <Text
            style={styles.studentsButtonTitle}
          >
            Chi tiết học sinh
          </Text>
          <Text
            style={styles.studentsButtonSub}
          >
            {classSize(selectedClass) ?? 0}{" "}
            học sinh trong lớp
          </Text>
        </View>
        <Ionicons
          name="chevron-forward"
          size={20}
          color={colors.brand}
        />
      </TouchableOpacity>

      {/* Info Cards */}
      <View style={styles.infoGrid}>
        <View style={styles.infoCard}>
          <Ionicons
            name="person-outline"
            size={20}
            color={colors.brand}
          />
          <Text style={styles.infoLabel}>Giáo viên</Text>
          <Text style={styles.infoValue}>
            {teacherName(selectedClass)}
          </Text>
        </View>
        <View style={styles.infoCard}>
          <Ionicons
            name="business-outline"
            size={20}
            color={colors.green}
          />
          <Text style={styles.infoLabel}>Cơ sở</Text>
          <Text style={styles.infoValue}>
            {branchName(selectedClass)}
          </Text>
        </View>
        <View style={styles.infoCard}>
          <Ionicons
            name="people-outline"
            size={20}
            color={colors.amber}
          />
          <Text style={styles.infoLabel}>Sĩ số</Text>
          <Text style={styles.infoValue}>
            {classSizeText(classSize(selectedClass), selectedClass.maxStudents)}
          </Text>
        </View>
      </View>

      {/* Schedule */}
      {selectedClass.schedule &&
        selectedClass.schedule.length > 0 && (
          <View style={styles.scheduleSection}>
            <IconText icon="calendar" tone="brand" style={styles.sectionLabel}>
              Lịch học cố định
            </IconText>
            {selectedClass.schedule.map((sch, index) => (
              <View key={index} style={styles.scheduleItem}>
                <View style={styles.scheduleDayBadge}>
                  <Text style={styles.scheduleDayText}>
                    {DAYS_OF_WEEK[sch.dayOfWeek]}
                  </Text>
                </View>
                <View style={styles.scheduleInfo}>
                  <Text style={styles.scheduleDay}>
                    {DAYS_OF_WEEK_FULL[sch.dayOfWeek]}
                  </Text>
                  <View style={styles.scheduleTimeRow}>
                    <IconText icon="time" size={14} style={styles.scheduleTime}>
                      {sch.startTime} - {sch.endTime}
                    </IconText>
                    {sch.room ? (
                      <IconText icon="location" size={14} style={styles.scheduleTime}>
                        {sch.room}
                      </IconText>
                    ) : null}
                  </View>
                </View>
              </View>
            ))}
          </View>
        )}

      {/* Description */}
      {selectedClass.description && (
        <View style={styles.descriptionSection}>
          <IconText icon="document-text" tone="brand" style={styles.sectionLabel}>Mô tả</IconText>
          <Text style={styles.descriptionText}>
            {selectedClass.description}
          </Text>
        </View>
      )}
    </>
  );
}
