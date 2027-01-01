import { Alert, FlatList, View, TouchableOpacity } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import LoadMoreFooter from "@/components/LoadMoreFooter";
import { matchStudent } from "@/lib/classes/students";
import type { ClassStudent } from "@/lib/classes/students";
import type { ClassDetail } from "@/lib/classes/use-class-detail";
import type { Class } from "@/lib/stores";
import { colors } from "@/lib/theme/colors";
import { AddStudentFee } from "./AddStudentFee";
import { LoadingStudents, NoStudents, StudentName, StudentSearch } from "./student-parts";
import { styles } from "./student-styles";

interface Props {
  detail: ClassDetail;
  selectedClass: Class;
}

/** Admin only: students not in the open class yet; press one to add it */
export function AddStudent({ detail, selectedClass }: Props) {
  const {
    students,
    allStudents,
    addSearch,
    setAddSearch,
    loadingAllStudents,
    addError,
    openAddStudent,
    handleAddStudent,
    chosen,
    setChosen,
  } = detail;

  /** An older server cannot say the fees first: asked as before. */
  const confirmAdd = (item: ClassStudent) =>
    Alert.alert(
      "Xác nhận",
      `Thêm ${item.fullName || item.name || item.email} vào lớp ${selectedClass.name}?`,
      [
        { text: "Hủy", style: "cancel" },
        { text: "Thêm", onPress: () => handleAddStudent(item._id) },
      ],
    );

  const canAdd = loadingAllStudents
    ? []
    : allStudents.filter(
        (u) => !students.some((s) => s._id === u._id) && matchStudent(u, addSearch),
      );

  if (chosen) {
    return (
      <View style={styles.fee}>
        <AddStudentFee
          key={chosen._id}
          classId={selectedClass._id}
          className={selectedClass.name}
          student={chosen}
          onAdd={handleAddStudent}
          onCancel={() => setChosen(null)}
          onUnsupported={() => {
            setChosen(null);
            confirmAdd(chosen);
          }}
        />
      </View>
    );
  }

  return (
    <View style={{ flex: 1 }}>
      <View style={{ marginBottom: 12 }}>
        <StudentSearch
          value={addSearch}
          onChange={setAddSearch}
          placeholder="Tìm theo tên hoặc email..."
        />
      </View>
      <FlatList
        data={canAdd}
        keyExtractor={(item) => item._id}
        contentContainerStyle={styles.list}
        showsVerticalScrollIndicator={false}
        renderItem={({ item }) => (
          <TouchableOpacity
            style={styles.row}
            activeOpacity={0.7}
            onPress={() => setChosen(item)}
          >
            <StudentName item={item} />
            <Ionicons name="add-circle-outline" size={24} color={colors.brand} />
          </TouchableOpacity>
        )}
        ListEmptyComponent={
          loadingAllStudents ? (
            <View style={styles.empty}>
              <LoadingStudents />
            </View>
          ) : addError ? (
            <LoadMoreFooter loading={false} error={addError} onRetry={openAddStudent} />
          ) : addSearch ? (
            <NoStudents title="Không tìm thấy học sinh" hint="Thử tìm với từ khóa khác" />
          ) : (
            <NoStudents title="Không còn học sinh để thêm" hint="Tất cả học sinh đã trong lớp" />
          )
        }
      />
    </View>
  );
}
