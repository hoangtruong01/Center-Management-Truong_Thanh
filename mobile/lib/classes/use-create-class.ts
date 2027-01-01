import { useEffect, useRef, useState } from "react";
import { Alert } from "react-native";
import { POLICY_NOT_SAVED, type FeePolicy } from "@/lib/classes/fee-policy";
import { friendlyError } from "@/lib/errors";
import { useClassesStore } from "@/lib/stores";

const EMPTY_FORM = {
  name: "",
  subject: "",
  grade: "",
  branchId: "",
  teacherId: "",
  description: "",
  maxStudents: "30",
  startDate: "",
  endDate: "",
};

/** One line of the timetable: the same hours on several days */
export interface ScheduleRow {
  daysOfWeek: number[];
  startTime: string;
  endTime: string;
}

export type CreatePicker = "subject" | "grade" | "branch" | "teacher";

/** Form "Tạo lớp học mới". */
export function useCreateClass(reloadClasses: () => void) {
  const { createClass } = useClassesStore();
  const [isVisible, setIsVisible] = useState(false);
  const [isCreating, setIsCreating] = useState(false);
  // Two quick presses come before the button is drawn as disabled
  const inFlight = useRef(false);
  const [createForm, setCreateForm] = useState(EMPTY_FORM);
  const [schedules, setSchedules] = useState<ScheduleRow[]>([]);
  const [feePolicy, setFeePolicy] = useState<FeePolicy>("full");
  const [openPicker, setOpenPicker] = useState<CreatePicker | null>(null);

  const setField = (field: keyof typeof EMPTY_FORM, value: string) =>
    setCreateForm((prev) => ({ ...prev, [field]: value }));

  const open = () => {
    setCreateForm(EMPTY_FORM);
    setSchedules([]);
    setFeePolicy("full");
    setOpenPicker(null);
    setIsVisible(true);
  };

  const close = () => {
    setOpenPicker(null);
    setIsVisible(false);
  };

  // Auto-generate name when subject and grade change
  useEffect(() => {
    if (createForm.subject && createForm.grade) {
      setCreateForm((prev) => ({
        ...prev,
        name: `${createForm.subject} - Lớp ${createForm.grade}`,
      }));
    }
  }, [createForm.subject, createForm.grade]);

  const handleCreateClass = async () => {
    if (inFlight.current) return;
    if (!createForm.name || !createForm.branchId || !createForm.teacherId) {
      Alert.alert("Lỗi", "Vui lòng điền đầy đủ thông tin bắt buộc");
      return;
    }

    inFlight.current = true;
    setIsCreating(true);
    try {
      const created = await createClass({
        name: createForm.name,
        subject: createForm.subject,
        grade: createForm.grade,
        branchId: createForm.branchId,
        teacherId: createForm.teacherId,
        description: createForm.description,
        maxStudents: parseInt(createForm.maxStudents) || 30,
        schedule: schedules.flatMap((sch) =>
          sch.daysOfWeek.map((day) => ({
            dayOfWeek: day,
            startTime: sch.startTime,
            endTime: sch.endTime,
          })),
        ),
        ...(createForm.startDate && { startDate: createForm.startDate }),
        ...(createForm.endDate && { endDate: createForm.endDate }),
        // "full" is what the server does without it
        ...(feePolicy !== "full" && { midTermFeePolicy: feePolicy }),
      });
      if (feePolicy !== "full" && created.midTermFeePolicy !== feePolicy) Alert.alert("Đã tạo lớp học mới", POLICY_NOT_SAVED);
      else Alert.alert("Thành công", "Đã tạo lớp học mới");
      close();
      reloadClasses();
    } catch (error) {
      Alert.alert("Lỗi", friendlyError(error, "Không thể tạo lớp học"));
    } finally {
      inFlight.current = false;
      setIsCreating(false);
    }
  };

  const addSchedule = () =>
    setSchedules([...schedules, { daysOfWeek: [1], startTime: "08:00", endTime: "10:00" }]);

  const removeSchedule = (index: number) =>
    setSchedules(schedules.filter((_, i) => i !== index));

  const updateSchedule = (index: number, change: Partial<ScheduleRow>) =>
    setSchedules(schedules.map((s, i) => (i === index ? { ...s, ...change } : s)));

  return {
    isVisible,
    open,
    close,
    isCreating,
    createForm,
    setField,
    handleCreateClass,
    feePolicy,
    setFeePolicy,
    openPicker,
    setOpenPicker,
    schedules,
    addSchedule,
    removeSchedule,
    updateSchedule,
  };
}

export type CreateClass = ReturnType<typeof useCreateClass>;
