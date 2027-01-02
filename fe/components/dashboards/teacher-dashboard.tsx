"use client";
import AccountSecuritySection from "@/components/account/account-security-section";
import { useEffect, useMemo, useState, useRef } from "react";
import { Bounce, toast } from "react-toastify";
import {
  BarChart,
  Bar,
  CartesianGrid,
  XAxis,
  YAxis,
  Tooltip,
  ResponsiveContainer,
} from "recharts";
import { Banknote, Camera, TriangleAlert } from "lucide-react";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { useConfirm } from "@/components/ui/confirm-dialog";
import AppShell from "@/components/shell/app-shell";
import { Section } from "@/components/shell/section";
import ChatWindow, { type ChatRecipient } from "@/components/chat-window";
import ContactRow from "@/components/contact-row";
import IncidentReport from "@/components/pages/incident-report";
import { useClassesStore } from "@/lib/stores/classes-store";
import { useScheduleStore } from "@/lib/stores/schedule-store";
import { useDocumentsStore } from "@/lib/stores/documents-store";
import { useAuthStore } from "@/lib/stores/auth-store";
import { useLeaderboardStore } from "@/lib/stores/leaderboard-store";
import { useFinanceStore, type TeacherPayout } from "@/lib/stores/finance-store";
import api from "@/lib/api";
import TeacherWeekGrid, {
  type OpenLesson,
} from "@/components/teacher/schedule/teacher-week-grid";
import { useTeacherWeek } from "@/lib/schedule/use-teacher-week";
import { uploadToCloudinary } from "@/lib/cloudinary";
import { TeacherLeaveDetail, TeacherLeavesButton } from "@/components/leave/teacher-leaves";
import LessonAttendanceDialog from "@/components/teacher/attendance/lesson-attendance-dialog";
import ClassesPanel from "@/components/teacher/classes-panel";
import DocumentsPanel from "@/components/teacher/documents/documents-panel";
import LeaderboardCard from "@/components/leaderboard/leaderboard-card";
import LeaderboardStats from "@/components/leaderboard/leaderboard-stats";
import { Icon, IconTile } from "@/components/ui/icon";
import TeacherOverview from "@/components/overview/teacher-overview";
import { OverviewCard, OverviewLoading, OverviewPageLoading } from "@/components/overview/overview-ui";
import PageHeading from "@/components/shell/page-heading";
import { lessonGreeting } from "@/lib/overview/today";
import { LessonLink } from "@/lib/attendance/open-lesson";
import { focusDay, ScheduleDayLink, useChangedDayLink } from "@/lib/schedule/day-link";
import type { Lesson } from "@/lib/schedule/week-schedule";
import TeacherGradingTab from "@/components/teacher-grading-tab";
import TeacherAssignments from "@/components/teacher/assignments/teacher-assignments";
import TeacherRatingsTab from "@/components/teacher-ratings-tab";
import {
  WEEKDAY_LABELS,
  defaultWeekOfYear,
  formatWeekRange,
  getAvailableYears,
  getStartOfWeek,
  getWeeksInYear,
  isSameWeek,
} from "@/lib/schedule/week";
import { logError } from "@/lib/log";
import { notify } from "@/lib/notify";
import { useReducedMotion } from "@/lib/motion";

/**
 * Tạm ẩn tab "Tiền lương": bảng lương phía admin đang tắt (PAYROLL_TAB_ENABLED trong
 * admin-dashboard), giáo viên mở ra chỉ thấy trống. Bật lại cùng lúc với admin.
 */
const PAYROLL_TAB_ENABLED = false;

interface TeacherDashboardProps {
  user: {
    id: string;
    name: string;
    email: string;
    role: string;
    teacherCode?: string;
    phone?: string;
    avatarUrl?: string;
  };
  onLogout: () => void;
}


interface StudentItem {
  _id: string;
  name: string;
  email: string;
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
    role: string;
    phone?: string;
    teacherCode?: string;
    qualification?: string;
    teacherNote?: string;
    avatarUrl?: string;
  };
  onClose: () => void;
}) {
  const [avatarPreview, setAvatarPreview] = useState<string | null>(
    user.avatarUrl || null,
  );
  const [showImagePreview, setShowImagePreview] = useState(false);
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [isEditing, setIsEditing] = useState(false);
  const [isLoading, setIsLoading] = useState(false);

  // GV chỉ tự sửa được họ tên, số điện thoại, ảnh (PATCH /users/me/profile).
  // Trình độ và ghi chú do trung tâm cập nhật nên chỉ hiển thị.
  const [formData, setFormData] = useState({
    name: user.name,
    phone: user.phone || "",
  });

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) {
      const url = URL.createObjectURL(file);
      setAvatarPreview(url);
      setSelectedFile(file);
    }
  };

  const handleEditAvatar = () => {
    if (isEditing) {
      fileInputRef.current?.click();
    }
  };

  const handleInputChange = (field: string, value: string) => {
    setFormData((prev) => ({ ...prev, [field]: value }));
  };

  const handleSave = async () => {
    const name = formData.name.trim();
    if (!name) {
      toast.error("Vui lòng nhập họ và tên");
      return;
    }
    setIsLoading(true);
    try {
      let avatarUrl = user.avatarUrl;

      if (selectedFile) {
        try {
          avatarUrl = await uploadToCloudinary(selectedFile);
        } catch {
          toast.error("Không thể tải ảnh lên. Vui lòng thử lại.");
          setIsLoading(false);
          return;
        }
      }

      await api.patch("/users/me/profile", {
        name,
        phone: formData.phone.trim(),
        ...(avatarUrl ? { avatarUrl } : {}),
      });

      toast.success("Cập nhật thông tin thành công!", {
        position: "top-right",
        autoClose: 3000,
        hideProgressBar: false,
        closeOnClick: true,
        pauseOnHover: true,
        draggable: true,
        progress: undefined,
        theme: "light",
        transition: Bounce,
      });
      setIsEditing(false);
      window.location.reload();
    } catch (error: unknown) {
      // Hiện câu của BE (message có thể là chuỗi hoặc mảng lỗi validate).
      const message = (error as { response?: { data?: { message?: unknown } } })
        .response?.data?.message;
      const text = Array.isArray(message)
        ? message.filter((m) => typeof m === "string").join(". ")
        : typeof message === "string"
          ? message
          : "";
      toast.error(text || "Cập nhật thất bại", {
        position: "top-right",
        autoClose: 3000,
        hideProgressBar: false,
        closeOnClick: true,
        pauseOnHover: true,
        draggable: true,
        progress: undefined,
        theme: "light",
        transition: Bounce,
      });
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
                /* eslint-disable-next-line @next/next/no-img-element */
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
              {/* eslint-disable-next-line @next/next/no-img-element */}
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
                className={`w-full rounded-lg border px-3 py-2.5 transition-all ${isEditing
                  ? "border-blue-300 focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500"
                  : "border-gray-300"
                  }`}
                value={isEditing ? formData.name : user.name}
                onChange={(e) => handleInputChange("name", e.target.value)}
                readOnly={!isEditing}
              />
            </div>
            <div className="space-y-2">
              <label className="text-gray-700 font-medium">Số điện thoại</label>
              <input
                className={`w-full rounded-lg border px-3 py-2.5 transition-all ${isEditing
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
            <label className="text-gray-700 font-medium">Email</label>
            <input
              className="w-full rounded-lg border border-gray-300 px-3 py-2.5 bg-gray-50 text-gray-500 cursor-not-allowed"
              defaultValue={user.email}
              readOnly
            />
          </div>

          <div className="space-y-2">
            <label className="text-gray-700 font-medium">Mã giáo viên</label>
            <input
              className="w-full rounded-lg border border-gray-300 px-3 py-2.5 bg-gray-50 text-gray-500 cursor-not-allowed"
              defaultValue={user.teacherCode || "Chưa có"}
              readOnly
            />
          </div>

          <div className="space-y-2">
            <label className="text-gray-700 font-medium">
              Trình độ chuyên môn
            </label>
            <input
              className="w-full rounded-lg border border-gray-300 px-3 py-2.5 bg-gray-50 text-gray-500 cursor-not-allowed"
              value={user.qualification || "Chưa cập nhật"}
              readOnly
            />
          </div>

          <div className="space-y-2">
            <label className="text-gray-700 font-medium">Ghi chú</label>
            <textarea
              rows={3}
              className="w-full rounded-lg border border-gray-300 px-3 py-2.5 bg-gray-50 text-gray-500 cursor-not-allowed"
              value={user.teacherNote || "Chưa có ghi chú"}
              readOnly
            />
            <p className="text-xs text-gray-500">
              Liên hệ trung tâm để cập nhật trình độ / ghi chú
            </p>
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

// Helper function to get week date range
function getWeekRange() {
  const now = new Date();
  const dayOfWeek = now.getDay();
  const diffToMonday = dayOfWeek === 0 ? -6 : 1 - dayOfWeek;
  const monday = new Date(now);
  monday.setDate(now.getDate() + diffToMonday);
  monday.setHours(0, 0, 0, 0);

  const sunday = new Date(monday);
  sunday.setDate(monday.getDate() + 6);
  sunday.setHours(23, 59, 59, 999);

  return { startDate: monday.toISOString(), endDate: sunday.toISOString() };
}

export default function TeacherDashboard({
  user,
  onLogout,
}: TeacherDashboardProps) {
  const animated = !useReducedMotion();
  const [chatWith, setChatWith] = useState<ChatRecipient | null>(null);
  const [timetableAttendance, setTimetableAttendance] =
    useState<OpenLesson | null>(null);
  /** Đổi số này để "Buổi dạy hôm nay" ở Tổng quan tải lại. */
  const [scheduleVersion, setScheduleVersion] = useState(0);
  const [showSettings, setShowSettings] = useState(false);

  // Week navigation state
  const [selectedWeekStart, setSelectedWeekStart] = useState<Date>(
    getStartOfWeek(new Date()),
  );
  const [selectedYear, setSelectedYear] = useState<number>(
    new Date().getFullYear(),
  );

  // State to hold full user details including sensitive/personal info not in initial props
  const [fullUserDetails, setFullUserDetails] = useState<Record<
    string,
    unknown
  > | null>(null);

  // Fetch full teacher data
  useEffect(() => {
    if (user?.id) {
      api
        .get(`/users/${user.id}`)
        .then((res: { data: Record<string, unknown> }) => {
          // Check if response data is wrapped in 'user' field or is direct
          const userData =
            (res.data.user as Record<string, unknown>) || res.data;
          setFullUserDetails(userData);
        })
        .catch((err: unknown) => {
          logError("Failed to fetch full user details:", err);
        });
    }
  }, [user.id]);

  const avatarPreview = useMemo(() => {
    if (fullUserDetails?.avatarUrl) return fullUserDetails.avatarUrl as string;
    if (user.avatarUrl) return user.avatarUrl;
    return null;
  }, [user.avatarUrl, fullUserDetails]);

  // Stores
  const {
    classes,
    fetchClasses,
    isLoading: classesLoading,
    isLoaded: classesLoaded,
    error: classesError,
  } = useClassesStore();
  const { fetchTeacherSchedule } = useScheduleStore();
  const { fetchMyDocuments } = useDocumentsStore();
  const {
    leaderboard,
    loading: leaderboardLoading,
    error: leaderboardError,
    fetchTeacherLeaderboard,
  } = useLeaderboardStore();

  const { 
    myPayouts,
    fetchMyPayouts,
    confirmPayout,
    isLoading: financeLoading,
  } = useFinanceStore();
  const confirm = useConfirm();


  // Week navigation logic
  const accountStartDate = useMemo(() => {
    const authUser = useAuthStore.getState().user;
    const authUserCreatedAt = authUser?.createdAt;
    if (authUserCreatedAt) return getStartOfWeek(new Date(authUserCreatedAt));
    const oneYearAgo = new Date();
    oneYearAgo.setFullYear(oneYearAgo.getFullYear() - 1);
    return getStartOfWeek(oneYearAgo);
  }, []);

  const isCurrentWeek = useMemo(
    () => isSameWeek(selectedWeekStart, new Date()),
    [selectedWeekStart],
  );

  // Xem được cả tuần sau và các tuần đã xếp buổi học
  const {
    days: weekDays,
    lastDate,
    isReady: weekReady,
    failed: weekFailed,
    reload: reloadWeek,
  } = useTeacherWeek(selectedWeekStart, classes);

  const availableYears = useMemo(
    () => getAvailableYears(accountStartDate, lastDate),
    [accountStartDate, lastDate],
  );

  const weeksInSelectedYear = useMemo(
    () => getWeeksInYear(selectedYear, accountStartDate, lastDate),
    [selectedYear, accountStartDate, lastDate],
  );

  const handleYearChange = (year: number) => {
    setSelectedYear(year);
    const now = new Date();
    const week = defaultWeekOfYear(
      getWeeksInYear(year, accountStartDate, lastDate),
      now,
    );
    if (week) setSelectedWeekStart(week);
  };

  const handleWeekChange = (weekValue: string) => {
    const week = weeksInSelectedYear.find((w) => w.value === weekValue);
    if (week) {
      setSelectedWeekStart(week.startDate);
    }
  };

  const goToCurrentWeek = () => {
    const currentDate = new Date();
    setSelectedYear(currentDate.getFullYear());
    setSelectedWeekStart(getStartOfWeek(currentDate));
  };

  const showWeekOf = (day: Date) => {
    setSelectedYear(day.getFullYear());
    setSelectedWeekStart(getStartOfWeek(day));
  };

  useChangedDayLink(reloadWeek);

  /** Buổi mà thông báo nhắc điểm danh nói tới; undefined khi không có trong tuần của buổi đó. */
  const openLinkedLesson = (lesson: Lesson | undefined, date: Date) => {
    focusDay(date);
    if (lesson && lesson.attendance !== "cancelled") {
      const classData = classes.find((c) => c._id === lesson.classId);
      setTimetableAttendance({ lesson, classData, date });
    } else if (lesson) {
      notify.info("Buổi này đã nghỉ. Thầy/cô không cần điểm danh.", 8000);
    } else if (!classesLoaded) {
      notify.error("Chưa tải được danh sách lớp nên chưa mở được buổi này. Tải lại trang rồi thử lại.", 8000);
    } else {
      notify.warning("Không thấy buổi này. Buổi học không còn trong lịch dạy của thầy/cô.", 8000);
    }
  };

  // Fetch data on mount
  useEffect(() => {
    // BE tự giới hạn lớp theo GV đăng nhập
    fetchClasses();

    // Fetch schedule for this week (sessions)
    const { startDate, endDate } = getWeekRange();
    fetchTeacherSchedule(user.id, startDate, endDate);

    // Fetch documents
    fetchMyDocuments();

    // Fetch leaderboard for teacher's students
    fetchTeacherLeaderboard({ limit: 10 });

    // Fetch my payouts
    if (PAYROLL_TAB_ENABLED) fetchMyPayouts();
  }, [
    user.id,
    fetchClasses,
    fetchTeacherSchedule,
    fetchMyDocuments,
    fetchTeacherLeaderboard,
    fetchMyPayouts,
  ]);

  const handleLogout = () => {
    toast.info("Đang đăng xuất...", {
      position: "top-right",
      autoClose: 250,
      hideProgressBar: true,
      closeOnClick: true,
      pauseOnHover: false,
      draggable: true,
      theme: "light",
      transition: Bounce,
    });
    setTimeout(() => {
      onLogout();
    }, 500);
  };

  // Bar data for chart
  const barData = useMemo(() => {
    return weekDays.map((d, i) => ({
      day: WEEKDAY_LABELS[i],
      students: d.lessons.reduce((sum, lesson) => {
        if (lesson.attendance === "cancelled") return sum;
        const cls = classes.find((c) => c._id === lesson.classId);
        return sum + (cls?.studentIds?.length || 0);
      }, 0),
    }));
  }, [weekDays, classes]);

  const handleConfirmPayout = async (payout: TeacherPayout) => {
    const confirmed = await confirm({
      title: `Thầy/cô đã nhận được ${payout.amount.toLocaleString("vi-VN")} đ?`,
      description: `${payout.classId?.name || "Lớp học ẩn"}, block ${payout.blockNumber}. Xác nhận rồi thì không hủy được nữa.`,
      confirmLabel: "Xác nhận đã nhận tiền",
    });
    if (!confirmed) return;

    try {
      await confirmPayout(payout._id);
      toast.success("Xác nhận đã nhận tiền thành công!");
      fetchMyPayouts();
    } catch (err: unknown) {
      const error = err as { response?: { data?: { message?: string } } };
      toast.error(error.response?.data?.message || "Lỗi khi xác nhận nhận tiền");
    }
  };

  // Get all students from all classes for contact
  const allStudents = useMemo(() => {
    const studentMap = new Map<string, StudentItem & { className: string }>();
    classes.forEach((c) => {
      c.students?.forEach((s) => {
        if (!studentMap.has(s._id)) {
          studentMap.set(s._id, { ...s, className: c.name });
        }
      });
    });
    return Array.from(studentMap.values());
  }, [classes]);

  return (
    <AppShell
      role="teacher"
      user={user}
      avatarUrl={avatarPreview}
      onOpenProfile={() => setShowSettings(true)}
      onLogout={handleLogout}
    >

      <Section name="overview" className="space-y-4">
        {!classesLoaded && !classesError ? (
          <>
            <PageHeading text={lessonGreeting("dạy", user.name, null, 0)} />
            <OverviewPageLoading />
          </>
        ) : (
          <>
            <TeacherOverview
              version={scheduleVersion}
              name={user.name}
              classes={classes}
              teacherId={user.id}
              onAttend={setTimetableAttendance}
            />

            <OverviewCard title="Thống kê số học sinh theo ngày">
              <div className="h-72 px-2 pb-4">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart
                    data={barData}
                    margin={{ top: 10, right: 20, left: 0, bottom: 10 }}
                  >
                    <CartesianGrid strokeDasharray="3 3" stroke="var(--color-gray-200)" />
                    <XAxis
                      dataKey="day"
                      tick={{ fontSize: 12, fill: "var(--color-gray-600)" }}
                    />
                    <YAxis
                      allowDecimals={false}
                      tick={{ fontSize: 12, fill: "var(--color-gray-600)" }}
                    />
                    <Tooltip />
                    <Bar
                      isAnimationActive={animated}
                      dataKey="students"
                      name="Học sinh"
                      fill="var(--color-blue-600)"
                      radius={[4, 4, 0, 0]}
                    />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </OverviewCard>
          </>
        )}
      </Section>

      <Section name="classes" className="space-y-3">
        <ClassesPanel classes={classes} loading={classesLoading} />
      </Section>

      <Section name="schedule">
        <Card className="p-5 space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <p className="text-sm text-gray-600">
              {isCurrentWeek
                ? "Bấm vào buổi học để điểm danh"
                : `Tuần ${formatWeekRange(selectedWeekStart)}`}
            </p>
            <div className="flex flex-wrap items-center gap-2">
              <TeacherLeavesButton />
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
          {classesLoading ? (
            <div className="text-center py-8 text-gray-500">
              Đang tải lịch dạy...
            </div>
          ) : (
            <>
              <ScheduleDayLink onShow={showWeekOf} />
              <LessonLink
                days={weekDays}
                isReady={weekReady && (classesLoaded || !!classesError)}
                onShow={(day) => {
                  showWeekOf(day);
                  reloadWeek();
                }}
                onFound={openLinkedLesson}
              />
              <TeacherWeekGrid
                days={weekDays}
                classes={classes}
                teacherId={user.id}
                failed={weekFailed}
                onRetry={reloadWeek}
                onOpen={setTimetableAttendance}
              />
            </>
          )}
        </Card>
      </Section>

      <Section name="documents" className="space-y-4">
        <DocumentsPanel classes={classes} />
      </Section>

      <Section name="ratings">
        <TeacherRatingsTab />
      </Section>

      <Section name="contacts">
        <Card className="overflow-hidden">
          <h2 className="px-4 pb-1.5 pt-3.5 text-[17px] font-extrabold text-gray-900">
            Liên hệ với học sinh
          </h2>
          {allStudents.length === 0 && (
            <p className="p-4 text-sm text-gray-600">
              Chưa có học sinh nào trong các lớp của bạn
            </p>
          )}
          <ul>
            {allStudents.map((s) => (
              <ContactRow
                key={s._id}
                name={s.name}
                detail={s.className}
                onChat={() => setChatWith({ _id: s._id, name: s.name, role: "student" })}
              />
            ))}
          </ul>
        </Card>
      </Section>

      <Section name="grading" className="space-y-10">
        <TeacherAssignments />
        <TeacherGradingTab />
      </Section>

      <Section name="incidents">
        <IncidentReport userName={user.name} userEmail={user.email} userRole={user.role} />
      </Section>

      <Section name="leaderboard" className="space-y-4">
        <LeaderboardCard leaderboard={leaderboard} loading={leaderboardLoading} error={leaderboardError} />
        <LeaderboardStats leaderboard={leaderboard} />
      </Section>

      {PAYROLL_TAB_ENABLED && (
      <Section name="payroll" className="space-y-4">
        <Card className="p-5">
          <div className="flex items-center justify-between mb-6">
            <div>
              <h3 className="text-xl font-bold text-gray-900">Lịch sử nhận lương mặt</h3>
              <p className="text-sm text-gray-500 mt-1">Xác nhận đã nhận tiền mặt từ Admin</p>
            </div>
            <Button 
              variant="outline" 
              size="sm" 
              onClick={() => fetchMyPayouts()}
              disabled={financeLoading}
            >
              Làm mới
            </Button>
          </div>

          {financeLoading && myPayouts.length === 0 ? (
            <OverviewLoading>Đang tải lịch sử nhận lương...</OverviewLoading>
          ) : myPayouts.length === 0 ? (
            <div className="text-center py-12 bg-gray-50 rounded-xl border-2 border-dashed border-gray-200">
              <IconTile icon={Banknote} className="mx-auto mb-3" />
              <p className="text-gray-500">Thầy/cô chưa có thông báo nhận lương nào.</p>
            </div>
          ) : (
            <div className="space-y-3">
              {myPayouts.map((payout) => (
                <Card key={payout._id} className="p-4">
                  <div className="flex items-center justify-between gap-4">
                    <div className="flex-1">
                      <div className="flex items-center gap-2 mb-1">
                        <span className="font-bold text-gray-900">{(payout.classId as any)?.name || "Lớp học ẩn"}</span>
                        <div className="px-2 py-0.5 rounded border border-blue-100 bg-blue-50 text-blue-700 text-[10px] font-medium uppercase tracking-wider">
                          Block {payout.blockNumber}
                        </div>
                      </div>
                      <div className="flex items-center gap-4 text-xs text-gray-500">
                        <span>Ngày phát: {new Date(payout.paymentDate).toLocaleDateString("vi-VN")}</span>
                        {payout.status === "confirmed" && (
                          <span className="text-emerald-600 font-medium">Đã xác nhận: {new Date(payout.confirmationDate!).toLocaleDateString("vi-VN")}</span>
                        )}
                      </div>
                    </div>

                    <div className="text-right">
                      <p className="text-lg font-bold text-emerald-600">
                        {new Intl.NumberFormat("vi-VN", { style: "currency", currency: "VND" }).format(payout.amount)}
                      </p>
                      <div className="mt-2">
                        {payout.status === "notified" ? (
                          <Button 
                            size="sm" 
                            className="bg-emerald-600 hover:bg-emerald-700 text-xs h-8"
                            onClick={() => handleConfirmPayout(payout)}
                            disabled={financeLoading}
                          >
                            Xác nhận đã nhận tiền
                          </Button>
                        ) : (
                          <div className="inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-medium bg-emerald-100 text-emerald-800">
                            Đã nhận tiền
                          </div>
                        )}
                      </div>
                    </div>
                  </div>
                </Card>
              ))}
            </div>
          )}
        </Card>

        <div className="bg-amber-50 border border-amber-200 rounded-lg p-4 text-amber-800 flex items-start gap-3">
          <Icon icon={TriangleAlert} />
          <p className="text-xs">
            Thầy/cô vui lòng chỉ bấm <b>&quot;Xác nhận đã nhận tiền&quot;</b> khi đã thực tế nhận đủ số tiền mặt từ Admin để đảm bảo tính minh bạch.
          </p>
        </div>
      </Section>
      )}

      {chatWith && (
        <ChatWindow key={chatWith._id} recipient={chatWith} onClose={() => setChatWith(null)} />
      )}
      {timetableAttendance && (
        <LessonAttendanceDialog
          open={timetableAttendance}
          teacherId={user.id}
          onClose={() => setTimetableAttendance(null)}
          onSaved={() => {
            setTimetableAttendance(null);
            reloadWeek();
            setScheduleVersion((n) => n + 1);
          }}
          onOutdated={() => {
            reloadWeek();
            setScheduleVersion((n) => n + 1);
          }}
        />
      )}
      <TeacherLeaveDetail />
      {showSettings && (
        <SettingsModal
          user={
            (fullUserDetails as typeof user & {
              _id?: string;
              qualification?: string;
              teacherNote?: string;
            }) || user
          }
          onClose={() => setShowSettings(false)}
        />
      )}
    </AppShell>
  );
}
