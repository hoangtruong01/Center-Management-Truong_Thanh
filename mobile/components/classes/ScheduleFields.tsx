import { Text, TextInput, TouchableOpacity, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { DAYS_OF_WEEK } from "@/lib/classes/labels";
import type { CreateClass, ScheduleRow } from "@/lib/classes/use-create-class";
import { colors } from "@/lib/theme/colors";
import { styles } from "./schedule-styles";

type Props = Pick<
  CreateClass,
  "schedules" | "addSchedule" | "removeSchedule" | "updateSchedule"
>;

export function ScheduleFields(props: Props) {
  const { schedules, addSchedule, removeSchedule, updateSchedule } = props;

  const toggleDay = (row: ScheduleRow, index: number, day: number) =>
    updateSchedule(index, {
      daysOfWeek: row.daysOfWeek.includes(day)
        ? row.daysOfWeek.filter((d) => d !== day)
        : [...row.daysOfWeek, day],
    });

  return (
    <View style={styles.formGroup}>
      <View style={styles.formLabelRow}>
        <Text style={styles.formLabel}>Lịch học</Text>
        <TouchableOpacity
          onPress={addSchedule}
          style={styles.addScheduleBtn}
          accessibilityRole="button"
          accessibilityLabel="Thêm mới"
        >
          <Ionicons name="add-circle" size={24} color={colors.brand} />
        </TouchableOpacity>
      </View>
      {schedules.map((sch, index) => (
        <View key={index} style={styles.scheduleFormItem}>
          <View style={styles.scheduleFormRow}>
            <View style={styles.scheduleFormField}>
              <Text style={styles.scheduleFormLabel}>Ngày</Text>
              <View style={styles.dayPickerRow}>
                {[1, 2, 3, 4, 5, 6, 0].map((day) => (
                  <TouchableOpacity
                    key={day}
                    style={[
                      styles.dayPickerItem,
                      sch.daysOfWeek.includes(day) &&
                        styles.dayPickerItemActive,
                    ]}
                    onPress={() =>
                      toggleDay(sch, index, day)
                    }
                  >
                    <Text
                      style={[
                        styles.dayPickerText,
                        sch.daysOfWeek.includes(day) &&
                          styles.dayPickerTextActive,
                      ]}
                    >
                      {DAYS_OF_WEEK[day]}
                    </Text>
                  </TouchableOpacity>
                ))}
              </View>
            </View>
          </View>
          <View style={styles.scheduleFormRow}>
            <View style={[styles.scheduleFormField, { flex: 1 }]}>
              <Text style={styles.scheduleFormLabel}>Bắt đầu</Text>
              <TextInput
                style={styles.timeInput}
                value={sch.startTime}
                onChangeText={(text) =>
                  updateSchedule(index, { startTime: text })
                }
                placeholder="08:00"
              />
            </View>
            <View style={[styles.scheduleFormField, { flex: 1 }]}>
              <Text style={styles.scheduleFormLabel}>Kết thúc</Text>
              <TextInput
                style={styles.timeInput}
                value={sch.endTime}
                onChangeText={(text) =>
                  updateSchedule(index, { endTime: text })
                }
                placeholder="10:00"
              />
            </View>
            <TouchableOpacity
              style={styles.removeScheduleBtn}
              onPress={() => removeSchedule(index)}
              accessibilityRole="button"
              accessibilityLabel="Xóa"
            >
              <Ionicons
                name="trash-outline"
                size={20}
                color={colors.red}
              />
            </TouchableOpacity>
          </View>
        </View>
      ))}
    </View>
  );
}
