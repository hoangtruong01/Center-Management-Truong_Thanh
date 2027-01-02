"use client";
import AccountSecuritySection from "@/components/account/account-security-section";
import { useState, useEffect, useMemo, useRef } from "react";
import { Camera, FileText, MapPin, UserRound } from "lucide-react";
import { Bounce, toast } from "react-toastify";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import AppShell from "@/components/shell/app-shell";
import { Section, useSection } from "@/components/shell/section";
import ProgressPanel from "@/components/grades/progress-panel";
import LearningProgress from "@/components/learning/learning-progress";
import NoClassNote from "@/components/learning/no-class-note";
import { DayColumn, NoLessons } from "@/components/schedule/day-column";
import { AttendanceChip, LessonChip } from "@/components/schedule/lesson-status";
import ContactsPanel from "@/components/student/contacts-panel";
import DocumentsList, { DocumentsDialog } from "@/components/student/documents-list";
import FeesSummary from "@/components/student/fees-summary";
import GradesPanel from "@/components/student/grades-panel";
import LeaderboardPanel from "@/components/student/leaderboard-panel";
import { InlineIcon } from "@/components/ui/icon";
import StudentAssignmentsTab from "@/components/student/assignments/student-assignments-tab";
import ChatWindow, { type ChatRecipient } from "@/components/chat-window";
import IncidentReport from "@/components/pages/incident-report";
import StudentEvaluationTab from "@/components/student-evaluation-tab";
import { useStudentDashboardStore } from "@/lib/stores/student-dashboard-store";
import { useAuthStore } from "@/lib/stores/auth-store";
import { useAttendanceStore } from "@/lib/stores/attendance-store";
import { usePaymentRequestsStore } from "@/lib/stores/payment-requests-store";
import { useDocumentsStore, Document } from "@/lib/stores/documents-store";
import { useLeaderboardStore } from "@/lib/stores/leaderboard-store";
import { useChatStore } from "@/lib/stores/chat-store";
import api from "@/lib/api";
import { openDocumentFile } from "@/lib/services/document-files";
import { uploadToCloudinary } from "@/lib/cloudinary";
import { profileErrorMessage, saveMyProfile } from "@/lib/profile";
import {
  studentGradingService,
  StudentGradeRecord,
} from "@/lib/services/student-grading.service";
import StudentOverview from "@/components/overview/student-overview";
import FeeBanner from "@/components/overview/fee-banner";
import type { GradeSummary } from "@/lib/grades/grade-summary";
import {
  addDays,
  defaultWeekOfYear,
  formatWeekRange,
  getAvailableYears,
  getStartOfWeek,
  getWeeksInYear,
  isSameWeek,
} from "@/lib/schedule/week";
import { useChangedDayLink, useScheduleDayLink } from "@/lib/schedule/day-link";
import {
  LessonLeaveBadge,
  LessonLeaveButtons,
  ScheduleLeave,
} from "@/components/leave/schedule-leave";
import {
  buildWeekSchedule,
  lastScheduleDate,
  LESSON_PHASE_LABEL,
  lessonKindText,
} from "@/lib/schedule/week-schedule";
import type { LearningState } from "@/lib/learning/api";
import { isLearning } from "@/lib/learning/family";
import { usePastClasses } from "@/lib/learning/use-past-classes";
import { logError } from "@/lib/log";
import { ALL_ITEMS, GUIDE, pathOf } from "@/lib/navigation";

interface StudentDashboardProps {
  user: {
    id: string;
    name: string;
    email: string;
    phone?: string;
    role: string;
    studentCode: string;
    gender: string;
    avatarUrl?: string;
  };
  onLogout: () => void;
}

function SettingsModal({
  user,
  onClose,
}: {
  user: {
    _id?: string;
    id?: string;
    name: string;
    email: string;
    phone?: string;
    studentCode: string;
    parentName?: string;
    parentPhone?: string;
    dateOfBirth?: string;
    gender?: string;
    avatarUrl?: string;
  };
  onClose: () => void;
}) {
  // State để hiển thị preview ảnh
  const [avatarPreview, setAvatarPreview] = useState<string | null>(
    user.avatarUrl || null,
  );
  const [showImagePreview, setShowImagePreview] = useState(false);
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [isEditing, setIsEditing] = useState(false);
  const [isLoading, setIsLoading] = useState(false);

  // Form state. HS chỉ tự sửa họ tên, SĐT, ảnh; ngày sinh / giới tính do trung tâm cập nhật.
  const [formData, setFormData] = useState({
    name: user.name,
    phone: user.phone || "",
  });

  // Xử lý khi chọn file ảnh
  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) {
      const url = URL.createObjectURL(file);
      setAvatarPreview(url);
      setSelectedFile(file);
    }
  };

  // Hàm kích hoạt input file
  const handleEditAvatar = () => {
    if (isEditing) {
      fileInputRef.current?.click();
    }
  };

  const handleInputChange = (field: string, value: string) => {
    setFormData((prev) => ({ ...prev, [field]: value }));
  };

  const handleSave = async () => {
    setIsLoading(true);
    try {
      const userId = user._id || user.id;
      if (!userId) {
        toast.error("Không tìm thấy thông tin người dùng");
        return;
      }

      let avatarUrl = user.avatarUrl;

      if (selectedFile) {
        try {
          avatarUrl = await uploadToCloudinary(selectedFile);
        } catch (error) {
          toast.error("Không thể tải ảnh lên. Vui lòng thử lại.");
          setIsLoading(false);
          return;
        }
      }

      // Tự sửa hồ sơ: chỉ name, phone, avatarUrl (PATCH /users/me/profile); cập nhật auth-store.
      await saveMyProfile({
        name: formData.name,
        phone: formData.phone,
        avatarUrl,
      });

      toast.success("Cập nhật thông tin thành công!");
      setIsEditing(false);
      // Reload page to reflect changes or rely on parent refetch
      window.location.reload();
    } catch (error: unknown) {
      toast.error(profileErrorMessage(error, "Cập nhật thất bại"));
    } finally {
      setIsLoading(false);
    }
  };

  return (
    <div className="fixed inset-0 bg-black/40 flex items-center justify-center z-50 px-3 animate-in fade-in duration-200">
      <Card className="w-full max-w-2xl p-6 max-h-[90vh] overflow-y-auto bg-white shadow-2xl rounded-2xl [&::-webkit-scrollbar]:hidden [-ms-overflow-style:none] [scrollbar-width:none]">
        {/* Header */}
        <div className="flex justify-between items-start mb-2">
          <div>
            <h2 className="text-xl font-bold text-gray-900">Thông tin</h2>
          </div>
          <button
            onClick={onClose}
            className="text-gray-500 hover:text-gray-600 transition-colors"
          >
            <svg
              xmlns="http://www.w3.org/2000/svg"
              width="24"
              height="24"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
              strokeLinejoin="round"
            >
              <path d="M18 6 6 18" />
              <path d="m6 6 12 12" />
            </svg>
          </button>
        </div>
        {/* Avatar */}
        <div className="flex flex-col items-center justify-center py-6">
          <div className="relative">
            <div
              className={`w-28 h-28 rounded-full overflow-hidden border-4 border-white shadow-lg ring-2 ring-blue-100 bg-gray-100 flex items-center justify-center ${!isEditing && avatarPreview ? "cursor-pointer hover:opacity-90 transition-opacity" : ""}`}
              onClick={() => {
                if (!isEditing && avatarPreview) {
                  setShowImagePreview(true);
                }
              }}
            >
              {avatarPreview ? (
                <img
                  src={avatarPreview}
                  alt="Profile"
                  className="w-full h-full object-cover"
                />
              ) : (
                <div className="w-full h-full flex items-center justify-center bg-blue-600 text-white text-4xl font-bold select-none">
                  {user.name.charAt(0).toUpperCase()}
                </div>
              )}
            </div>

            {isEditing && (
              <button
                onClick={handleEditAvatar}
                className="absolute bottom-0 right-0 bg-white p-2 rounded-full shadow-md border border-gray-200 text-gray-700 hover:text-blue-600 hover:bg-blue-50 transition-all active:scale-95"
                title="Đổi ảnh đại diện"
              >
                <Camera size={17} />
              </button>
            )}
          </div>

          <input
            type="file"
            ref={fileInputRef}
            className="hidden"
            accept="image/*"
            onChange={handleFileChange}
          />
        </div>
        {/* Image Preview Modal */}
        {showImagePreview && avatarPreview && (
          <div
            className="fixed inset-0 z-60 flex items-center justify-center bg-black/20 backdrop-blur-sm animate-in fade-in duration-300"
            onClick={() => setShowImagePreview(false)}
          >
            <div
              className="relative w-[30vw] max-w-4xl aspect-square md:aspect-auto md:h-auto flex items-center justify-center animate-in zoom-in-50 duration-300 ease-out"
              onClick={(e) => e.stopPropagation()}
            >
              <img
                src={avatarPreview}
                alt="Profile Large"
                className="w-full h-auto max-h-[90vh] object-cover rounded-3xl shadow-2xl border-[6px] border-white"
              />
              <button
                onClick={() => setShowImagePreview(false)}
                className="absolute -top-4 -right-4 bg-white text-gray-900 rounded-full p-2 shadow-lg hover:bg-gray-100 transition-colors"
              >
                <svg
                  xmlns="http://www.w3.org/2000/svg"
                  width="24"
                  height="24"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                >
                  <line x1="18" y1="6" x2="6" y2="18"></line>
                  <line x1="6" y1="6" x2="18" y2="18"></line>
                </svg>
              </button>
            </div>
          </div>
        )}
        {/* Form Inputs */}
        <div className="space-y-4 text-sm">
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div className="space-y-2">
              <label className="text-gray-700 font-medium">Họ và tên</label>
              <input
                className={`w-full rounded-lg border px-3 py-2.5 transition-all ${
                  isEditing
                    ? "border-blue-300 focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500"
                    : "border-gray-300"
                }`}
                value={isEditing ? formData.name : user.name}
                onChange={(e) => handleInputChange("name", e.target.value)}
                readOnly={!isEditing}
              />
            </div>
            <div className="space-y-2">
              <label className="text-gray-700 font-medium">Giới tính</label>
              <input
                className="w-full rounded-lg border border-gray-300 px-3 py-2.5 focus:outline-none bg-gray-50 text-gray-700"
                value={
                  user.gender === "male"
                    ? "Nam"
                    : user.gender === "female"
                      ? "Nữ"
                      : user.gender === "other"
                        ? "Khác"
                        : "Chưa cập nhật"
                }
                readOnly
              />
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div className="space-y-2">
              <label className="text-gray-700 font-medium">Ngày sinh</label>
              <input
                className="w-full rounded-lg border border-gray-300 px-3 py-2.5 focus:outline-none bg-gray-50 text-gray-700"
                value={
                  user.dateOfBirth
                    ? new Date(user.dateOfBirth).toLocaleDateString("vi-VN")
                    : "Chưa cập nhật"
                }
                readOnly
              />
            </div>
            <div className="space-y-2">
              <label className="text-gray-700 font-medium">Số điện thoại</label>
              <input
                className={`w-full rounded-lg border px-3 py-2.5 transition-all ${
                  isEditing
                    ? "border-blue-300 focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500"
                    : "border-gray-300"
                }`}
                value={
                  isEditing ? formData.phone : user.phone || "Chưa cập nhật"
                }
                onChange={(e) => handleInputChange("phone", e.target.value)}
                readOnly={!isEditing}
              />
            </div>
          </div>

          <div className="space-y-2">
            <label className="text-gray-700 font-medium">Mã số học sinh</label>
            <input
              className="w-full rounded-lg border border-gray-300 px-3 py-2.5"
              defaultValue={user.studentCode || "Chưa có"}
              readOnly
            />
          </div>

          <div className="space-y-2">
            <label className="text-gray-700 font-medium">Email</label>
            <input
              className="w-full rounded-lg border border-gray-300 px-3 py-2.5"
              defaultValue={user.email}
              readOnly
            />
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div className="space-y-2">
              <label className="text-gray-700 font-medium">
                Họ và tên phụ huynh
              </label>
              <input
                className="w-full rounded-lg border border-gray-300 px-3 py-2.5"
                defaultValue={user.parentName || "Chưa có"}
                readOnly
              />
            </div>
            <div className="space-y-2">
              <label className="text-gray-700 font-medium">
                Số điện thoại phụ huynh
              </label>
              <input
                className="w-full rounded-lg border border-gray-300 px-3 py-2.5"
                defaultValue={user.parentPhone || "Chưa cập nhật"}
                readOnly
              />
            </div>
          </div>

          <div className="flex gap-3 pt-2">
            {!isEditing ? (
              <Button
                onClick={() => setIsEditing(true)}
                className="flex-1 bg-blue-600 hover:bg-blue-700 text-white shadow-lg shadow-blue-200"
              >
                <span>
                  <svg
                    xmlns="http://www.w3.org/2000/svg"
                    width="24"
                    height="24"
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="2"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    className="lucide lucide-user-round-pen-icon lucide-user-round-pen"
                  >
                    <path d="M2 21a8 8 0 0 1 10.821-7.487" />
                    <path d="M21.378 16.626a1 1 0 0 0-3.004-3.004l-4.01 4.012a2 2 0 0 0-.506.854l-.837 2.87a.5.5 0 0 0 .62.62l2.87-.837a2 2 0 0 0 .854-.506z" />
                    <circle cx="10" cy="8" r="5" />
                  </svg>
                </span>
                Chỉnh Sửa
              </Button>
            ) : (
              <>
                <Button
                  onClick={() => {
                    setIsEditing(false);
                    setFormData({
                      name: user.name,
                      phone: user.phone || "",
                    });
                  }}
                  variant="outline"
                  className="flex-1 border-gray-300 text-gray-700 hover:bg-gray-50"
                  disabled={isLoading}
                >
                  Hủy
                </Button>
                <Button
                  onClick={handleSave}
                  className="flex-1 bg-green-600 hover:bg-green-700 text-white shadow-lg shadow-green-200"
                  disabled={isLoading}
                >
                  {isLoading ? "Đang lưu..." : "Lưu thay đổi"}
                </Button>
              </>
            )}
          </div>
          <AccountSecuritySection />
        </div>
      </Card>
    </div>
  );
}

export default function StudentDashboard({
  user,
  onLogout,
}: StudentDashboardProps) {
  const section = useSection();
  const [avatarPreview, setAvatarPreview] = useState<string | null>(
    user.avatarUrl || null,
  );

  // Sync avatarPreview when user prop or fullUserDetails changes
  useEffect(() => {
    if (user.avatarUrl) {
      setAvatarPreview(user.avatarUrl);
    }
  }, [user.avatarUrl]);
  const [chatWith, setChatWith] = useState<ChatRecipient | null>(null);
  const [showSettings, setShowSettings] = useState(false);
  const [showDocumentsModal, setShowDocumentsModal] = useState(false);
  const [studentDocuments, setStudentDocuments] = useState<Document[]>([]);
  const [documentsLoading, setDocumentsLoading] = useState(false);
  const handleLogout = () => {
    toast.info("Đang đăng xuất...", {
      position: "top-right",
      autoClose: 500,
      hideProgressBar: true,
      closeOnClick: true,
      pauseOnHover: false,
      draggable: true,
      progress: undefined,
      theme: "light",
      transition: Bounce,
    });
    setTimeout(() => {
      onLogout();
    }, 500);
  };

  // Week navigation state
  const [selectedYear, setSelectedYear] = useState<number>(() =>
    new Date().getFullYear(),
  );
  const [selectedWeekStart, setSelectedWeekStart] = useState<Date>(() =>
    getStartOfWeek(new Date()),
  );

  // Fetch real data from API
  const {
    data: dashboardData,
    fetchDashboardData,
  } = useStudentDashboardStore();
  const { user: authUser } = useAuthStore();

  const { records: attendanceRecords, fetchAttendance } = useAttendanceStore();
  const { myRequests, fetchMyRequests } = usePaymentRequestsStore();
  const { fetchAvailableUsers } = useChatStore();

  const { fetchLeaderboard, fetchMyRank } = useLeaderboardStore();

  // State to hold full user details including sensitive/personal info not in initial props
  const [fullUserDetails, setFullUserDetails] = useState<any>(null);

  // REAL GRADING DATA INTEGRATION (Moved here to access authUser)
  const [studentGrades, setStudentGrades] = useState<StudentGradeRecord[]>([]);

  // Điểm trung bình và hạng do server tính; null khi chưa tải được
  const [gradeSummary, setGradeSummary] = useState<GradeSummary | null>(null);

  useEffect(() => {
    const userId = authUser?._id || user.id;
    if (!userId) return;
    studentGradingService
      .getMyGrades(userId)
      .then(setStudentGrades)
      .catch((err: unknown) => logError("Failed to fetch student grades", err));
    studentGradingService
      .getSummary(userId)
      .then(setGradeSummary)
      .catch((err: unknown) => logError("Failed to fetch grade summary", err));
  }, [authUser, user.id]);

  useEffect(() => {
    const fetchFullUserDetails = async () => {
      try {
        const userId = authUser?._id || user.id;
        if (userId) {
          const response = await api.get(`/users/${userId}`);
          setFullUserDetails(response.data);
        }
      } catch (error) {
        logError("Failed to fetch full user details:", error);
      }
    };
    fetchFullUserDetails();
  }, [authUser, user.id]);

  // Sync avatarPreview when fullUserDetails is loaded
  useEffect(() => {
    if (fullUserDetails?.avatarURL) {
      setAvatarPreview(fullUserDetails.avatarURL);
    } else if (fullUserDetails?.avatarUrl) {
      // Handle both casing just in case
      setAvatarPreview(fullUserDetails.avatarUrl);
    }
  }, [fullUserDetails]);

  // Fetch documents for student
  useEffect(() => {
    const fetchDocuments = async () => {
      try {
        setDocumentsLoading(true);
        const response = await api.get("/documents/for-student");
        setStudentDocuments(response.data);
      } catch (error) {
        logError("Failed to fetch documents:", error);
      } finally {
        setDocumentsLoading(false);
      }
    };
    if (authUser || user) {
      fetchDocuments();
    }
  }, [authUser, user]);

  // Tải tài liệu kèm header đăng nhập (không gắn token lên URL); server tự đếm lượt tải.
  const [downloadingDocId, setDownloadingDocId] = useState<string | null>(null);
  const handleDownloadDocument = async (doc: Document) => {
    if (downloadingDocId) return;
    setDownloadingDocId(doc._id);
    try {
      await openDocumentFile(doc);
      setStudentDocuments((docs) =>
        docs.map((d) =>
          d._id === doc._id ? { ...d, downloadCount: d.downloadCount + 1 } : d,
        ),
      );
    } catch (error) {
      toast.error((error as Error).message);
    } finally {
      setDownloadingDocId(null);
    }
  };

  useEffect(() => {
    if (user || authUser) {
      fetchMyRequests();
    }
  }, [user, authUser, fetchMyRequests]);

  const pendingPayments = myRequests.filter(
    (r) => r.status === "pending" || r.status === "overdue",
  );
  const totalPendingAmount = pendingPayments.reduce(
    (sum, r) => sum + r.finalAmount,
    0,
  );

  // Calculate the earliest date (account creation date)
  const accountCreatedAt = useMemo(() => {
    const createdAt = authUser?.createdAt;
    if (createdAt) {
      return getStartOfWeek(new Date(createdAt));
    }
    // Default to 1 year ago if no createdAt
    const oneYearAgo = new Date();
    oneYearAgo.setFullYear(oneYearAgo.getFullYear() - 1);
    return getStartOfWeek(oneYearAgo);
  }, [authUser?.createdAt]);

  // Current week start for comparison
  const currentWeekStart = useMemo(() => getStartOfWeek(new Date()), []);
  const currentDate = useMemo(() => new Date(), []);

  // Xem được cả tuần sau và các tuần đã xếp buổi học
  const lastDate = useMemo(
    () => lastScheduleDate(dashboardData?.scheduleSessions, currentDate),
    [dashboardData?.scheduleSessions, currentDate],
  );
  const availableYears = useMemo(
    () => getAvailableYears(accountCreatedAt, lastDate),
    [accountCreatedAt, lastDate],
  );

  const weeksInSelectedYear = useMemo(
    () => getWeeksInYear(selectedYear, accountCreatedAt, lastDate),
    [selectedYear, accountCreatedAt, lastDate],
  );

  // Check if current week is selected
  const isCurrentWeek = isSameWeek(selectedWeekStart, new Date());

  // Handle year change
  const handleYearChange = (year: number) => {
    setSelectedYear(year);
    const week = defaultWeekOfYear(
      getWeeksInYear(year, accountCreatedAt, lastDate),
      currentDate,
    );
    if (week) setSelectedWeekStart(week);
  };

  // Handle week change
  const handleWeekChange = (weekValue: string) => {
    setSelectedWeekStart(new Date(weekValue));
  };

  // Go to current week
  const goToCurrentWeek = () => {
    setSelectedYear(currentDate.getFullYear());
    setSelectedWeekStart(currentWeekStart);
  };

  // Mở từ dải "Hôm nay" ở Tổng quan (?ngay=...) thì vào đúng tuần của ngày đó
  useScheduleDayLink((day) => {
    const week = getStartOfWeek(day);
    setSelectedWeekStart(week);
    setSelectedYear(day.getFullYear());
  });

  useChangedDayLink(() => {
    const studentId = authUser?._id || user.id;
    // Chưa có dữ liệu thì lần tải đầu đang chạy.
    if (dashboardData && studentId) fetchDashboardData(studentId).catch(logError);
  });

  const weekSchedule = useMemo(
    () =>
      buildWeekSchedule({
        weekStart: selectedWeekStart,
        classes: dashboardData?.classes,
        sessions: dashboardData?.scheduleSessions,
        records: attendanceRecords,
      }),
    [selectedWeekStart, dashboardData, attendanceRecords],
  );

  const learningState: LearningState = fullUserDetails ?? {};
  // Không còn lớp đang học (bảo lưu, đã nghỉ có thể còn lớp đã kết thúc). Tải lớp bị lỗi thì giữ lịch tuần.
  const hasNoClass =
    !!dashboardData &&
    !dashboardData.scheduleFailed &&
    (dashboardData.classes.length === 0 || !isLearning(learningState)) &&
    weekSchedule.every((day) => day.lessons.length === 0);
  const pastClasses = usePastClasses(
    section === "progress" || (section === "schedule" && hasNoClass)
      ? authUser?._id || user.id
      : undefined,
  );

  useEffect(() => {
    // Fetch dashboard data when component mounts
    const studentId = authUser?._id || user.id;
    if (studentId) {
      fetchDashboardData(studentId).catch(logError);
      // Fetch attendance records for this student
      fetchAttendance({ studentId }).catch(logError);
      // Bảng xếp hạng: server tự lọc theo cơ sở của học sinh (gửi cơ sở khác => 403),
      // nên không gửi branchId. HS chỉ nhận tối đa 20 dòng.
      fetchLeaderboard({ limit: 20 }).catch(logError);
      // Fetch my rank
      fetchMyRank().catch(logError);
      // Fetch real teacher contacts
      fetchAvailableUsers().catch(logError);
    }
  }, [
    authUser,
    user.id,
    fetchDashboardData,
    fetchAttendance,
    fetchLeaderboard,
    fetchMyRank,
    fetchAvailableUsers,
  ]);

  return (
    <AppShell
      role="student"
      user={user}
      avatarUrl={avatarPreview}
      onOpenProfile={() => setShowSettings(true)}
      onLogout={handleLogout}
    >
      {/* Màn "Tất cả mục" đã có mục Học phí */}
      {section !== ALL_ITEMS && section !== GUIDE && pendingPayments.length > 0 && (
        <FeeBanner count={pendingPayments.length} amount={totalPendingAmount} />
      )}

      <Section name="overview">
        <StudentOverview
          studentId={authUser?._id || user.id}
          name={user.name}
          grades={gradeSummary}
          state={learningState}
        />
      </Section>

      <Section name="schedule">
        <ScheduleLeave studentId={authUser?._id || user.id} weekStart={selectedWeekStart}>
        <Card className="p-6 space-y-5">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <p className="text-sm text-gray-600">
              {isCurrentWeek ? "Tuần này" : `Tuần ${formatWeekRange(selectedWeekStart)}`}
            </p>
            <div className="flex flex-wrap items-center gap-2">
              {/* Year Selector */}
              <select
                aria-label="Chọn năm"
                value={selectedYear}
                onChange={(e) => handleYearChange(Number(e.target.value))}
                className="px-3 py-2 text-sm border border-gray-200 rounded-lg bg-white hover:border-blue-300 focus:outline-none focus:ring-2 focus:ring-blue-500 focus:border-transparent cursor-pointer"
              >
                {availableYears.map((year) => (
                  <option key={year} value={year}>
                    {year}
                  </option>
                ))}
              </select>

              {/* Week Selector */}
              <select
                aria-label="Chọn tuần"
                value={
                  weeksInSelectedYear.find(
                    (w) =>
                      w.startDate.toDateString() ===
                      selectedWeekStart.toDateString(),
                  )?.value || ""
                }
                onChange={(e) => handleWeekChange(e.target.value)}
                className="px-3 py-2 text-sm border border-gray-200 rounded-lg bg-white hover:border-blue-300 focus:outline-none focus:ring-2 focus:ring-blue-500 focus:border-transparent cursor-pointer min-w-35"
              >
                {weeksInSelectedYear.map((week) => (
                  <option key={week.value} value={week.value}>
                    {week.label}
                  </option>
                ))}
              </select>

              {/* Current Week Button */}
              <Button
                variant="outline"
                size="sm"
                onClick={goToCurrentWeek}
                className="text-sm whitespace-nowrap border-gray-200 hover:bg-gray-50"
              >
                Tuần hiện tại
              </Button>
            </div>
          </div>

          {hasNoClass && (
            <NoClassNote
              text="Bạn chưa được xếp vào lớp nào."
              state={learningState}
              progressHref={pastClasses.items?.length ? pathOf("student", "progress") : null}
            />
          )}
          <div hidden={hasNoClass} className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-7 gap-3">
            {weekSchedule.map((day, dayIndex) => {
              // Mờ đi khi ngày đã qua, hoặc hôm nay đã học xong hết
              const isPast =
                day.isPast ||
                (day.lessons.length > 0 &&
                  day.lessons.every((lesson) => lesson.phase === "past"));

              return (
                <DayColumn
                  key={day.date.toISOString()}
                  index={dayIndex}
                  date={day.date}
                  isToday={day.isToday}
                  isPast={day.isPast}
                  dimmed={isPast}
                >
                  {day.lessons.length > 0 ? (
                    <div className="flex-1 p-3 text-center flex flex-col">
                      <div className="divide-y divide-gray-200">
                        {day.lessons.map((lesson) => (
                          <div
                            key={lesson.key}
                            className="space-y-2 py-3 first:pt-0"
                          >
                            <div
                              className={`inline-flex max-w-full px-3 py-1 rounded-full text-xs font-bold ${
                                lesson.phase === "past"
                                  ? "bg-gray-100 text-gray-700"
                                  : "bg-blue-100 text-blue-700"
                              }`}
                            >
                              {lesson.className}
                            </div>
                            {lesson.kind !== "regular" && (
                              <div className="text-xs font-semibold text-purple-700">
                                {lessonKindText(lesson)}
                              </div>
                            )}
                            <div className="text-xs text-gray-600">
                              <InlineIcon icon={MapPin} />
                              {lesson.room || "Chưa xếp phòng"}
                            </div>
                            <div className="text-sm text-gray-900 font-bold">
                              {lesson.startTime}-{lesson.endTime}
                            </div>
                            {lesson.teacherName && (
                              <div className="text-xs text-gray-600">
                                <InlineIcon icon={UserRound} />
                                {lesson.teacherName}
                              </div>
                            )}
                            {/* Attendance Status */}
                            {lesson.attendance ? (
                              <AttendanceChip lesson={lesson} />
                            ) : (
                              <LessonLeaveBadge lesson={lesson} date={day.date}>
                                <LessonChip>{LESSON_PHASE_LABEL[lesson.phase]}</LessonChip>
                              </LessonLeaveBadge>
                            )}
                            <LessonLeaveButtons lesson={lesson} date={day.date} />
                          </div>
                        ))}
                      </div>
                      <Button
                        variant="outline"
                        className="mt-auto min-h-10 w-full text-xs"
                        onClick={() => setShowDocumentsModal(true)}
                      >
                        <InlineIcon icon={FileText} />
                        Tài liệu
                      </Button>
                    </div>
                  ) : (
                    <NoLessons />
                  )}
                </DayColumn>
              );
            })}
          </div>
        </Card>
        </ScheduleLeave>
      </Section>

      {/* LRN-01: xem và nộp bài tập */}
      <Section name="assignments">
        <StudentAssignmentsTab />
      </Section>

      <Section name="progress">
        <LearningProgress
          studentId={authUser?._id || user.id}
          name={user.name}
          question="Muốn học lại?"
          state={learningState}
          pastClasses={pastClasses}
        >
          <ProgressPanel title="Tiến độ học tập" grades={studentGrades} summary={gradeSummary} />
        </LearningProgress>
      </Section>

      <Section name="grades">
        <GradesPanel grades={studentGrades} summary={gradeSummary} />
      </Section>

      <Section name="leaderboard">
        <LeaderboardPanel />
      </Section>

      <Section name="contacts">
        <ContactsPanel
          classes={dashboardData?.classes ?? []}
          onChat={setChatWith}
        />
      </Section>

      <Section name="payments">
        <FeesSummary
          scholarship={
            authUser?.scholarshipPercent
              ? `${authUser.scholarshipPercent}%`
              : authUser?.hasScholarship
                ? "Có"
                : "Không có"
          }
        />
      </Section>

      <Section name="documents">
        <Card className="overflow-hidden">
          <DocumentsList
            documents={studentDocuments}
            isLoading={documentsLoading}
            onDownload={handleDownloadDocument}
            downloadingId={downloadingDocId}
          />
        </Card>
      </Section>

      <Section name="incidents">
        <IncidentReport userName={user.name} userEmail={user.email} userRole={user.role} />
      </Section>

      <Section name="evaluations">
        <StudentEvaluationTab userId={user.id} />
      </Section>

      {chatWith && (
        <ChatWindow key={chatWith._id} recipient={chatWith} onClose={() => setChatWith(null)} />
      )}
      {showSettings && (
        <SettingsModal
          user={fullUserDetails || user}
          onClose={() => setShowSettings(false)}
        />
      )}
      {showDocumentsModal && (
        <DocumentsDialog
          documents={studentDocuments}
          isLoading={documentsLoading}
          onClose={() => setShowDocumentsModal(false)}
          onDownload={handleDownloadDocument}
          downloadingId={downloadingDocId}
        />
      )}
    </AppShell>
  );
}
