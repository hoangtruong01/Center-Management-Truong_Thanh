"use client";

import { useState, useEffect, useMemo } from "react";
import { BookOpen, Plus, Trash2 } from "lucide-react";
import { Icon } from "@/components/ui/icon";
import { ModalHeader } from "@/components/ui/modal-header";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import ScheduleChangeDialog from "@/components/admin/notify/schedule-change-dialog";
import ArchiveDialog from "@/components/admin/archive-dialog";
import {
  useClassesStore,
  type ClassListItem,
  type ClassSchedule,
} from "@/lib/stores/classes-store";
import { AllPausedNote, BranchOptions, type BranchChoice } from "@/components/admin/branch-choices";
import RadioList from "@/components/admin/learning/radio-list";
import type { MidTermFeePolicy } from "@/lib/learning/api";
import { POLICIES } from "@/lib/learning/text";
import { notify } from "@/lib/notify";
import { isSameSchedule } from "@/lib/schedule/fixed-change";
import { SUBJECT_LIST } from "@/lib/constants/subjects";

interface ClassFormModalProps {
  classData?: ClassListItem | null;
  branches: BranchChoice[];
  teachers: Array<{
    _id: string;
    name: string;
    email: string;
    branchId?: string;
    subjects?: string[];
  }>;
  onClose: () => void;
}

const DAYS_OF_WEEK = [
  { value: 1, label: "Thứ 2" },
  { value: 2, label: "Thứ 3" },
  { value: 3, label: "Thứ 4" },
  { value: 4, label: "Thứ 5" },
  { value: 5, label: "Thứ 6" },
  { value: 6, label: "Thứ 7" },
  { value: 0, label: "Chủ nhật" },
];

const GRADE_LEVELS = [
  { value: "10", label: "Lớp 10" },
  { value: "11", label: "Lớp 11" },
  { value: "12", label: "Lớp 12" },
  { value: "9", label: "Lớp 9" },
  { value: "8", label: "Lớp 8" },
  { value: "7", label: "Lớp 7" },
  { value: "6", label: "Lớp 6" },
];

export default function ClassFormModal({
  classData,
  branches,
  teachers,
  onClose,
}: ClassFormModalProps) {
  const { createClass, updateClass, deleteClass, isLoading } =
    useClassesStore();

  const [formData, setFormData] = useState({
    name: "",
    description: "",
    teacherId: "",
    branchId: "",
    subject: "",
    grade: "",
    maxStudents: 30,
    startDate: "",
    endDate: "",
    status: "active" as "active" | "inactive" | "completed",
  });

  /** Cơ sở đã lưu của lớp đang sửa. */
  const [savedBranchId, setSavedBranchId] = useState("");
  /** Trống khi chưa chọn lại: giữ cài đặt của lớp, lớp mới là "Thu đủ". */
  const [feePolicy, setFeePolicy] = useState<MidTermFeePolicy | "">("");
  const savedPolicy = classData?.midTermFeePolicy ?? "full";
  const [schedules, setSchedules] = useState<ClassSchedule[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [showDeleteConfirm, setShowDeleteConfirm] = useState(false);

  /** Lịch cố định mới đang chờ xác nhận. */
  const [pendingSchedule, setPendingSchedule] = useState<ClassSchedule[] | null>(null);

  const isEditing = !!classData;

  // Filter teachers by selected branch and subject
  const filteredTeachers = useMemo(() => {
    let result = teachers;

    // Filter by branch
    if (formData.branchId) {
      result = result.filter(
        (t) => !t.branchId || t.branchId === formData.branchId,
      );
    }

    // Filter by subject - check if teacher teaches this subject
    if (formData.subject) {
      result = result.filter(
        (t) =>
          t.subjects &&
          t.subjects.some(
            (s) =>
              s.toLowerCase().includes(formData.subject.toLowerCase()) ||
              formData.subject
                .toLowerCase()
                .includes(s.toLowerCase().replace(/\d+/g, "").trim()),
          ),
      );
    }

    // When editing, always include the currently assigned teacher
    if (isEditing && formData.teacherId) {
      const currentTeacherInList = result.some(
        (t) => t._id === formData.teacherId,
      );
      if (!currentTeacherInList) {
        const currentTeacher = teachers.find(
          (t) => t._id === formData.teacherId,
        );
        if (currentTeacher) {
          result = [currentTeacher, ...result];
        }
      }
    }

    return result;
  }, [
    teachers,
    formData.branchId,
    formData.subject,
    formData.teacherId,
    isEditing,
  ]);

  // Auto-generate class name when subject and grade change
  useEffect(() => {
    if (!isEditing && formData.subject && formData.grade) {
      const autoName = `${formData.subject} - Lớp ${formData.grade}`;
      setFormData((prev) => ({ ...prev, name: autoName }));
    }
  }, [formData.subject, formData.grade, isEditing]);

  // Initialize form data when editing
  useEffect(() => {
    if (classData) {
      // Extract subject and grade from name if possible (fallback)
      const nameMatch = classData.name?.match(/(.+)\s*-\s*Lớp\s*(\d+)/);

      // Handle branchId - could be string or object with _id
      let branchIdValue = "";
      if (typeof classData.branchId === "string") {
        branchIdValue = classData.branchId;
      } else if (classData.branchId && typeof classData.branchId === "object") {
        branchIdValue = (classData.branchId as any)._id || "";
      } else if (classData.branch?._id) {
        branchIdValue = classData.branch._id;
      }

      setSavedBranchId(branchIdValue);

      // Handle teacherId - could be string or object with _id
      let teacherIdValue = "";
      if (typeof classData.teacherId === "string") {
        teacherIdValue = classData.teacherId;
      } else if (
        classData.teacherId &&
        typeof classData.teacherId === "object"
      ) {
        teacherIdValue = (classData.teacherId as any)._id || "";
      } else if (classData.teacher?._id) {
        teacherIdValue = classData.teacher._id;
      }

      setFormData({
        name: classData.name || "",
        description: classData.description || "",
        teacherId: teacherIdValue,
        branchId: branchIdValue,
        subject: classData.subject || (nameMatch ? nameMatch[1].trim() : ""),
        grade: classData.grade || (nameMatch ? nameMatch[2] : ""),
        maxStudents: classData.maxStudents || 30,
        startDate: classData.startDate ? classData.startDate.split("T")[0] : "",
        endDate: classData.endDate ? classData.endDate.split("T")[0] : "",
        status: classData.status || "active",
      });
      setSchedules(classData.schedule || []);
    }
  }, [classData]);

  const handleAddSchedule = () => {
    setSchedules([
      ...schedules,
      { dayOfWeek: 1, startTime: "08:00", endTime: "10:00", room: "" },
    ]);
  };

  const handleRemoveSchedule = (index: number) => {
    setSchedules(schedules.filter((_, i) => i !== index));
  };

  const handleScheduleChange = (
    index: number,
    field: keyof ClassSchedule,
    value: string | number,
  ) => {
    const newSchedules = [...schedules];
    newSchedules[index] = { ...newSchedules[index], [field]: value };
    setSchedules(newSchedules);
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    // Validation
    if (!formData.name.trim()) {
      setError("Vui lòng nhập tiêu đề khóa học");
      return;
    }
    if (!formData.branchId) {
      setError("Vui lòng chọn chi nhánh");
      return;
    }
    if (!formData.teacherId) {
      setError("Vui lòng chọn giáo viên");
      return;
    }

    // Lớp đang mở mà đổi lịch cố định: hỏi lại, vì lưu xong máy chủ tự báo cho cả lớp.
    if (
      classData &&
      formData.status === "active" &&
      !isSameSchedule(classData.schedule ?? [], schedules)
    ) {
      setPendingSchedule(schedules);
      return;
    }
    void save();
  };

  /** `notified`: số người được báo lịch mới, nếu biết. */
  const save = async (notified?: number) => {
    setPendingSchedule(null);
    try {
      // Clean schedule data - remove _id and ensure dayOfWeek is number
      const cleanSchedules = schedules.map(
        ({ dayOfWeek, startTime, endTime, room }) => ({
          dayOfWeek:
            typeof dayOfWeek === "string" ? parseInt(dayOfWeek, 10) : dayOfWeek,
          startTime,
          endTime,
          room: room || undefined,
        }),
      );

      const submitData = {
        name: formData.name.trim(),
        description: formData.description.trim() || undefined,
        teacherId: formData.teacherId,
        branchId: formData.branchId,
        subject: formData.subject || undefined,
        grade: formData.grade || undefined,
        maxStudents: formData.maxStudents,
        // Lớp đang có lịch mà xóa hết các buổi thì gửi danh sách trống, để máy chủ xóa lịch cũ.
        schedule: cleanSchedules.length > 0 || classData?.schedule?.length ? cleanSchedules : undefined,
        startDate: formData.startDate || undefined,
        endDate: formData.endDate || undefined,
        ...(isEditing && { status: formData.status }),
        // Chỉ gửi khi đổi: máy chủ cũ từ chối trường lạ.
        ...(feePolicy && feePolicy !== savedPolicy && { midTermFeePolicy: feePolicy }),
      };

      if (isEditing && classData) {
        await updateClass(classData._id, submitData);
        if (notified) notify.success(`Đã đổi lịch và báo cho ${notified} người`);
      } else {
        await createClass(submitData);
      }

      onClose();
    } catch (err: any) {
      const message: string = err.message || "Có lỗi xảy ra";
      setError(
        message.includes("midTermFeePolicy")
          ? `Máy chủ chưa lưu được cách thu khi vào lớp giữa kỳ. Chọn lại "${POLICIES.find(({ value }) => value === savedPolicy)?.label}" để lưu các phần khác.`
          : message,
      );
    }
  };

  return (
    <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-50 p-4">
      <div className="bg-white rounded-2xl shadow-2xl w-full max-w-2xl max-h-[90vh] overflow-hidden">
        {/* Header */}
        <div className="border-b border-gray-200 px-4 py-4 sm:px-6">
          <ModalHeader
            icon={BookOpen}
            title={isEditing ? "Sửa khóa học" : "Thêm khóa học mới"}
            detail={isEditing ? "Cập nhật thông tin khóa học" : "Điền thông tin để tạo khóa học"}
            onClose={onClose}
          />
        </div>

        {/* Form Content */}
        <form
          onSubmit={handleSubmit}
          className="p-6 overflow-y-auto max-h-[calc(90vh-80px)]"
        >
          <div className="space-y-5">
            {/* Error Message */}
            {error && (
              <div
                role="alert"
                className="sticky top-0 z-10 bg-red-50 border border-red-200 text-red-700 px-4 py-3 rounded-xl text-sm"
              >
                {error}
              </div>
            )}

            {/* Basic Info */}
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {/* Title - Moved to top */}
              <div className="md:col-span-2">
                <label className="block text-sm font-medium text-gray-700 mb-1.5">
                  Tiêu đề <span className="text-red-500">*</span>
                </label>
                <Input
                  aria-label="Tiêu đề"
                  value={formData.name}
                  onChange={(e) =>
                    setFormData({ ...formData, name: e.target.value })
                  }
                  placeholder="VD: Toán - Lớp 10 (Tự động tạo khi chọn môn và khối)"
                  className="rounded-xl"
                />
              </div>

              {/* Subject Selection */}
              <div>
                <label className="block text-sm font-medium text-gray-700 mb-1.5">
                  Môn học <span className="text-red-500">*</span>
                </label>
                <select
                  aria-label="Môn học"
                  value={formData.subject}
                  onChange={(e) =>
                    setFormData({
                      ...formData,
                      subject: e.target.value,
                      teacherId: "", // Reset teacher when subject changes
                    })
                  }
                  className="w-full rounded-xl border border-gray-200 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
                >
                  <option value="">-- Chọn môn học --</option>
                  {SUBJECT_LIST.map((subject) => (
                    <option key={subject} value={subject}>
                      {subject}
                    </option>
                  ))}
                </select>
              </div>

              {/* Grade Level Selection */}
              <div>
                <label className="block text-sm font-medium text-gray-700 mb-1.5">
                  Khối lớp <span className="text-red-500">*</span>
                </label>
                <select
                  aria-label="Khối lớp"
                  value={formData.grade}
                  onChange={(e) =>
                    setFormData({ ...formData, grade: e.target.value })
                  }
                  className="w-full rounded-xl border border-gray-200 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
                >
                  <option value="">-- Chọn khối --</option>
                  {GRADE_LEVELS.map((grade) => (
                    <option key={grade.value} value={grade.value}>
                      {grade.label}
                    </option>
                  ))}
                </select>
              </div>

              {/* Branch */}
              <div>
                <label className="block text-sm font-medium text-gray-700 mb-1.5">
                  Chi nhánh <span className="text-red-500">*</span>
                </label>
                <select
                  aria-label="Chi nhánh"
                  value={formData.branchId}
                  onChange={(e) =>
                    setFormData({
                      ...formData,
                      branchId: e.target.value,
                      teacherId: "", // Reset teacher when branch changes
                    })
                  }
                  className="w-full rounded-xl border border-gray-200 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
                >
                  <option value="">-- Chọn chi nhánh --</option>
                  <BranchOptions branches={branches} savedId={savedBranchId} />
                </select>
                {!isEditing && <AllPausedNote branches={branches} onLeave={onClose} />}
              </div>

              {/* Teacher */}
              <div>
                <label className="block text-sm font-medium text-gray-700 mb-1.5">
                  Giáo viên phụ trách <span className="text-red-500">*</span>
                </label>
                <select
                  aria-label="Giáo viên phụ trách"
                  value={formData.teacherId}
                  onChange={(e) =>
                    setFormData({ ...formData, teacherId: e.target.value })
                  }
                  className="w-full rounded-xl border border-gray-200 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
                  disabled={!formData.branchId}
                >
                  <option value="">
                    {!formData.branchId
                      ? "-- Chọn chi nhánh trước --"
                      : filteredTeachers.length === 0
                        ? "-- Không có giáo viên phù hợp --"
                        : "-- Chọn giáo viên --"}
                  </option>
                  {filteredTeachers.map((teacher) => (
                    <option key={teacher._id} value={teacher._id}>
                      {teacher.name} ({teacher.email})
                      {teacher.subjects &&
                        teacher.subjects.length > 0 &&
                        ` - Dạy: ${teacher.subjects.slice(0, 2).join(", ")}${
                          teacher.subjects.length > 2 ? "..." : ""
                        }`}
                    </option>
                  ))}
                </select>
                {formData.branchId &&
                  formData.subject &&
                  filteredTeachers.length === 0 && (
                    <p className="text-xs text-amber-700 mt-1">
                      Không tìm thấy giáo viên dạy môn "{formData.subject}"
                      tại chi nhánh này
                    </p>
                  )}
              </div>

              {/* Max Students */}
              <div>
                <label className="block text-sm font-medium text-gray-700 mb-1.5">
                  Số học sinh tối đa
                </label>
                <Input
                  aria-label="Số học sinh tối đa"
                  type="number"
                  min={1}
                  max={100}
                  value={formData.maxStudents}
                  onChange={(e) =>
                    setFormData({
                      ...formData,
                      maxStudents: parseInt(e.target.value) || 30,
                    })
                  }
                  className="rounded-xl"
                />
              </div>

              {/* Status (only when editing) */}
              {isEditing && (
                <div>
                  <label className="block text-sm font-medium text-gray-700 mb-1.5">
                    Trạng thái
                  </label>
                  <select
                    aria-label="Trạng thái"
                    value={formData.status}
                    onChange={(e) =>
                      setFormData({
                        ...formData,
                        status: e.target.value as
                          | "active"
                          | "inactive"
                          | "completed",
                      })
                    }
                    className="w-full rounded-xl border border-gray-200 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
                  >
                    <option value="active">Đang hoạt động</option>
                    <option value="inactive">Tạm dừng</option>
                    <option value="completed">Đã kết thúc</option>
                  </select>
                </div>
              )}

              {/* Start Date */}
              <div>
                <label className="block text-sm font-medium text-gray-700 mb-1.5">
                  Ngày bắt đầu
                </label>
                <Input
                  aria-label="Ngày bắt đầu"
                  type="date"
                  value={formData.startDate}
                  onChange={(e) =>
                    setFormData({ ...formData, startDate: e.target.value })
                  }
                  className="rounded-xl"
                />
              </div>

              {/* End Date */}
              <div>
                <label className="block text-sm font-medium text-gray-700 mb-1.5">
                  Ngày kết thúc
                </label>
                <Input
                  aria-label="Ngày kết thúc"
                  type="date"
                  value={formData.endDate}
                  onChange={(e) =>
                    setFormData({ ...formData, endDate: e.target.value })
                  }
                  className="rounded-xl"
                />
              </div>

              {/* Description */}
              <div className="md:col-span-2">
                <label className="block text-sm font-medium text-gray-700 mb-1.5">
                  Mô tả
                </label>
                <textarea
                  aria-label="Mô tả"
                  value={formData.description}
                  onChange={(e) =>
                    setFormData({ ...formData, description: e.target.value })
                  }
                  placeholder="Mô tả chi tiết về khóa học..."
                  rows={3}
                  className="w-full rounded-xl border border-gray-200 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500 resize-none"
                />
              </div>
            </div>

            <div className="border-t pt-5">
              <RadioList
                label="Khi học sinh vào lớp giữa kỳ"
                options={POLICIES}
                value={feePolicy || savedPolicy}
                disabled={isLoading}
                onChange={setFeePolicy}
              />
              <p className="mt-2 text-sm text-gray-600">
                Chỉ áp dụng cho em vào lớp từ bây giờ. Khoản thu đã có không đổi.
              </p>
            </div>

            {/* Schedule Section */}
            <div className="border-t pt-5">
              <div className="flex items-center justify-between mb-3">
                <div>
                  <h3 className="font-semibold text-gray-900">Lịch học</h3>
                  <p className="text-xs text-gray-500">
                    Thêm các buổi học trong tuần
                  </p>
                </div>
                <Button
                  type="button"
                  onClick={handleAddSchedule}
                  variant="outline"
                  size="sm"
                  className="rounded-xl"
                >
                  <Plus className="h-4 w-4" aria-hidden /> Thêm buổi học
                </Button>
              </div>

              {schedules.length === 0 ? (
                <div className="text-center py-6 bg-gray-50 rounded-xl">
                  <p className="text-gray-500 text-sm">
                    Chưa có lịch học. Nhấn "Thêm buổi học" để thêm.
                  </p>
                </div>
              ) : (
                <div className="space-y-3">
                  {schedules.map((schedule, index) => (
                    <div
                      key={index}
                      className="flex flex-wrap items-center gap-3 p-3 bg-gray-50 rounded-xl"
                    >
                      {/* Day of Week */}
                      <select
                        aria-label="Thứ trong tuần"
                        value={schedule.dayOfWeek}
                        onChange={(e) =>
                          handleScheduleChange(
                            index,
                            "dayOfWeek",
                            parseInt(e.target.value),
                          )
                        }
                        className="rounded-lg border border-gray-200 px-3 py-1.5 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
                      >
                        {DAYS_OF_WEEK.map((day) => (
                          <option key={day.value} value={day.value}>
                            {day.label}
                          </option>
                        ))}
                      </select>

                      {/* Start Time */}
                      <div className="flex items-center gap-1">
                        <span className="text-xs text-gray-500">Từ</span>
                        <Input
                          aria-label={`Giờ bắt đầu buổi ${index + 1}`}
                          type="time"
                          value={schedule.startTime}
                          onChange={(e) =>
                            handleScheduleChange(
                              index,
                              "startTime",
                              e.target.value,
                            )
                          }
                          className="w-28 rounded-lg text-sm"
                        />
                      </div>

                      {/* End Time */}
                      <div className="flex items-center gap-1">
                        <span className="text-xs text-gray-500">Đến</span>
                        <Input
                          aria-label={`Giờ kết thúc buổi ${index + 1}`}
                          type="time"
                          value={schedule.endTime}
                          onChange={(e) =>
                            handleScheduleChange(
                              index,
                              "endTime",
                              e.target.value,
                            )
                          }
                          className="w-28 rounded-lg text-sm"
                        />
                      </div>

                      {/* Room */}
                      <div className="flex items-center gap-1 flex-1">
                        <span className="text-xs text-gray-500">Phòng</span>
                        <Input
                          aria-label={`Phòng của buổi ${index + 1}`}
                          value={schedule.room || ""}
                          onChange={(e) =>
                            handleScheduleChange(index, "room", e.target.value)
                          }
                          placeholder="VD: P.101"
                          className="w-24 rounded-lg text-sm"
                        />
                      </div>

                      {/* Remove Button */}
                      <Button
                        type="button"
                        onClick={() => handleRemoveSchedule(index)}
                        variant="ghost"
                        size="sm"
                        aria-label={`Xóa buổi học thứ ${index + 1}`}
                        className="min-h-10 text-red-700 hover:bg-red-50"
                      >
                        <Icon icon={Trash2} />
                      </Button>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>

          {/* Footer */}
          <div className="mt-6 flex flex-wrap justify-between gap-3 border-t pt-5">
            <div>
              {isEditing && (
                <Button
                  type="button"
                  onClick={() => setShowDeleteConfirm(true)}
                  variant="outline"
                  className="rounded-xl text-red-600 border-red-200 hover:bg-red-50"
                  disabled={isLoading}
                >
                  <Icon icon={Trash2} /> Xóa khóa học
                </Button>
              )}
            </div>
            <div className="flex gap-3">
              <Button
                type="button"
                onClick={onClose}
                variant="outline"
                className="rounded-xl"
                disabled={isLoading}
              >
                Hủy
              </Button>
              <Button
                type="submit"
                disabled={isLoading}
                className="min-h-10"
              >
                {isLoading ? "Đang xử lý..." : isEditing ? "Cập nhật" : "Tạo khóa học"}
              </Button>
            </div>
          </div>
        </form>

        {pendingSchedule && classData && (
          <ScheduleChangeDialog
            classId={classData._id}
            className={classData.name}
            before={classData.schedule ?? []}
            after={pendingSchedule}
            onClose={() => setPendingSchedule(null)}
            onConfirm={save}
          />
        )}

        {showDeleteConfirm && classData && (
          <ArchiveDialog
            kind="classes"
            id={classData._id}
            name={classData.name}
            onRemove={deleteClass}
            onDone={onClose}
            onClose={() => setShowDeleteConfirm(false)}
          />
        )}
      </div>
    </div>
  );
}
