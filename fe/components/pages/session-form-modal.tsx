"use client";
import { useState, useEffect, useMemo, useRef } from "react";
import { Card } from "@/components/ui/card";
import { CalendarDays, Trash2 } from "lucide-react";
import { Icon } from "@/components/ui/icon";
import { ModalHeader } from "@/components/ui/modal-header";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { NotifyCallout, useNotifyPreview } from "@/components/admin/notify/notify-preview";
import ArchiveDialog from "@/components/admin/archive-dialog";
import {
  useScheduleStore,
  Session,
  SessionStatus,
  SessionType,
  CreateSessionData,
  UpdateSessionData,
  sessionErrorMessage,
  sessionDisplayName,
  type StudentConflicts,
} from "@/lib/stores/schedule-store";
import StudentConflictList from "./student-conflict-list";
import { Class, useClassesStore } from "@/lib/stores/classes-store";
import { Branch, useBranchesStore } from "@/lib/stores/branches-store";
import { SUBJECT_LIST } from "@/lib/constants/subjects";
import { toast } from "react-toastify";
import { toLocalDateString } from "@/lib/date";
import { logError } from "@/lib/log";
import { toHHMM } from "@/lib/schedule/match-slots";
import { hasStarted } from "@/lib/schedule/move-request";
import { sessionHoursErrors } from "@/lib/schedule/session-hours";

interface SessionFormModalProps {
  session: Session | null;
  classes: Class[];
  branches?: Branch[];
  /** Đã lưu: tải lại lịch, vì dời buổi có thể làm ô cũ thành buổi nghỉ. */
  onSaved?: () => void;
  onClose: () => void;
}

export default function SessionFormModal({
  session,
  classes: initialClasses,
  branches: initialBranches = [],
  onSaved,
  onClose,
}: SessionFormModalProps) {
  const {
    createSession,
    updateSession,
    deleteSession,
    checkConflict,
    isLoading,
  } = useScheduleStore();

  // Use stores directly for fresh data
  const { branches: storeBranches, fetchBranches } = useBranchesStore();
  const { classes: storeClasses, fetchClasses } = useClassesStore();

  // Local state for data
  const [localBranches, setLocalBranches] = useState<Branch[]>(initialBranches);
  const [isLoadingData, setIsLoadingData] = useState(false);
  const [showRemoveDialog, setShowRemoveDialog] = useState(false);

  // Fetch fresh data when modal opens
  useEffect(() => {
    const loadFreshData = async () => {
      setIsLoadingData(true);
      try {
        // Fetch branches và danh sách lớp mới nhất
        await Promise.all([fetchBranches(), fetchClasses()]);
      } catch (error) {
        logError("Error loading fresh data:", error);
      } finally {
        setIsLoadingData(false);
      }
    };

    loadFreshData();
  }, [fetchBranches, fetchClasses]);

  // Update local state when store data changes
  useEffect(() => {
    if (storeBranches.length > 0) {
      setLocalBranches(storeBranches);
    }
  }, [storeBranches]);

  // Khi chỉnh sửa, ưu tiên lớp/cơ sở đã có trong danh sách hiện có để select hiển thị được option tương ứng
  const branches = useMemo(() => {
    if (localBranches.length > 0) return localBranches;
    if (initialBranches.length > 0) return initialBranches;
    return storeBranches;
  }, [localBranches, initialBranches, storeBranches]);

  const classes = useMemo(() => {
    const source = storeClasses.length > 0 ? storeClasses : initialClasses;
    if (!session || !source.some((c) => c._id === session.classId)) {
      return source;
    }
    return source;
  }, [storeClasses, initialClasses, session]);

  const [formData, setFormData] = useState({
    branchId: "", // Cơ sở được chọn
    classId: "", // Lớp được chọn
    teacherId: "",
    subject: "", // Môn học được chọn
    grade: "", // Khối lớp được chọn
    title: "",
    room: "",
    date: "",
    startTime: "08:00",
    endTime: "09:30",
    type: SessionType.Makeup, // Default to makeup since we removed regular
    note: "",
  });

  const [conflictWarning, setConflictWarning] = useState<string | null>(null);
  const [studentConflicts, setStudentConflicts] = useState<StudentConflicts | null>(null);
  const [errors, setErrors] = useState<Record<string, string>>({});

  // Filter classes by selected branch, subject, and grade
  const filteredClasses = useMemo(() => {
    let result = classes.filter((c) => c.status === "active");

    // Filter by branch if selected
    if (formData.branchId) {
      result = result.filter((c) => {
        const classBranchId =
          typeof c.branchId === "string"
            ? c.branchId
            : c.branchId?._id || c.branch?._id;
        return classBranchId === formData.branchId;
      });
    }

    // Filter by subject if selected
    if (formData.subject) {
      result = result.filter((c) => c.subject === formData.subject);
    }

    // Filter by grade if selected
    if (formData.grade) {
      result = result.filter((c) => c.grade === formData.grade);
    }

    return result;
  }, [classes, formData.branchId, formData.subject, formData.grade]);

  const selectedClass = useMemo(() => {
    return classes.find((c) => c._id === formData.classId) || null;
  }, [classes, formData.classId]);

  // Buổi cũ không có type cũng là buổi thường (như lib/schedule/match-slots.ts).
  const isRegular = !!session && (session.type ?? SessionType.Regular) === SessionType.Regular;

  // Buổi đã điền form (lần đầu mở). Danh sách lớp tải xong sau đó chỉ được điền ô còn trống.
  const filledForRef = useRef<string | null>(null);

  // Initialize form data when editing
  useEffect(() => {
    if (!session) filledForRef.current = null;
    if (session) {
      const startDate = new Date(session.startTime);
      const endDate = new Date(session.endTime);

      // Get teacherId directly from session or from classId
      let teacherId = "";
      let subject = "";
      let branchId = "";
      let classId = "";
      let grade = "";

      const sessionClassId =
        typeof session.classId === "string"
          ? session.classId
          : session.classId?._id;

      const classFromStore = sessionClassId
        ? classes.find((c) => c._id === sessionClassId)
        : undefined;

      // First try to get from session directly (new format)
      if (session.teacherId) {
        teacherId =
          typeof session.teacherId === "string"
            ? session.teacherId
            : session.teacherId._id;
      }
      if (session.subject) {
        subject = session.subject;
      }

      const classCandidates = [
        typeof session.classId === "string" ? undefined : session.classId,
        classFromStore,
      ].filter(Boolean) as Class[];

      for (const classInfo of classCandidates) {
        classId = classInfo._id || classId;
        grade = classInfo.grade || grade;
        if (!teacherId && classInfo.teacherId) {
          teacherId =
            typeof classInfo.teacherId === "string"
              ? classInfo.teacherId
              : classInfo.teacherId._id;
        }
        if (!subject) {
          subject = classInfo.subject || classInfo.name || "";
        }
        if (!branchId && classInfo.branchId) {
          branchId =
            typeof classInfo.branchId === "string"
              ? classInfo.branchId
              : classInfo.branchId?._id || "";
        }
        if (!branchId && classInfo.branch) {
          branchId = classInfo.branch._id;
        }
      }

      if (!classId && sessionClassId) {
        classId = sessionClassId;
      }

      if (!grade) {
        grade =
          typeof session.classId !== "string" &&
          session.classId &&
          "grade" in session.classId
            ? (session.classId as any).grade || ""
            : "";
      }

      if (!branchId && typeof session.classId !== "string") {
        const classBranch = (session.classId as any)?.branch;
        if (classBranch?._id) {
          branchId = classBranch._id;
        }
      }

      const filled = {
        branchId: branchId,
        classId,
        teacherId: teacherId,
        subject: subject,
        grade,
        title: session.title || "",
        room: session.room || "",
        date: toLocalDateString(startDate),
        startTime: startDate.toTimeString().slice(0, 5),
        endTime: endDate.toTimeString().slice(0, 5),
        type: session.type,
        note: session.note || "",
      };

      if (filledForRef.current !== session._id) {
        // Mở buổi mới để sửa: điền cả form.
        filledForRef.current = session._id;
        setFormData(filled);
      } else {
        // Cùng buổi, chỉ danh sách lớp vừa tải lại: KHÔNG ghi đè ô người dùng đã nhập,
        // chỉ bổ sung ô còn trống suy ra từ lớp.
        setFormData((prev) => {
          const merged = { ...prev };
          for (const key of [
            "branchId",
            "classId",
            "teacherId",
            "subject",
            "grade",
          ] as const) {
            if (!prev[key] && filled[key]) merged[key] = filled[key];
          }
          return merged;
        });
      }
    }
  }, [session, classes]);

  // Kiểm trùng lịch GV và HS của lớp khi đổi lớp/GV/giờ. Chỉ cảnh báo, không chặn lưu.
  useEffect(() => {
    let stale = false;
    const checkForConflicts = async () => {
      if (
        (!formData.teacherId && !formData.classId) ||
        !formData.date ||
        !formData.startTime ||
        !formData.endTime
      ) {
        setConflictWarning(null);
        setStudentConflicts(null);
        return;
      }

      const startDateTime = new Date(`${formData.date}T${formData.startTime}`);
      const endDateTime = new Date(`${formData.date}T${formData.endTime}`);
      if (!(endDateTime > startDateTime)) {
        setConflictWarning(null);
        setStudentConflicts(null);
        return;
      }

      try {
        const result = await checkConflict({
          ...(formData.teacherId ? { teacherId: formData.teacherId } : {}),
          ...(formData.classId ? { classId: formData.classId } : {}),
          startTime: startDateTime.toISOString(),
          endTime: endDateTime.toISOString(),
          excludeSessionId: session?._id,
        });
        if (stale) return;

        setConflictWarning(
          result.hasConflict
            ? `Giáo viên đã có ${result.conflicts.length} buổi học trùng thời gian này!`
            : null,
        );
        setStudentConflicts(result.studentConflicts ?? null);
      } catch (error) {
        // Không hiện lỗi: cảnh báo chỉ là gợi ý.
        logError("Error checking conflict:", error);
        if (!stale) setStudentConflicts(null);
      }
    };

    const debounceTimer = setTimeout(checkForConflicts, 500);
    return () => {
      stale = true;
      clearTimeout(debounceTimer);
    };
  }, [
    formData.teacherId,
    formData.classId,
    formData.date,
    formData.startTime,
    formData.endTime,
    session?._id,
    checkConflict,
  ]);

  // Buổi đã duyệt, chưa diễn ra mà đổi ngày hoặc giờ: lưu xong máy chủ tự báo lịch mới.
  const movesSession =
    !!session &&
    session.status === SessionStatus.Approved &&
    !hasStarted(session) &&
    !!formData.date &&
    !!formData.startTime &&
    !!formData.endTime &&
    (formData.date !== toLocalDateString(new Date(session.startTime)) ||
      formData.startTime !== toHHMM(new Date(session.startTime)) ||
      formData.endTime !== toHHMM(new Date(session.endTime)));
  const notifyCount = useNotifyPreview(movesSession ? `/sessions/${session._id}/notify-preview` : null);

  // Validate form
  const validateForm = (): boolean => {
    const newErrors: Record<string, string> = {};

    if (!formData.branchId) {
      newErrors.branchId = "Vui lòng chọn cơ sở";
    }
    if (!formData.subject) {
      newErrors.subject = "Vui lòng chọn môn học";
    }
    if (!formData.classId) {
      newErrors.classId = "Vui lòng chọn lớp";
    }
    if (!isRegular && !formData.title.trim()) {
      newErrors.title = "Vui lòng nhập tiêu đề buổi học";
    }
    if (!formData.date) {
      newErrors.date = "Vui lòng chọn ngày";
    }
    if (!formData.startTime) {
      newErrors.startTime = "Vui lòng chọn giờ bắt đầu";
    }
    if (!formData.endTime) {
      newErrors.endTime = "Vui lòng chọn giờ kết thúc";
    }
    if (formData.startTime >= formData.endTime) {
      newErrors.endTime = "Giờ kết thúc phải sau giờ bắt đầu";
    }

    if (!newErrors.date && formData.date && formData.startTime) {
      const startDateTime = new Date(`${formData.date}T${formData.startTime}`);
      const now = new Date();
      if (startDateTime.getTime() < now.getTime()) {
        newErrors.date = "Không thể tạo buổi học trong quá khứ";
      }
    }

    // Sửa buổi mà giữ nguyên giờ thì không xét khung giờ: lớp có lịch cố định ngoài khung
    // vẫn đổi được phòng, ngày.
    const keepsTimes =
      !!session &&
      formData.startTime === toHHMM(new Date(session.startTime)) &&
      formData.endTime === toHHMM(new Date(session.endTime));
    if (!keepsTimes) {
      const hours = sessionHoursErrors(formData.startTime, formData.endTime);
      if (hours.startTime) newErrors.startTime ??= hours.startTime;
      if (hours.endTime) newErrors.endTime ??= hours.endTime;
    }

    setErrors(newErrors);
    return Object.keys(newErrors).length === 0;
  };

  // Handle submit
  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();

    if (!validateForm()) return;

    const startDateTime = new Date(`${formData.date}T${formData.startTime}`);
    const endDateTime = new Date(`${formData.date}T${formData.endTime}`);

    try {
      if (session) {
        // Update existing session - send all relevant fields
        const updateData: UpdateSessionData = {
          classId: formData.classId || undefined,
          teacherId: formData.teacherId || undefined,
          subject: formData.subject || undefined,
          // Buổi thường được để trống tiêu đề: gửi "" để xoá tiêu đề cũ.
          title: isRegular ? formData.title.trim() : formData.title || undefined,
          room: formData.room || undefined,
          startTime: startDateTime.toISOString(),
          endTime: endDateTime.toISOString(),
          type: isRegular ? undefined : formData.type,
          note: formData.note || undefined,
        };
        await updateSession(session._id, updateData);
      } else {
        // Create new session
        const createData: CreateSessionData & {
          title?: string;
          room?: string;
          teacherId?: string;
          subject?: string;
        } = {
          classId: formData.classId || undefined, // Use selected class if available
          teacherId: formData.teacherId,
          subject: formData.subject,
          startTime: startDateTime.toISOString(),
          endTime: endDateTime.toISOString(),
          type: formData.type,
          note: formData.note || undefined,
          title: formData.title || undefined,
          room: formData.room || undefined,
        };
        await createSession(createData as CreateSessionData);
      }

      // Buổi học bù đã duyệt: server tự báo HS và PH (không gọi notify-makeup để tránh báo hai lần).
      toast.success(
        !session
          ? "Tạo buổi học thành công"
          : movesSession && notifyCount?.total
            ? `Đã đổi lịch và báo cho ${notifyCount.total} người`
            : "Cập nhật thành công",
      );
      onSaved?.();
      onClose();
    } catch (error) {
      logError("Error saving session:", error);
      toast.error(
        sessionErrorMessage(
          error,
          session ? "Không cập nhật được buổi học" : "Không tạo được buổi học",
        ),
      );
    }
  };

  // Handle input change with data refresh
  const handleChange = async (
    e: React.ChangeEvent<
      HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement
    >,
  ) => {
    const { name, value } = e.target;
    setFormData((prev) => ({ ...prev, [name]: value }));
    // Clear error when user changes value
    if (errors[name]) {
      setErrors((prev) => ({ ...prev, [name]: "" }));
    }
    // Reset dependent fields when branch changes
    if (name === "branchId") {
      setFormData((prev) => ({
        ...prev,
        branchId: value,
        subject: "",
        grade: "",
        classId: "",
        teacherId: "",
      }));
    }
    // Reset class and teacher when subject changes
    if (name === "subject") {
      setFormData((prev) => ({
        ...prev,
        subject: value,
        classId: "",
        teacherId: "",
      }));
    }
    // Reset class when grade changes
    if (name === "grade") {
      setFormData((prev) => ({
        ...prev,
        grade: value,
        classId: "",
      }));
    }
    // Auto-fill teacher from class if class is selected
    if (name === "classId") {
      if (value) {
        const selectedClass = classes.find((c) => c._id === value);
        if (selectedClass) {
          const classTeacherId =
            typeof selectedClass.teacherId === "string"
              ? selectedClass.teacherId
              : selectedClass.teacherId?._id || selectedClass.teacher?._id;
          setFormData((prev) => ({
            ...prev,
            classId: value,
            teacherId: classTeacherId || "",
          }));
        }
      } else {
        setFormData((prev) => ({
          ...prev,
          teacherId: "",
        }));
      }
    }
  };

  return (
    <div
      className="fixed inset-0 bg-black/40 backdrop-blur-sm z-50 flex items-center justify-center p-4"
      onClick={onClose}
    >
      <Card className="w-full max-w-lg p-6 bg-white shadow-2xl border-0 max-h-[90vh] overflow-y-auto">
        {/* Header */}
        <div className="mb-6">
          <ModalHeader
            icon={CalendarDays}
            title={session ? "Chỉnh sửa buổi học" : "Thêm buổi học bất thường"}
            detail={session ? "Cập nhật thông tin buổi học" : "Tạo buổi học bù hoặc kiểm tra"}
            onClose={onClose}
          />
        </div>

        {/* Loading indicator */}
        {isLoadingData && (
          <div role="status" className="mb-4 rounded-lg bg-blue-50 p-3 text-sm text-blue-800">
            Đang tải dữ liệu mới nhất...
          </div>
        )}

        {/* Conflict Warning */}
        {conflictWarning && (
          <div className="mb-4 p-3 bg-yellow-50 border border-yellow-200 rounded-lg text-yellow-800 text-sm">
            {conflictWarning}
          </div>
        )}
        {studentConflicts && studentConflicts.total > 0 && (
          <div className="mb-4 p-3 bg-yellow-50 border border-yellow-200 rounded-lg">
            <StudentConflictList conflicts={studentConflicts} />
          </div>
        )}

        {/* Form */}
        <form onSubmit={handleSubmit} className="space-y-4" onClick={(e) => e.stopPropagation()}>
          {/* Branch Selection - First Step */}
          <div>
            <label className="block text-sm font-medium text-gray-700 mb-1">
              Cơ sở <span className="text-red-500">*</span>
              <span className="text-xs text-gray-500 ml-2">
                ({branches.length} cơ sở)
              </span>
            </label>
            <select
              aria-label="Cơ sở"
              name="branchId"
              value={formData.branchId}
              onChange={handleChange}
              disabled={!!session || isLoadingData}
              className={`nice-select w-full px-3 py-2 border rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-blue-500 ${
                errors.branchId ? "border-red-300" : "border-gray-200"
              } ${session || isLoadingData ? "bg-gray-100" : ""}`}
            >
              <option value="">
                {isLoadingData ? "Đang tải..." : "-- Chọn cơ sở --"}
              </option>
              {branches.map((b) => (
                <option key={b._id} value={b._id}>
                  {b.name}
                </option>
              ))}
            </select>
            {errors.branchId && (
              <p className="text-red-500 text-xs mt-1">{errors.branchId}</p>
            )}
          </div>

          {/* Subject Selection - Second Step */}
          <div>
            <label className="block text-sm font-medium text-gray-700 mb-1">
              Môn học <span className="text-red-500">*</span>
            </label>
            <select
              aria-label="Môn học"
              name="subject"
              value={formData.subject}
              onChange={handleChange}
              disabled={!!session || !formData.branchId || isLoadingData}
              className={`nice-select w-full px-3 py-2 border rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-blue-500 ${
                errors.subject ? "border-red-300" : "border-gray-200"
              } ${session || !formData.branchId || isLoadingData ? "bg-gray-100" : ""}`}
            >
              <option value="">
                {!formData.branchId
                  ? "-- Chọn cơ sở trước --"
                  : "-- Chọn môn học --"}
              </option>
              {SUBJECT_LIST.map((subject) => (
                <option key={subject} value={subject}>
                  {subject}
                </option>
              ))}
            </select>
            {errors.subject && (
              <p className="text-red-500 text-xs mt-1">{errors.subject}</p>
            )}
          </div>

          {/* Class Selection - Third Step (Optional) */}
          <div>
            <label className="block text-sm font-medium text-gray-700 mb-1">
              Khối lớp
              <span className="text-xs text-gray-500 ml-2">
                (lọc theo khối)
              </span>
            </label>
            <select
              aria-label="Khối"
              name="grade"
              value={formData.grade}
              onChange={handleChange}
              disabled={!!session || !formData.subject || isLoadingData}
              className={`nice-select w-full px-3 py-2 border rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-blue-500 border-gray-200 ${
                session || !formData.subject || isLoadingData
                  ? "bg-gray-100"
                  : ""
              }`}
            >
              <option value="">-- Tất cả khối --</option>
              {["6", "7", "8", "9", "10", "11", "12"].map((g) => (
                <option key={g} value={g}>
                  Khối {g}
                </option>
              ))}
            </select>
          </div>

          {/* Class Selection */}
          <div>
            <label className="block text-sm font-medium text-gray-700 mb-1">
              Lớp học <span className="text-red-500">*</span>
              <span className="text-xs text-gray-500 ml-2">
                ({filteredClasses.length} lớp phù hợp)
              </span>
            </label>
            <select
              aria-label="Lớp học"
              name="classId"
              value={formData.classId}
              onChange={handleChange}
              disabled={!!session || !formData.subject || isLoadingData}
              className={`nice-select w-full px-3 py-2 border rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-blue-500 ${
                errors.classId ? "border-red-300" : "border-gray-200"
              } ${session || !formData.subject || isLoadingData ? "bg-gray-100" : ""}`}
            >
              <option value="">
                {!formData.subject
                  ? "-- Chọn môn học trước --"
                  : "-- Chọn lớp --"}
              </option>
              {filteredClasses.map((c) => {
                const teacherName =
                  c.teacher?.name ||
                  (typeof c.teacherId === "object" ? c.teacherId?.name : "") ||
                  "Chưa có GV";
                return (
                  <option key={c._id} value={c._id}>
                    {c.name} - GV: {teacherName}
                  </option>
                );
              })}
            </select>
            {errors.classId && (
              <p className="text-red-500 text-xs mt-1">{errors.classId}</p>
            )}
            {formData.subject &&
              filteredClasses.length === 0 &&
              !isLoadingData && (
                <p className="text-amber-700 text-xs mt-1">
                  Không có lớp nào dạy môn {formData.subject} tại cơ sở này.
                </p>
              )}
          </div>

          {selectedClass && (
            <div className="p-3 rounded-xl border border-gray-100 bg-gray-50">
              <div className="text-sm font-medium text-gray-700">
                Giáo viên phụ trách
              </div>
              <p className="text-sm text-gray-600 mt-1">
                {selectedClass.teacher?.name ||
                  (typeof selectedClass.teacherId === "object"
                    ? selectedClass.teacherId?.name
                    : "Chưa phân công") ||
                  "Chưa phân công"}
              </p>
              {!formData.teacherId && (
                <p className="text-xs text-amber-700 mt-1">
                  Lớp này chưa có giáo viên, vui lòng phân công trong phần
                  quản lý lớp trước khi tạo buổi học.
                </p>
              )}
            </div>
          )}

          {/* Title */}
          <div>
            <label className="block text-sm font-medium text-gray-700 mb-1">
              Tiêu đề buổi học {!isRegular && <span className="text-red-500">*</span>}
            </label>
            <Input
              aria-label="Tiêu đề buổi học"
              type="text"
              name="title"
              value={formData.title}
              onChange={handleChange}
              placeholder="VD: Bài 5 - Phương trình bậc 2"
              className={`rounded-xl ${errors.title ? "border-red-300" : ""}`}
            />
            {errors.title && (
              <p className="text-red-500 text-xs mt-1">{errors.title}</p>
            )}
          </div>

          {/* Room */}
          <div>
            <label className="block text-sm font-medium text-gray-700 mb-1">
              Phòng học
            </label>
            <Input
              aria-label="Phòng học"
              type="text"
              name="room"
              value={formData.room}
              onChange={handleChange}
              placeholder="VD: Phòng 101, Tầng 1"
              className="rounded-xl"
            />
          </div>

          {/* Date */}
          <div>
            <label className="block text-sm font-medium text-gray-700 mb-1">
              Ngày <span className="text-red-500">*</span>
            </label>
            <Input
              aria-label="Ngày"
              type="date"
              name="date"
              value={formData.date}
              onChange={handleChange}
              className={`rounded-xl ${errors.date ? "border-red-300" : ""}`}
            />
            {errors.date && (
              <p className="text-red-500 text-xs mt-1">{errors.date}</p>
            )}
          </div>

          {/* Time Range */}
          <div className="grid grid-cols-2 gap-4">
            <div>
              <label className="block text-sm font-medium text-gray-700 mb-1">
                Giờ bắt đầu <span className="text-red-500">*</span>
              </label>
              <Input
                aria-label="Giờ bắt đầu"
                type="time"
                name="startTime"
                value={formData.startTime}
                onChange={handleChange}
                className={`rounded-xl ${
                  errors.startTime ? "border-red-300" : ""
                }`}
              />
              {errors.startTime && (
                <p className="text-red-500 text-xs mt-1">{errors.startTime}</p>
              )}
            </div>
            <div>
              <label className="block text-sm font-medium text-gray-700 mb-1">
                Giờ kết thúc <span className="text-red-500">*</span>
              </label>
              <Input
                aria-label="Giờ kết thúc"
                type="time"
                name="endTime"
                value={formData.endTime}
                onChange={handleChange}
                className={`rounded-xl ${
                  errors.endTime ? "border-red-300" : ""
                }`}
              />
              {errors.endTime && (
                <p className="text-red-500 text-xs mt-1">{errors.endTime}</p>
              )}
            </div>
          </div>

          {/* Session Type */}
          <div>
            <label className="block text-sm font-medium text-gray-700 mb-1">
              Loại buổi học
            </label>
            <select
              aria-label="Loại buổi học"
              name="type"
              value={isRegular ? SessionType.Regular : formData.type}
              onChange={handleChange}
              disabled={isRegular}
              className="nice-select w-full px-3 py-2 border border-gray-200 rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-blue-500 disabled:bg-gray-100"
            >
              {isRegular && <option value={SessionType.Regular}>Buổi thường</option>}
              <option value={SessionType.Makeup}>Học bù</option>
              <option value={SessionType.Exam}>Kiểm tra</option>
            </select>
            <p className="text-xs text-gray-500 mt-1">
              {isRegular
                ? "Không đổi được loại của buổi thường."
                : "Chỉ tạo buổi học bất thường tại đây. Buổi học thường được tự động tạo từ lịch học của lớp."}
            </p>
          </div>

          {/* Note */}
          <div>
            <label className="block text-sm font-medium text-gray-700 mb-1">
              Ghi chú
            </label>
            <textarea
              aria-label="Ghi chú"
              name="note"
              value={formData.note}
              onChange={handleChange}
              rows={3}
              className="w-full px-3 py-2 border border-gray-200 rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-blue-500 resize-none"
              placeholder="Thêm ghi chú cho buổi học..."
            />
          </div>

          {movesSession && <NotifyCallout after="Lưu xong" count={notifyCount} />}

          {/* Actions */}
          <div className="flex flex-wrap gap-3 pt-4">
            <Button
              type="submit"
              disabled={isLoading}
              className="min-h-10 flex-1"
            >
              {isLoading ? "Đang xử lý..." : session ? "Lưu thay đổi" : "Tạo buổi học bất thường"}
            </Button>
            {session && session.type !== "regular" && (
              <Button
                type="button"
                variant="outline"
                disabled={isLoading}
                onClick={() => setShowRemoveDialog(true)}
                className="rounded-xl border-red-200 text-red-600 hover:bg-red-50 hover:text-red-700"
              >
                <Icon icon={Trash2} /> Xóa
              </Button>
            )}
            <Button
              type="button"
              variant="outline"
              onClick={onClose}
              className="rounded-xl"
            >
              Hủy
            </Button>
          </div>
        </form>
      </Card>
      {showRemoveDialog && session && (
        <ArchiveDialog
          kind="sessions"
          id={session._id}
          name={sessionDisplayName(session)}
          onRemove={deleteSession}
          onDone={onClose}
          onClose={() => setShowRemoveDialog(false)}
        />
      )}
    </div>
  );
}
