import { FlatList, View, Text, TouchableOpacity } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { SubjectIcon } from "@/components/ui/icons";
import { matchStudent } from "@/lib/classes/students";
import type { ClassDetail } from "@/lib/classes/use-class-detail";
import { getSubjectLabel, getSubjectStyle } from "@/lib/constants/subjects";
import type { Class } from "@/lib/stores";
import { colors } from "@/lib/theme/colors";
import { LoadingStudents, NoStudents, StudentName, StudentSearch } from "./student-parts";
import { styles } from "./student-styles";

interface Props {
  detail: ClassDetail;
  selectedClass: Class;
  isAdmin: boolean;
}

/** Students of the open class */
export function ClassStudents({ detail, selectedClass, isAdmin }: Props) {
  const { students, studentSearch, setStudentSearch, loadingStudents, openAddStudent } = detail;

  return (
    <View style={{ flex: 1 }}>
      <View
        style={[
          styles.classBar,
          { backgroundColor: getSubjectStyle(selectedClass.subject).color },
        ]}
      >
        <SubjectIcon subject={selectedClass.subject} size={24} color={colors.white} />
        <View style={{ flex: 1 }}>
          <Text style={styles.classBarName}>{selectedClass.name}</Text>
          <Text style={styles.classBarSub}>
            {getSubjectLabel(selectedClass.subject)} • {students.length} học sinh
          </Text>
        </View>
      </View>

      {isAdmin && (
        <TouchableOpacity style={styles.addButton} onPress={openAddStudent} activeOpacity={0.8}>
          <Ionicons name="person-add" size={18} color={colors.white} />
          <Text style={styles.addButtonText}>Thêm học sinh</Text>
        </TouchableOpacity>
      )}

      <View style={{ marginBottom: 8 }}>
        <StudentSearch
          value={studentSearch}
          onChange={setStudentSearch}
          placeholder="Tìm kiếm học sinh..."
        />
      </View>

      {loadingStudents ? (
        <View style={styles.loading}>
          <LoadingStudents />
        </View>
      ) : (
        <FlatList
          data={students.filter((s) => matchStudent(s, studentSearch))}
          keyExtractor={(item) => item._id}
          contentContainerStyle={styles.list}
          showsVerticalScrollIndicator={false}
          renderItem={({ item, index }) => (
            <View style={[styles.row, styles.rowStill]}>
              <View
                style={[
                  styles.rank,
                  { backgroundColor: index < 3 ? colors.brandSoft : colors.page },
                ]}
              >
                <Text
                  style={[
                    styles.rankText,
                    { color: index < 3 ? colors.brandDark : colors.muted },
                  ]}
                >
                  {index + 1}
                </Text>
              </View>
              <StudentName item={item} />
              <Ionicons name="person-circle-outline" size={24} color={colors.muted} />
            </View>
          )}
          ListEmptyComponent={
            studentSearch ? (
              <NoStudents title="Không tìm thấy học sinh" hint="Thử tìm với từ khóa khác" />
            ) : (
              <NoStudents title="Chưa có học sinh" hint="Lớp học chưa có học sinh nào" />
            )
          }
        />
      )}
    </View>
  );
}
