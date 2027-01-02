"use client";
import AccountSecuritySection from "@/components/account/account-security-section";
import { useMemo, useState, useEffect, useRef } from "react";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import AppShell from "@/components/shell/app-shell";
import { Section, useSection } from "@/components/shell/section";
import ChatWindow, { type ChatRecipient } from "@/components/chat-window";
import ContactRow from "@/components/contact-row";
import IncidentReport from "@/components/pages/incident-report";
import {
  useParentDashboardStore,
  type ChildInfo,
} from "@/lib/stores/parent-dashboard-store";
import ProgressPanel from "@/components/grades/progress-panel";
import ChildDetailDialog from "@/components/parent/child-detail-dialog";
import ChildPanel from "@/components/parent/child-panel";
import ChildSwitcher from "@/components/parent/child-switcher";
import FeesPanel from "@/components/parent/fees-panel";
import { DayColumn, NoLessons } from "@/components/schedule/day-column";
import { AttendanceChip, LessonChip } from "@/components/schedule/lesson-status";
import { InlineIcon } from "@/components/ui/icon";
import LearningProgress from "@/components/learning/learning-progress";
import NoClassNote from "@/components/learning/no-class-note";
import NoChildCard from "@/components/parent/no-child-card";
import UnlinkedNotice from "@/components/parent/unlinked-notice";
import { totalOf, unpaidFees } from "@/lib/payments/fees";
import { usePaymentRequestsStore } from "@/lib/stores/payment-requests-store";
import { Camera, MapPin, UserRound } from "lucide-react";
import { useAuthStore } from "@/lib/stores/auth-store";
import api from "@/lib/api";
import { uploadToCloudinary } from "@/lib/cloudinary";
import { profileErrorMessage, saveMyProfile } from "@/lib/profile";
import {
  addDays,
  defaultWeekOfYear,
  formatWeekRange,
  getAvailableYears,
  getStartOfWeek,
  getWeeksInYear,
  isSameWeek,
} from "@/lib/schedule/week";
import {
  buildWeekSchedule,
  lastScheduleDate,
  LESSON_PHASE_LABEL,
  lessonKindText,
} from "@/lib/schedule/week-schedule";
import { Bounce, toast } from "react-toastify";
import { useChildGrades } from "@/lib/grades/use-child-grades";
import FeeBanner from "@/components/overview/fee-banner";
import ParentOverview from "@/components/overview/parent-overview";
import FamilyToday from "@/components/overview/parent/family-today";
import { isLearning } from "@/lib/learning/family";
import { usePastClasses } from "@/lib/learning/use-past-classes";
import { logError } from "@/lib/log";
import { ALL_ITEMS, GUIDE, pathOf } from "@/lib/navigation";
import { dayAnchor, ScheduleDayLink, useChangedDayLink } from "@/lib/schedule/day-link";
import {
  LeaveActions,
  LessonLeaveBadge,
  LessonLeaveButtons,
  ScheduleLeave,
} from "@/components/leave/schedule-leave";

interface ParentDashboardProps {
  user: {
    id: string;
    name: string;
    email: string;
    role: string;
    phone?: string;
    avatarUrl?: string;
  };
  onLogout: () => void;
}

// (Đã bỏ dữ liệu mẫu: con, khoá học, lịch tuần, nhận xét, danh bạ giáo viên bịa.)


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
    parentCode?: string;
    childEmail?: string;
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
  const linkedChildNames = useParentDashboardStore((s) =>
    s.data?.children.map((c) => c.name).join(", "),
  );

  // Form state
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
        } catch {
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
      toast.error(profileErrorMessage(error, "Cập nhật thất bại"), {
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
              className="w-full rounded-lg border border-gray-300 px-3 py-2.5"
              defaultValue={user.email}
              readOnly
            />
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div className="space-y-2">
              <label className="text-gray-700 font-medium">Mã phụ huynh</label>
              <input
                className="w-full rounded-lg border border-gray-300 px-3 py-2.5"
                defaultValue={user.parentCode || "Chưa có"}
                readOnly
              />
            </div>
            <div className="space-y-2">
              <label className="text-gray-700 font-medium">Con đã liên kết</label>
              <input
                className="w-full rounded-lg border border-gray-300 px-3 py-2.5"
                value={linkedChildNames || "Chưa có"}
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

export default function ParentDashboard({
  user,
  onLogout,
}: ParentDashboardProps) {
  const [chatWith, setChatWith] = useState<ChatRecipient | null>(null);
  const [showDetail, setShowDetail] = useState(false);
  const [showSettings, setShowSettings] = useState(false);
  const section = useSection();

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
  } = useParentDashboardStore();
  const { childrenRequests, fetchChildrenRequests } = usePaymentRequestsStore();

  useEffect(() => {
    fetchChildrenRequests();
  }, [fetchChildrenRequests]);

  const grades = useChildGrades(dashboardData?.child?._id);
  const childGrades = grades.grades;
  const gradeSummary = grades.summary;

  const pendingPayments = unpaidFees(childrenRequests);
  const totalPendingAmount = totalOf(pendingPayments);
  const { user: authUser } = useAuthStore();

  // State to hold full user details including sensitive/personal info not in initial props
  const [fullUserDetails, setFullUserDetails] = useState<Record<
    string,
    unknown
  > | null>(null);

  // Fetch data on mount
  useEffect(() => {
    const parentId = authUser?._id || user.id;
    if (parentId) {
      fetchDashboardData(parentId).catch(logError);

      // Fetch full user details for profile
      api
        .get(`/users/${parentId}`)
        .then((res: { data: Record<string, unknown> }) =>
          setFullUserDetails(res.data),
        )
        .catch((err: unknown) =>
          logError("Failed to fetch full user details:", err),
        );
    }
  }, [authUser, user.id, fetchDashboardData]);

  const avatarPreview = useMemo(() => {
    if (fullUserDetails?.avatarURL) return fullUserDetails.avatarURL as string;
    if (fullUserDetails?.avatarUrl) return fullUserDetails.avatarUrl as string;
    if (user.avatarUrl) return user.avatarUrl;
    return null;
  }, [user.avatarUrl, fullUserDetails]);


  // Week navigation computed values
  const authUserCreatedAt = (authUser as unknown as Record<string, unknown>)
    ?.createdAt as string | undefined;
  const accountCreatedAt = useMemo(() => {
    if (authUserCreatedAt) return getStartOfWeek(new Date(authUserCreatedAt));
    const oneYearAgo = new Date();
    oneYearAgo.setFullYear(oneYearAgo.getFullYear() - 1);
    return getStartOfWeek(oneYearAgo);
  }, [authUserCreatedAt]);

  const currentWeekStartMemo = useMemo(() => getStartOfWeek(new Date()), []);
  const currentDateMemo = useMemo(() => new Date(), []);

  // Xem được cả tuần sau và các tuần đã xếp buổi học
  const lastDate = useMemo(
    () => lastScheduleDate(dashboardData?.scheduleSessions, currentDateMemo),
    [dashboardData?.scheduleSessions, currentDateMemo],
  );

  const availableYears = useMemo(
    () => getAvailableYears(accountCreatedAt, lastDate),
    [accountCreatedAt, lastDate],
  );

  const weeksInSelectedYear = useMemo(
    () => getWeeksInYear(selectedYear, accountCreatedAt, lastDate),
    [selectedYear, accountCreatedAt, lastDate],
  );

  const isCurrentWeek = isSameWeek(selectedWeekStart, new Date());

  const handleYearChange = (year: number) => {
    setSelectedYear(year);
    const week = defaultWeekOfYear(
      getWeeksInYear(year, accountCreatedAt, lastDate),
      currentDateMemo,
    );
    if (week) setSelectedWeekStart(week);
  };

  const handleWeekChange = (weekValue: string) => {
    setSelectedWeekStart(new Date(weekValue));
  };

  const goToCurrentWeek = () => {
    setSelectedYear(currentDateMemo.getFullYear());
    setSelectedWeekStart(currentWeekStartMemo);
  };

  useChangedDayLink(() => {
    const parentId = authUser?._id || user.id;
    // Chưa có dữ liệu thì lần tải đầu đang chạy.
    if (dashboardData && parentId) fetchDashboardData(parentId).catch(logError);
  });

  // Chỉ dùng dữ liệu thật; chưa có thì để trống (không dùng dữ liệu mẫu).
  const childData = dashboardData?.child ?? null;
  const hasManyChildren = (dashboardData?.children.length ?? 0) > 1;
  // Giáo viên các lớp của con (không trùng), cho tab Liên hệ.
  const teacherContacts = Array.from(
    new Map(
      (dashboardData?.classes ?? []).flatMap(({ teacherId, teacherName, subject, name }) =>
        teacherId && teacherName
          ? [
              [
                teacherId,
                { _id: teacherId, name: teacherName, subject: subject ? `Dạy môn ${subject}` : name },
              ] as const,
            ]
          : [],
      ),
    ).values(),
  );

  const weekSchedule = useMemo(
    () =>
      buildWeekSchedule({
        weekStart: selectedWeekStart,
        classes: dashboardData?.classes,
        sessions: dashboardData?.scheduleSessions,
        records: dashboardData?.attendanceRecords,
      }),
    [selectedWeekStart, dashboardData],
  );
  // Con bảo lưu hoặc đã nghỉ có thể còn lớp đã kết thúc: lớp đó không có lịch nữa.
  const hasSchedule =
    (!!dashboardData?.classes?.length && isLearning(childData ?? {})) ||
    weekSchedule.some((day) => day.lessons.length > 0);

  const pastClasses = usePastClasses(
    section === "progress" || (section === "schedule" && !hasSchedule) ? childData?._id : undefined,
  );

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

  return (
    <AppShell
      role="parent"
      user={user}
      avatarUrl={avatarPreview}
      onOpenProfile={() => setShowSettings(true)}
      onLogout={handleLogout}
      subheader={
        // Học phí gộp mọi con và có bộ lọc riêng
        section !== "payments" && section !== GUIDE && <ChildSwitcher />
      }
    >
      <UnlinkedNotice />
      {/* Màn "Tất cả mục" đã có mục Học phí */}
      {section !== ALL_ITEMS && section !== GUIDE && pendingPayments.length > 0 && (
        <FeeBanner
          count={pendingPayments.length}
          amount={totalPendingAmount}
          whom={hasManyChildren ? "cho các con" : "cho con"}
        />
      )}

      <Section name="overview">
        <div className="space-y-4">
          <FamilyToday parentName={user.name} />
          <ChildPanel>
            {dashboardData && (
              <ParentOverview
                data={dashboardData}
                grades={grades}
                onOpenDetail={() => setShowDetail(true)}
              />
            )}
          </ChildPanel>
        </div>
      </Section>

      <Section name="schedule">
        <ScheduleLeave
          studentId={childData?._id}
          weekStart={selectedWeekStart}
          family={dashboardData?.children ?? []}
        >
        <ChildPanel>
          <ScheduleDayLink
            onShow={(day) => {
              setSelectedYear(day.getFullYear());
              setSelectedWeekStart(getStartOfWeek(day));
            }}
          />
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
                <LeaveActions />
              </div>
            </div>

            {hasSchedule ? (
              <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-7 gap-3">
                {weekSchedule.map((day, dayIndex) => {
                  return (
                    <DayColumn
                      key={day.date.toISOString()}
                      index={dayIndex}
                      date={day.date}
                      isToday={day.isToday}
                      isPast={day.isPast}
                    >
                      {day.lessons.length === 0 ? (
                        <NoLessons />
                      ) : (
                        <div className="flex-1 p-2 space-y-2">
                          {day.lessons.map((lesson) => (
                            <div
                              key={lesson.key}
                              className="rounded-lg border border-gray-200 p-2 space-y-1"
                            >
                              <div className="text-xs font-bold text-blue-700 wrap-break-word">
                                {lesson.className}
                              </div>
                              {lesson.kind !== "regular" && (
                                <div className="text-xs font-semibold text-purple-700">
                                  {lessonKindText(lesson)}
                                </div>
                              )}
                              <div className="text-xs font-bold text-gray-900">
                                {lesson.startTime} - {lesson.endTime}
                              </div>
                              <div className="text-xs text-gray-600">
                                <InlineIcon icon={MapPin} />
                                {lesson.room || "Chưa xếp phòng"}
                              </div>
                              {lesson.teacherName && (
                                <div className="text-xs text-gray-600 wrap-break-word">
                                  <InlineIcon icon={UserRound} />
                                  {lesson.teacherName}
                                </div>
                              )}
                              {/* Attendance / Session Status */}
                              {lesson.attendance === "cancelled" ? (
                                <AttendanceChip lesson={lesson} />
                              ) : lesson.phase === "in-progress" ? (
                                <LessonLeaveBadge lesson={lesson} date={day.date}>
                                  <LessonChip tone="green">{LESSON_PHASE_LABEL[lesson.phase]}</LessonChip>
                                </LessonLeaveBadge>
                              ) : lesson.attendance ? (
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
                      )}
                    </DayColumn>
                  );
                })}
              </div>
            ) : (
              <NoClassNote
                text="Con chưa được xếp vào lớp nào."
                state={childData ?? {}}
                progressHref={pastClasses.items?.length ? pathOf("parent", "progress") : null}
              />
            )}
          </Card>
        </ChildPanel>
        </ScheduleLeave>
      </Section>

      <Section name="progress">
        <ChildPanel>
          {childData && (
            <LearningProgress
              studentId={childData._id}
              name={childData.name}
              question="Muốn cho con học lại?"
              state={childData}
              pastClasses={pastClasses}
            >
              <ProgressPanel title="Tiến độ học tập của con" grades={childGrades} summary={gradeSummary} />
            </LearningProgress>
          )}
        </ChildPanel>
      </Section>

      <Section name="payments">
        {dashboardData && !childData ? <NoChildCard /> : <FeesPanel />}
      </Section>

      <Section name="contacts">
        <ChildPanel>
          <Card className="overflow-hidden">
            {teacherContacts.length === 0 && (
              <p className="p-5 text-sm text-gray-600">
                Chưa có giáo viên nào (con chưa được xếp lớp).
              </p>
            )}
            <ul>
              {teacherContacts.map(({ _id, name, subject }) => (
                <ContactRow
                  key={_id}
                  name={name}
                  detail={subject}
                  onChat={() => setChatWith({ _id, name, role: "teacher" })}
                />
              ))}
            </ul>
          </Card>
        </ChildPanel>
      </Section>

      <Section name="incidents">
        <IncidentReport userName={user.name} userEmail={user.email} userRole={user.role} />
      </Section>

      {chatWith && (
        <ChatWindow key={chatWith._id} recipient={chatWith} onClose={() => setChatWith(null)} />
      )}
      {showDetail && childData && (
        <ChildDetailDialog
          name={childData.name}
          studentCode={childData.studentCode}
          grades={childGrades}
          summary={gradeSummary}
          onClose={() => setShowDetail(false)}
        />
      )}
      {showSettings && (
        <SettingsModal
          user={
            (fullUserDetails as typeof user & {
              _id?: string;
              parentCode?: string;
              childEmail?: string;
            }) || user
          }
          onClose={() => setShowSettings(false)}
        />
      )}
    </AppShell>
  );
}
