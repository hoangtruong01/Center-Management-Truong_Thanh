import { useRef, useState } from "react";
import { Alert } from "react-native";
import api from "@/lib/api";
import { friendlyError } from "@/lib/errors";
import {
  classEditBody,
  MSG_CLASS_NAME_REQUIRED,
  MSG_CLASS_UPDATE_FAILED,
} from "@/lib/classes/edit";
import { addedText, feePolicyOf, POLICY_NOT_SAVED, sendWithPolicy, type FeePolicy, type FeeResult } from "@/lib/classes/fee-policy";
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
    midTermFeePolicy: "full" as FeePolicy,
  });
  const [students, setStudents] = useState<ClassStudent[]>([]);
  const [studentSearch, setStudentSearch] = useState("");
  const [loadingStudents, setLoadingStudents] = useState(false);
  const [allStudents, setAllStudents] = useState<ClassStudent[]>([]);
  const [addSearch, setAddSearch] = useState("");
  /** Picked to be added: the fees are shown first */
  const [chosen, setChosen] = useState<ClassStudent | null>(null);
  const [loadingAllStudents, setLoadingAllStudents] = useState(false);
  const [addError, setAddError] = useState<string | null>(null);
  // Changes each time a class is opened or closed: a late answer for the class
  // open before must not be shown in this one
  const sheet = useRef(0);
  /** Writes not answered yet: a second press does nothing */
  const inFlight = useRef(new Set<string>());

  const sheetCheck = () => {
    const now = sheet.current;
    return () => sheet.current === now;
  };

  const open = (classItem: Class, editing = false) => {
    sheet.current++;
    setSelectedClass(classItem);
    setEditForm({
      name: classItem.name,
      maxStudents: classItem.maxStudents?.toString() || "30",
      description: classItem.description || "",
      midTermFeePolicy: feePolicyOf(classItem.midTermFeePolicy),
    });
    setIsVisible(true);
    setIsEditing(editing);
  };

  const close = () => {
    sheet.current++;
    setIsVisible(false);
    setSelectedClass(null);
    setIsEditing(false);
    setView("info");
    setAddSearch("");
    setChosen(null);
    setStudents([]);
    setStudentSearch("");
    setLoadingStudents(false);
    setAllStudents([]);
    setLoadingAllStudents(false);
    setAddError(null);
  };

  /** Back arrow: one step back, then out of the sheet */
  const back = () => {
    if (view === "add" && chosen) setChosen(null);
    else if (view === "add") setView("students");
    else if (view === "students") setView("info");
    else close();
  };

  const openStudents = async () => {
    if (!selectedClass) return;
    const isSameSheet = sheetCheck();
    setStudentSearch("");
    setView("students");
    setLoadingStudents(true);
    try {
      const response = await api.get(`/classes/${selectedClass._id}`);
      if (isSameSheet()) setStudents(studentsOf(response.data) ?? []);
    } catch (err) {
      if (!isSameSheet()) return;
      Alert.alert("Lỗi", friendlyError(err, "Không thể tải danh sách học sinh"));
      setStudents(selectedClass.students || []);
    } finally {
      if (isSameSheet()) setLoadingStudents(false);
    }
  };

  /** Admin only: GET /users is refused for the other roles. */
  const openAddStudent = async () => {
    const isSameSheet = sheetCheck();
    setAddSearch("");
    setChosen(null);
    setAddError(null);
    setView("add");
    setLoadingAllStudents(true);
    try {
      const response = await api.get("/users", { params: { role: "student" } });
      if (!isSameSheet()) return;
      setAllStudents(Array.isArray(response.data) ? response.data : response.data.users || []);
    } catch (err) {
      if (!isSameSheet()) return;
      setAllStudents([]);
      setAddError(friendlyError(err, "Không thể tải danh sách học sinh"));
    } finally {
      if (isSameSheet()) setLoadingAllStudents(false);
    }
  };

  /** After an add: the list of the server, or the student put in the list here. */
  const showAdded = async (classId: string, studentId: string, isSameSheet: () => boolean) => {
    let list: ClassStudent[] | null = null;
    try {
      const response = await api.get(`/classes/${classId}`);
      list = studentsOf(response.data);
    } catch {
      // The student is in the class already: this is not a failed add
    }
    if (!isSameSheet()) return;
    const added = allStudents.find((s) => s._id === studentId);
    const shown = list ?? (added ? [...students, added] : students);
    setStudents(shown);
    setSelectedClass((c) => c && { ...c, studentCount: shown.length });
    setView((v) => (v === "add" ? "students" : v));
    setChosen(null);
    setAddSearch("");
  };

  /** `feePolicy`: the one whose amounts the admin has seen. False when the student was not added. */
  const handleAddStudent = async (studentId: string, feePolicy?: FeePolicy): Promise<boolean> => {
    if (!selectedClass) return false;
    const classId = selectedClass._id;
    const request = `${classId}/${studentId}`;
    if (inFlight.current.has(request)) return false;
    const isSameSheet = sheetCheck();
    inFlight.current.add(request);
    try {
      const { result } = await sendWithPolicy("feePolicy", { studentId, ...(feePolicy && { feePolicy }) }, (body) =>
        api.post<{ feeResult?: FeeResult } | null>(`/classes/${classId}/students`, body),
      );
      Alert.alert("Thành công", addedText(result.data?.feeResult));
      await showAdded(classId, studentId, isSameSheet);
      reloadClasses();
      return true;
    } catch (error) {
      Alert.alert("Lỗi", friendlyError(error, "Không thể thêm học sinh"));
      return false;
    } finally {
      inFlight.current.delete(request);
    }
  };

  const handleSaveEdit = async () => {
    if (!selectedClass) return;
    // The server has no tuition on a class: only name / size / description.
    const info = classEditBody(editForm);
    if (!info) {
      Alert.alert("Thiếu thông tin", MSG_CLASS_NAME_REQUIRED);
      return;
    }
    // Sent only when it was changed
    const { midTermFeePolicy } = editForm;
    const body = { ...info, ...(midTermFeePolicy !== feePolicyOf(selectedClass.midTermFeePolicy) && { midTermFeePolicy }) };
    const classId = selectedClass._id;
    if (inFlight.current.has(classId)) return;
    const isSameSheet = sheetCheck();
    inFlight.current.add(classId);

    try {
      const { dropped } = await sendWithPolicy("midTermFeePolicy", body, (sent) => api.patch(`/classes/${classId}`, sent));
      if (dropped) Alert.alert("Đã lưu một phần", POLICY_NOT_SAVED);
      else Alert.alert("Thành công", "Đã cập nhật thông tin lớp học");
      reloadClasses();
      if (!isSameSheet()) return;
      setSelectedClass((c) => c && { ...c, ...(dropped ? info : body) });
      setIsEditing(false);
    } catch (error) {
      Alert.alert("Lỗi", friendlyError(error, MSG_CLASS_UPDATE_FAILED));
    } finally {
      inFlight.current.delete(classId);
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
    addError,
    openAddStudent,
    chosen,
    setChosen,
    handleAddStudent,
  };
}

export type ClassDetail = ReturnType<typeof useClassDetail>;
