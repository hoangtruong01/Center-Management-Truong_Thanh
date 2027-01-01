import { useState } from "react";
import { Alert } from "react-native";
import api from "@/lib/api";
import { friendlyError } from "@/lib/errors";
import {
  classEditBody,
  MSG_CLASS_NAME_REQUIRED,
  MSG_CLASS_UPDATE_FAILED,
} from "@/lib/classes/edit";
import { studentsOf } from "@/lib/classes/students";
import type { ClassStudent } from "@/lib/classes/students";
import type { Class } from "@/lib/stores";

/** What the sheet shows: the class, its students, or the students to add */
type DetailView = "info" | "students" | "add";

/** The open class: its sheet, the edit form and its students. */
export function useClassDetail(reloadClasses: () => void) {
  const [selectedClass, setSelectedClass] = useState<Class | null>(null);
  const [isVisible, setIsVisible] = useState(false);
  const [view, setView] = useState<DetailView>("info");
  const [isEditing, setIsEditing] = useState(false);
  const [editForm, setEditForm] = useState({
    name: "",
    maxStudents: "",
    description: "",
  });
  const [students, setStudents] = useState<ClassStudent[]>([]);
  const [studentSearch, setStudentSearch] = useState("");
  const [loadingStudents, setLoadingStudents] = useState(false);
  const [allStudents, setAllStudents] = useState<ClassStudent[]>([]);
  const [addSearch, setAddSearch] = useState("");
  const [loadingAllStudents, setLoadingAllStudents] = useState(false);

  const open = (classItem: Class, editing = false) => {
    setSelectedClass(classItem);
    setEditForm({
      name: classItem.name,
      maxStudents: classItem.maxStudents?.toString() || "30",
      description: classItem.description || "",
    });
    setIsVisible(true);
    setIsEditing(editing);
  };

  const close = () => {
    setIsVisible(false);
    setSelectedClass(null);
    setIsEditing(false);
    setView("info");
    setAddSearch("");
    setStudents([]);
    setStudentSearch("");
  };

  /** Back arrow: one step back, then out of the sheet */
  const back = () => {
    if (view === "add") setView("students");
    else if (view === "students") setView("info");
    else close();
  };

  const openStudents = async () => {
    if (!selectedClass) return;
    setStudentSearch("");
    setView("students");
    setLoadingStudents(true);
    try {
      const response = await api.get(`/classes/${selectedClass._id}`);
      setStudents(studentsOf(response.data) ?? []);
    } catch (err) {
      Alert.alert("Lỗi", friendlyError(err, "Không thể tải danh sách học sinh"));
      setStudents(selectedClass.students || []);
    } finally {
      setLoadingStudents(false);
    }
  };

  /** Admin only: GET /users is refused for the other roles. */
  const openAddStudent = async () => {
    setAddSearch("");
    setView("add");
    setLoadingAllStudents(true);
    try {
      const response = await api.get("/users", { params: { role: "student" } });
      setAllStudents(Array.isArray(response.data) ? response.data : response.data.users || []);
    } catch {
      setAllStudents([]);
    } finally {
      setLoadingAllStudents(false);
    }
  };

  const handleAddStudent = async (studentId: string) => {
    if (!selectedClass) return;
    try {
      await api.post(`/classes/${selectedClass._id}/students`, { studentId });
      Alert.alert("Thành công", "Đã thêm học sinh vào lớp");
      const response = await api.get(`/classes/${selectedClass._id}`);
      const list = studentsOf(response.data);
      if (list) setStudents(list);
      setView((v) => (v === "add" ? "students" : v));
      setAddSearch("");
      reloadClasses();
    } catch (error) {
      Alert.alert("Lỗi", friendlyError(error, "Không thể thêm học sinh"));
    }
  };

  const handleSaveEdit = async () => {
    if (!selectedClass) return;
    // The server has no tuition on a class: only name / size / description.
    const body = classEditBody(editForm);
    if (!body) {
      Alert.alert("Thiếu thông tin", MSG_CLASS_NAME_REQUIRED);
      return;
    }

    try {
      await api.patch(`/classes/${selectedClass._id}`, body);
      Alert.alert("Thành công", "Đã cập nhật thông tin lớp học");
      reloadClasses();
      setIsEditing(false);
    } catch (error) {
      Alert.alert("Lỗi", friendlyError(error, MSG_CLASS_UPDATE_FAILED));
    }
  };

  return {
    selectedClass,
    isVisible,
    view,
    open,
    close,
    back,
    isEditing,
    setIsEditing,
    editForm,
    setEditForm,
    handleSaveEdit,
    students,
    studentSearch,
    setStudentSearch,
    loadingStudents,
    openStudents,
    allStudents,
    addSearch,
    setAddSearch,
    loadingAllStudents,
    openAddStudent,
    handleAddStudent,
  };
}

export type ClassDetail = ReturnType<typeof useClassDetail>;
