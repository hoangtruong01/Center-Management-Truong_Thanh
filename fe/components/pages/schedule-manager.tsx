"use client";
import { useCallback, useState, useEffect, useMemo } from "react";
import { CalendarDays, CalendarRange, ChevronLeft, ChevronRight, List, Plus, X } from "lucide-react";
import { FILTER_SELECT } from "@/components/admin/filters";
import { OverviewLoading, StatStrip } from "@/components/overview/overview-ui";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { InlineIcon } from "@/components/ui/icon";
// eslint-disable-next-line @typescript-eslint/no-unused-vars
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import {
  useScheduleStore,
  Session,
  SessionType,
  SessionStatus,
  MakeupConflictPolicy,
  CancelAndMakeupResult,
  getTypeColor,
  getStatusColor,
  getSessionClassName,
  getSessionTeacherName,
  formatSessionTime,
  sessionDisplayName,
  SESSION_STATUS_LABEL,
  SESSION_ERROR_MESSAGES,
  type ScheduleQuery,
} from "@/lib/stores/schedule-store";
import { useClassesStore, Class } from "@/lib/stores/classes-store";
import { useBranchesStore } from "@/lib/stores/branches-store";
import { useUsersStore } from "@/lib/stores/users-store";
import { notify } from "@/lib/notify";
import { dayAnchor, ScheduleDayLink, useScheduleDayLink } from "@/lib/schedule/day-link";
import api from "@/lib/api";
import ArchiveDialog from "@/components/admin/archive-dialog";
import SessionFormModal from "./session-form-modal";
import PendingSessionsPanel from "./pending-sessions-panel";
import ClassDetailModal from "./class-detail-modal";
import {
  cancelledSlotIndex,
  cancelledSlotLabel,
  findCancelledSlot,
  hasSlotStarted,
  localDateKey,
  normalizeHHMM,
} from "@/lib/schedule/cancelled-slots";
import { buildCalendarDay, type CalendarCard } from "@/lib/schedule/calendar-day";
import { refId, toHHMM } from "@/lib/schedule/match-slots";
import { sessionHoursErrors } from "@/lib/schedule/session-hours";
import { logError } from "@/lib/log";
import { decimal } from "@/lib/decimal";
import { cn } from "@/lib/utils";

interface ScheduleManagerProps {
  userRole?: string;
  userId?: string;
}

// Helper để lấy ngày đầu tuần (Thứ 2)
const getStartOfWeek = (date: Date): Date => {
  const d = new Date(date);
  const day = d.getDay();
  const diff = d.getDate() - day + (day === 0 ? -6 : 1);
  d.setDate(diff);
  d.setHours(0, 0, 0, 0);
  return d;
};

// Helper để lấy ngày cuối tuần (Chủ nhật)
const getEndOfWeek = (date: Date): Date => {
  const start = getStartOfWeek(date);
  const end = new Date(start);
  end.setDate(end.getDate() + 6);
  end.setHours(23, 59, 59, 999);
  return end;
};

const formatDisplayDate = (date: Date): string => {
  return date.toLocaleDateString("vi-VN", {
    weekday: "short",
    day: "2-digit",
    month: "2-digit",
  });
};

/** Hàng giờ của lịch tuần: 7:00 - 20:00, thêm hàng khi có buổi sớm hoặc muộn hơn. */
const hourRows = (cards: readonly { startTime: string }[]): number[] => {
  const hours = cards.map((card) => parseInt(card.startTime, 10)).filter(Number.isFinite);
  const first = Math.min(7, ...hours);
  const last = Math.max(20, ...hours);
  return Array.from({ length: last - first + 1 }, (_, i) => first + i);
};
const DAYS_OF_WEEK = [
  "Thứ 2",
  "Thứ 3",
  "Thứ 4",
  "Thứ 5",
  "Thứ 6",
  "Thứ 7",
  "CN",
];

// Colors for classes - each class gets a unique color
const CLASS_COLORS = [
  "bg-blue-100 border-blue-400 text-blue-800",
  "bg-green-100 border-green-400 text-green-800",
  "bg-purple-100 border-purple-400 text-purple-800",
  "bg-orange-100 border-orange-400 text-orange-800",
  "bg-pink-100 border-pink-400 text-pink-800",
  "bg-teal-100 border-teal-400 text-teal-800",
  "bg-indigo-100 border-indigo-400 text-indigo-800",
  "bg-rose-100 border-rose-400 text-rose-800",
  "bg-cyan-100 border-cyan-400 text-cyan-800",
  "bg-amber-100 border-amber-400 text-amber-800",
];

// Interface for class-based schedules
interface ClassScheduleEvent {
  classId: string;
  className: string;
  teacherId: string;
  teacherName: string;
  dayOfWeek: number;
  startTime: string;
  endTime: string;
  room?: string;
  colorIndex: number;
}

interface SuggestedMakeupSlot {
  startTime: string;
  endTime: string;
  report: CancelAndMakeupResult["report"];
  score: number;
}

interface SelectedClassOccurrence {
  dateIso: string;
  classId: string;
  /** Buổi thật của ô, nếu có. */
  sessionId?: string;
  startTime: string;
  endTime: string;
  room?: string;
}

export default function ScheduleManager({
  userRole = "admin",
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  userId,
}: ScheduleManagerProps) {
  const [currentDate, setCurrentDate] = useState(new Date());
  const [viewMode, setViewMode] = useState<"week" | "month" | "list">("week");
  /** Ngày trên đường dẫn, vd. bấm một ngày ở Tổng quan: ô của ngày đó có viền xanh. */
  const [linkedDay, setLinkedDay] = useState("");
  /** Lần tải đầu đã xong, lịch không đổi chiều cao nữa nên cuộn tới ô ngày mới đúng chỗ. */
  const [hasLoaded, setHasLoaded] = useState(false);
  useScheduleDayLink((day) => {
    setViewMode("week");
    setCurrentDate(day);
    setLinkedDay(localDateKey(day));
  });
  const [showCreateModal, setShowCreateModal] = useState(false);
  const [editingSession, setEditingSession] = useState<Session | null>(null);
  const [removingSession, setRemovingSession] = useState<Session | null>(null);
  const [selectedClassFilter, setSelectedClassFilter] = useState<string>("");
  const [selectedTeacherFilter, setSelectedTeacherFilter] =
    useState<string>("");
  const [selectedBranchFilter, setSelectedBranchFilter] = useState<string>("");
  const [selectedClassDetail, setSelectedClassDetail] = useState<Class | null>(
    null,
  );
  const [selectedClassOccurrence, setSelectedClassOccurrence] =
    useState<SelectedClassOccurrence | null>(null);
  const [showMakeupModal, setShowMakeupModal] = useState(false);
  const [selectedSessionForMakeup, setSelectedSessionForMakeup] =
    useState<Session | null>(null);
  const [makeupReason, setMakeupReason] = useState("");
  const [makeupPolicy, setMakeupPolicy] = useState<MakeupConflictPolicy>(
    MakeupConflictPolicy.BlockAll,
  );
  const [maxConflictRatePercent, setMaxConflictRatePercent] = useState(15);
  const [makeupStart, setMakeupStart] = useState("");
  const [makeupEnd, setMakeupEnd] = useState("");
  const [previewResult, setPreviewResult] =
    useState<CancelAndMakeupResult | null>(null);
  const [isSubmittingMakeup, setIsSubmittingMakeup] = useState(false);
  const [isGeneratingSuggestions, setIsGeneratingSuggestions] = useState(false);
  const [suggestedSlots, setSuggestedSlots] = useState<SuggestedMakeupSlot[]>(
    [],
  );
  const [showManualResolutionOnly, setShowManualResolutionOnly] =
    useState(false);
  // Tăng để tải lại lịch sau khi duyệt/từ chối buổi chờ duyệt
  const [reloadKey, setReloadKey] = useState(0);

  // Stores
  const {
    sessions,
    isLoading,
    error,
    statistics,
    fetchSchedule,
    fetchStatistics,
    updateSession,
    deleteSession,
    cancelAndMakeupSession,
    clearError,
  } = useScheduleStore();

  const { classes, fetchClasses } = useClassesStore();
  const { branches, fetchBranches } = useBranchesStore();
  const teachers = useUsersStore((s) => s.people.teacher) ?? [];
  const fetchPeople = useUsersStore((s) => s.fetchPeople);
  const canManageSchedule = userRole === "admin";

  const readErrorMessagePayload = (error: unknown) => {
    if (!error || typeof error !== "object") return undefined;
    const response = (error as { response?: { data?: { message?: unknown } } })
      .response;
    return response?.data?.message;
  };

  const readErrorCode = (error: unknown) =>
    (error as { response?: { data?: { code?: unknown } } })?.response?.data?.code;

  const readErrorReport = (error: unknown) => {
    // BE trả report cùng cấp với message.
    return (error as { response?: { data?: { report?: CancelAndMakeupResult["report"] } } })
      ?.response?.data?.report;
  };

  // Calculate date range based on view mode
  const dateRange = useMemo(() => {
    if (viewMode === "week") {
      return {
        start: getStartOfWeek(currentDate),
        end: getEndOfWeek(currentDate),
      };
    } else {
      // Month view
      const start = new Date(
        currentDate.getFullYear(),
        currentDate.getMonth(),
        1,
      );
      const end = new Date(
        currentDate.getFullYear(),
        currentDate.getMonth() + 1,
        0,
      );
      end.setHours(23, 59, 59, 999);
      return { start, end };
    }
  }, [currentDate, viewMode]);

  // Fetch data on mount
  useEffect(() => {
    fetchClasses().catch(logError);
    fetchBranches().catch(logError);
    fetchPeople("teacher").catch(logError);
  }, [fetchClasses, fetchBranches, fetchPeople]);

  // Fetch schedule when date range or filters change
  useEffect(() => {
    const query: ScheduleQuery = {
      startDate: dateRange.start.toISOString(),
      endDate: dateRange.end.toISOString(),
    };
    if (selectedClassFilter) query.classId = selectedClassFilter;
    if (selectedBranchFilter) query.branchId = selectedBranchFilter;

    fetchSchedule(query)
      .catch(logError)
      .finally(() => setHasLoaded(true));
    fetchStatistics(
      dateRange.start.toISOString(),
      dateRange.end.toISOString(),
      selectedBranchFilter || undefined,
    ).catch(logError);
  }, [
    dateRange,
    selectedClassFilter,
    selectedBranchFilter,
    fetchSchedule,
    fetchStatistics,
    reloadKey,
  ]);

  // Generate class-based schedule events from classes
  const classScheduleEvents = useMemo(() => {
    const events: ClassScheduleEvent[] = [];
    // Filter out completed/inactive classes - they should not appear on schedule
    let filteredClasses = classes.filter((c) => c.status === "active");

    // Apply filters
    if (selectedBranchFilter) {
      filteredClasses = filteredClasses.filter(
        (c) =>
          c.branchId === selectedBranchFilter ||
          c.branch?._id === selectedBranchFilter,
      );
    }
    if (selectedClassFilter) {
      filteredClasses = filteredClasses.filter(
        (c) => c._id === selectedClassFilter,
      );
    }
    filteredClasses.forEach((cls, classIndex) => {
      if (cls.schedule && cls.schedule.length > 0) {
        cls.schedule.forEach((sched) => {
          events.push({
            classId: cls._id,
            className: cls.name,
            teacherId: refId(cls.teacher) || refId(cls.teacherId),
            teacherName: cls.teacher?.name || "Chưa phân công",
            dayOfWeek: sched.dayOfWeek,
            startTime: sched.startTime,
            endTime: sched.endTime,
            room: sched.room,
            colorIndex: classIndex % CLASS_COLORS.length,
          });
        });
      }
    });

    return events;
  }, [
    classes,
    selectedBranchFilter,
    selectedClassFilter,
  ]);

  /**
   * Lọc giáo viên trên các buổi đã tải: gồm buổi dạy thay ở lớp của người khác và buổi của
   * lớp mình do người khác dạy thay, như lịch của giáo viên.
   */
  const matchesTeacherFilter = useCallback(
    (session: Session | undefined, event?: ClassScheduleEvent) => {
      if (!selectedTeacherFilter) return true;
      if (event?.teacherId === selectedTeacherFilter) return true;
      if (!session) return false;
      const cls = classes.find((c) => c._id === refId(session.classId));
      return [session.teacherId, cls?.teacher, cls?.teacherId].some(
        (ref) => refId(ref) === selectedTeacherFilter,
      );
    },
    [classes, selectedTeacherFilter],
  );

  const isListed = useCallback(
    (session: Session) =>
      matchesTeacherFilter(session) &&
      (!showManualResolutionOnly ||
        (session.type === SessionType.Makeup &&
          !!session.conflictResolutionRequired &&
          session.conflictResolutionStatus === "pending")),
    [matchesTeacherFilter, showManualResolutionOnly],
  );
  const filteredSessions = useMemo(() => sessions.filter(isListed), [sessions, isListed]);

  const sessionsByDay = useMemo(() => {
    const byDay = new Map<string, Session[]>();
    for (const session of sessions) {
      const key = localDateKey(new Date(session.startTime));
      byDay.set(key, [...(byDay.get(key) ?? []), session]);
    }
    return byDay;
  }, [sessions]);

  /** Thẻ của một ngày trên lịch tuần và tháng. */
  const cardsOfDate = (date: Date) =>
    buildCalendarDay(date, classScheduleEvents, sessionsByDay.get(localDateKey(date)) ?? []).filter(
      ({ event, session }) =>
        event ? matchesTeacherFilter(session, event) : !!session && isListed(session),
    );

  const previewMakeupRequest = async (
    sessionId: string,
    payload: {
      reason: string;
      makeupStartTime: string;
      makeupEndTime: string;
      policy: MakeupConflictPolicy;
      maxConflictRate?: number;
    },
  ): Promise<CancelAndMakeupResult> => {
    try {
      const response = await api.post(
        `/sessions/${sessionId}/cancel-and-makeup`,
        {
          ...payload,
          dryRun: true,
        },
      );
      return response.data;
    } catch (error: unknown) {
      const report = readErrorReport(error);
      if (report) {
        return {
          previewOnly: true,
          originalSessionId: sessionId,
          report,
        };
      }
      throw error;
    }
  };

  const calculateSuggestionScore = (result: CancelAndMakeupResult) => {
    const report = result.report;
    const policyPenalty = report.policyDecision.canCreate ? 0 : 1000;
    const teacherPenalty = report.teacherConflicts.length * 300;
    const roomPenalty = report.roomConflicts.length * 250;
    const studentPenalty = report.conflictingStudentCount * 10;
    const ratePenalty = Math.round(report.conflictRate * 100);
    return (
      policyPenalty +
      teacherPenalty +
      roomPenalty +
      studentPenalty +
      ratePenalty
    );
  };

  const buildCandidateSlots = () => {
    if (!selectedSessionForMakeup || !makeupStart || !makeupEnd) return [];
    const baseStart = new Date(makeupStart);
    const baseEnd = new Date(makeupEnd);
    const duration = baseEnd.getTime() - baseStart.getTime();
    if (duration <= 0) return [];

    const hourOffsets = [0, 1, -1];
    const dayOffsets = [0, 1, 2, 3, 4, 5, 6];
    const candidates: Array<{ startTime: string; endTime: string }> = [];

    for (const dayOffset of dayOffsets) {
      for (const hourOffset of hourOffsets) {
        const start = new Date(baseStart);
        start.setDate(start.getDate() + dayOffset);
        start.setHours(start.getHours() + hourOffset);
        const end = new Date(start.getTime() + duration);
        const hours = sessionHoursErrors(toHHMM(start), toHHMM(end));
        if (hours.startTime || hours.endTime) continue;

        candidates.push({
          startTime: start.toISOString(),
          endTime: end.toISOString(),
        });
      }
    }

    return Array.from(
      new Map(
        candidates.map((item) => [`${item.startTime}-${item.endTime}`, item]),
      ).values(),
    ).slice(0, 12);
  };

  const generateSuggestedSlots = async () => {
    if (!selectedSessionForMakeup) return;
    if (!validateMakeupInput()) return;

    const candidates = buildCandidateSlots();
    if (candidates.length === 0) {
      notify.warning("Không tạo được danh sách gợi ý từ thời gian hiện tại.");
      return;
    }

    setIsGeneratingSuggestions(true);
    try {
      const rawResults = await Promise.all(
        candidates.map(async (candidate) => {
          const result = await previewMakeupRequest(
            selectedSessionForMakeup._id,
            {
              reason: makeupReason.trim(),
              makeupStartTime: candidate.startTime,
              makeupEndTime: candidate.endTime,
              policy: makeupPolicy,
              maxConflictRate:
                makeupPolicy === MakeupConflictPolicy.AllowWithThreshold
                  ? maxConflictRatePercent / 100
                  : undefined,
            },
          );

          return {
            startTime: candidate.startTime,
            endTime: candidate.endTime,
            report: result.report,
            score: calculateSuggestionScore(result),
          } as SuggestedMakeupSlot;
        }),
      );

      const bestSlots = rawResults
        .sort((a, b) => a.score - b.score)
        .slice(0, 3);
      setSuggestedSlots(bestSlots);
      if (bestSlots.length > 0) {
        notify.success("Đã tìm thấy các khung giờ gợi ý tối ưu.");
      } else {
        notify.warning("Không tìm thấy khung giờ phù hợp.");
      }
    } catch (error: unknown) {
      await handleMakeupError(error);
    } finally {
      setIsGeneratingSuggestions(false);
    }
  };

  const applySuggestedSlot = (slot: SuggestedMakeupSlot) => {
    setMakeupStart(toLocalDateTime(slot.startTime));
    setMakeupEnd(toLocalDateTime(slot.endTime));
    setPreviewResult({
      previewOnly: true,
      originalSessionId: selectedSessionForMakeup?._id || "",
      report: slot.report,
    });
    notify.info("Đã áp dụng khung giờ gợi ý.");
  };

  const markManualResolutionDone = async (session: Session) => {
    try {
      await updateSession(session._id, {
        conflictResolutionStatus: "resolved",
      });
      notify.success("Đã đánh dấu xử lý thủ công hoàn tất.");
    } catch (error: unknown) {
      notify.error(extractServerMessage(error));
    }
  };

  // Ô lịch cố định đang nghỉ: khớp lớp + ngày + giờ bắt đầu (lib/schedule/cancelled-slots.ts).
  const cancelledSlots = useMemo(() => cancelledSlotIndex(sessions), [sessions]);

  const reloadSchedule = () => {
    const query: ScheduleQuery = {
      startDate: dateRange.start.toISOString(),
      endDate: dateRange.end.toISOString(),
    };
    if (selectedClassFilter) query.classId = selectedClassFilter;
    if (selectedBranchFilter) query.branchId = selectedBranchFilter;
    return fetchSchedule(query);
  };

  // Ô đang mở trong ClassDetailModal: đã nghỉ chưa, đã tới giờ bắt đầu chưa.
  const selectedOccurrenceDate = selectedClassOccurrence
    ? new Date(selectedClassOccurrence.dateIso)
    : null;
  // Ô chưa có buổi thật lúc mở hộp: "Nghỉ buổi này" vừa tạo buổi nghỉ thì tìm theo giờ ô.
  const selectedOccurrenceSessionId =
    selectedClassOccurrence && selectedOccurrenceDate
      ? (selectedClassOccurrence.sessionId ??
        findCancelledSlot(
          cancelledSlots,
          selectedClassOccurrence.classId,
          selectedOccurrenceDate,
          selectedClassOccurrence.startTime,
        )?.sessionId)
      : undefined;
  const selectedOccurrenceCancelled = sessions.find(
    (s) => s._id === selectedOccurrenceSessionId && s.status === SessionStatus.Cancelled,
  );
  const canManageSelectedOccurrence =
    canManageSchedule &&
    !!selectedClassOccurrence &&
    !!selectedOccurrenceDate &&
    !hasSlotStarted(selectedOccurrenceDate, selectedClassOccurrence.startTime);

  /** "Nghỉ buổi này": BE tạo/huỷ buổi thường của ô và gửi thông báo cho HS, PH, GV. Lỗi ném lại cho hộp. */
  const skipSelectedOccurrence = async (reason: string) => {
    if (!selectedClassOccurrence || !selectedOccurrenceDate) return;
    await api.post("/sessions/skip-occurrence", {
      classId: selectedClassOccurrence.classId,
      date: localDateKey(selectedOccurrenceDate),
      startTime: normalizeHHMM(selectedClassOccurrence.startTime),
      reason: reason.trim(),
    });
    await reloadSchedule().catch(logError);
    notify.success("Đã cho lớp nghỉ buổi này. Học sinh, phụ huynh và giáo viên sẽ nhận thông báo.");
  };

  /** "Khôi phục buổi": đưa buổi đã huỷ về approved. BE không gửi thông báo khôi phục. */
  const restoreSelectedOccurrence = async () => {
    if (!selectedOccurrenceCancelled) return;
    await updateSession(selectedOccurrenceCancelled._id, {
      status: SessionStatus.Approved,
    });
    await reloadSchedule().catch(logError);
    notify.success("Đã khôi phục buổi học. Học sinh chưa được báo lại, hãy nhắn lớp nếu cần.");
  };

  /** Buổi trong lịch cố định đã qua hoặc đã điểm danh. Lỗi ném lại cho hộp thoại. */
  const cancelHeldSession = async (session: Session, reason: string) => {
    await updateSession(session._id, {
      status: SessionStatus.Cancelled,
      cancelReason: reason,
    });
    await reloadSchedule().catch(logError);
    notify.success("Đã chuyển buổi học thành nghỉ.");
  };

  const restoreSession = async (session: Session) => {
    try {
      await updateSession(session._id, { status: SessionStatus.Approved });
      await reloadSchedule().catch(logError);
      notify.success("Đã khôi phục buổi học. Học sinh chưa được báo lại, hãy nhắn lớp nếu cần.");
    } catch (error: unknown) {
      notify.error(extractServerMessage(error));
    }
  };

  // Navigate week/month
  const navigatePrev = () => {
    const newDate = new Date(currentDate);
    if (viewMode === "week") {
      newDate.setDate(newDate.getDate() - 7);
    } else {
      newDate.setMonth(newDate.getMonth() - 1);
    }
    setCurrentDate(newDate);
  };

  const navigateNext = () => {
    const newDate = new Date(currentDate);
    if (viewMode === "week") {
      newDate.setDate(newDate.getDate() + 7);
    } else {
      newDate.setMonth(newDate.getMonth() + 1);
    }
    setCurrentDate(newDate);
  };

  const goToToday = () => {
    setCurrentDate(new Date());
  };

  // Handle session actions
  const handleEditSession = (session: Session) => {
    setEditingSession(session);
    setShowCreateModal(true);
  };

  const classOfSession = (session: Session) => {
    const id = typeof session.classId === "string" ? session.classId : session.classId?._id;
    return classes.find((c) => c._id === id);
  };

  const canSkipSession = (session: Session) =>
    session.status !== SessionStatus.Cancelled &&
    new Date(session.startTime) > new Date() &&
    !!classOfSession(session);

  /** Mở chi tiết lớp tại đúng ô lịch, nơi có khối "Nghỉ buổi này". */
  const openSkipSession = (session: Session) => {
    const cls = classOfSession(session);
    if (!cls) return;
    const start = new Date(session.startTime);
    const end = new Date(session.endTime);
    setRemovingSession(null);
    setSelectedClassDetail(cls);
    setSelectedClassOccurrence({
      dateIso: start.toISOString(),
      classId: cls._id,
      sessionId: session._id,
      startTime: toHHMM(start),
      endTime: toHHMM(end),
      room: session.room,
    });
  };

  const toLocalDateTime = (iso: string) => {
    const d = new Date(iso);
    const y = d.getFullYear();
    const m = `${d.getMonth() + 1}`.padStart(2, "0");
    const day = `${d.getDate()}`.padStart(2, "0");
    const h = `${d.getHours()}`.padStart(2, "0");
    const min = `${d.getMinutes()}`.padStart(2, "0");
    return `${y}-${m}-${day}T${h}:${min}`;
  };

  const openMakeupModal = (session: Session) => {
    const start = new Date(session.startTime);
    const end = new Date(session.endTime);
    const durationMs = end.getTime() - start.getTime();
    const suggestedStart = new Date(start);
    suggestedStart.setDate(suggestedStart.getDate() + 1);
    const suggestedEnd = new Date(suggestedStart.getTime() + durationMs);

    setSelectedSessionForMakeup(session);
    setMakeupReason("");
    setMakeupPolicy(MakeupConflictPolicy.BlockAll);
    setMaxConflictRatePercent(15);
    setMakeupStart(toLocalDateTime(suggestedStart.toISOString()));
    setMakeupEnd(toLocalDateTime(suggestedEnd.toISOString()));
    setPreviewResult(null);
    setSuggestedSlots([]);
    setShowMakeupModal(true);
  };

  const closeMakeupModal = () => {
    setShowMakeupModal(false);
    setSelectedSessionForMakeup(null);
    setPreviewResult(null);
    setSuggestedSlots([]);
  };

  const extractServerMessage = (error: unknown) => {
    const code = readErrorCode(error);
    if (typeof code === "string" && SESSION_ERROR_MESSAGES[code]) {
      return SESSION_ERROR_MESSAGES[code];
    }
    const message = readErrorMessagePayload(error);
    if (typeof message === "string") return message;
    if (
      message &&
      typeof message === "object" &&
      "message" in message &&
      typeof message.message === "string"
    ) {
      return message.message;
    }
    return "Không thể xử lý lịch bù. Vui lòng thử lại.";
  };

  /** Buổi vừa bị người khác đổi: báo rồi tải lại lịch. Đã nghỉ rồi thì đóng hộp luôn. */
  const handleMakeupError = async (error: unknown) => {
    notify.error(extractServerMessage(error));
    const code = readErrorCode(error);
    if (code !== "SESSION_ALREADY_CANCELLED" && code !== "SESSION_BUSY") return;
    if (code === "SESSION_ALREADY_CANCELLED") closeMakeupModal();
    await reloadSchedule().catch(logError);
  };

  const validateMakeupInput = () => {
    if (!selectedSessionForMakeup) {
      notify.error("Không tìm thấy buổi học cần xử lý.");
      return false;
    }
    if (!makeupReason.trim()) {
      notify.warning("Vui lòng nhập lý do hủy buổi cũ.");
      return false;
    }
    if (!makeupStart || !makeupEnd) {
      notify.warning("Vui lòng chọn đầy đủ thời gian học bù.");
      return false;
    }
    const start = new Date(makeupStart);
    const end = new Date(makeupEnd);
    if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime())) {
      notify.error("Thời gian học bù không hợp lệ.");
      return false;
    }
    if (end <= start) {
      notify.warning("Giờ kết thúc phải sau giờ bắt đầu.");
      return false;
    }
    if (localDateKey(start) !== localDateKey(end)) {
      notify.warning("Buổi học bù phải bắt đầu và kết thúc trong cùng một ngày.");
      return false;
    }
    const hours = sessionHoursErrors(toHHMM(start), toHHMM(end));
    const hoursError = hours.startTime ?? hours.endTime;
    if (hoursError) {
      notify.warning(hoursError);
      return false;
    }
    return true;
  };

  const runMakeupAction = async (dryRun: boolean) => {
    if (!validateMakeupInput() || !selectedSessionForMakeup) return;

    setIsSubmittingMakeup(true);
    try {
      const result = await cancelAndMakeupSession(
        selectedSessionForMakeup._id,
        {
          reason: makeupReason.trim(),
          makeupStartTime: new Date(makeupStart).toISOString(),
          makeupEndTime: new Date(makeupEnd).toISOString(),
          policy: makeupPolicy,
          maxConflictRate:
            makeupPolicy === MakeupConflictPolicy.AllowWithThreshold
              ? maxConflictRatePercent / 100
              : undefined,
          dryRun,
        },
      );

      setPreviewResult(result);

      if (!dryRun) {
        // Đã lưu xong: tải lại lịch bị lỗi thì không báo như lưu thất bại.
        await reloadSchedule().catch(logError);
        await fetchStatistics(
          dateRange.start.toISOString(),
          dateRange.end.toISOString(),
          selectedBranchFilter || undefined,
        ).catch(logError);
        notify.success("Đã hủy buổi cũ và tạo buổi học bù thành công.");
        closeMakeupModal();
      } else {
        notify.info("Đã cập nhật xem trước xung đột.");
      }
    } catch (error: unknown) {
      const report = readErrorReport(error);
      if (report) {
        setPreviewResult({
          previewOnly: true,
          originalSessionId: selectedSessionForMakeup._id,
          report,
        });
      }
      await handleMakeupError(error);
    } finally {
      setIsSubmittingMakeup(false);
    }
  };

  // Close modal
  const handleCloseModal = () => {
    setShowCreateModal(false);
    setEditingSession(null);
  };

  // Render session card
  const renderSessionCard = (session: Session, compact = false) => {
    const className = getSessionClassName(session);
    const teacherName = getSessionTeacherName(session);
    const timeStr = formatSessionTime(session);
    const movedAway = !!session.movedToSessionId;

    if (compact) {
      return (
        <div
          key={session._id}
          className={`p-1.5 rounded text-xs cursor-pointer hover:opacity-80 ${getTypeColor(
            session.type,
          )}`}
          onClick={() => handleEditSession(session)}
          title={`${className} - ${teacherName}\n${timeStr}${
            session.status === SessionStatus.Pending ? "\nChờ duyệt" : ""
          }${
            session.status === SessionStatus.Cancelled && session.cancelReason
              ? `\nĐã huỷ: ${session.cancelReason}`
              : ""
          }`}
        >
          <div className="font-medium truncate">{className}</div>
          <div className="text-[10px]">
            {timeStr}
            {session.status === SessionStatus.Pending && " · Chờ duyệt"}
          </div>
        </div>
      );
    }

    return (
      <Card
        key={session._id}
        className="p-3 hover:shadow-md transition-shadow cursor-pointer border-l-4 border-l-blue-500"
        onClick={() => handleEditSession(session)}
      >
        <div className="flex items-start justify-between gap-2">
          <div className="flex-1 min-w-0">
            <div className="font-semibold text-gray-900 truncate">
              {className}
            </div>
            <div className="text-sm text-gray-600">{teacherName}</div>
            <div className="text-sm text-gray-500 mt-1">{timeStr}</div>
            {session.status === SessionStatus.Cancelled && session.cancelReason && (
              <div className="text-xs text-red-700 mt-1 line-clamp-2">
                {movedAway ? session.cancelReason : `Lý do huỷ: ${session.cancelReason}`}
              </div>
            )}
            <div className="flex gap-1.5 mt-2 flex-wrap">
              <span
                className={`px-2 py-0.5 rounded-full text-xs font-medium ${getTypeColor(
                  session.type,
                )}`}
              >
                {session.type === SessionType.Regular
                  ? "Thường"
                  : session.type === SessionType.Makeup
                    ? "Học bù"
                    : "Kiểm tra"}
              </span>
              {session.status !== SessionStatus.Approved && (
                <span
                  className={`px-2 py-0.5 rounded-full text-xs font-medium ${getStatusColor(
                    session.status,
                  )}`}
                >
                  {SESSION_STATUS_LABEL[session.status] ?? session.status}
                </span>
              )}
              {session.conflictResolutionRequired &&
                session.conflictResolutionStatus === "pending" && (
                  <span className="px-2 py-0.5 rounded-full text-xs font-medium bg-amber-100 text-amber-800">
                    Chờ xử lý thủ công
                  </span>
                )}
            </div>
          </div>
          <div className="flex flex-col gap-1">
            {canManageSchedule &&
              session.status !== SessionStatus.Cancelled && (
                <Button
                  size="sm"
                  variant="outline"
                  className="text-xs h-7 text-amber-700 border-amber-200 hover:bg-amber-50"
                  onClick={(e) => {
                    e.stopPropagation();
                    openMakeupModal(session);
                  }}
                >
                  Hủy + bù
                </Button>
              )}
            {canManageSchedule &&
              session.status === SessionStatus.Cancelled &&
              session.type === SessionType.Regular &&
              !movedAway && (
                <Button
                  size="sm"
                  variant="outline"
                  className="text-xs h-7 text-blue-700 border-blue-200 hover:bg-blue-50"
                  onClick={(e) => {
                    e.stopPropagation();
                    void restoreSession(session);
                  }}
                >
                  Khôi phục
                </Button>
              )}
            {canManageSchedule &&
              session.conflictResolutionRequired &&
              session.conflictResolutionStatus === "pending" && (
                <Button
                  size="sm"
                  variant="outline"
                  className="text-xs h-7 text-emerald-700 border-emerald-200 hover:bg-emerald-50"
                  onClick={(e) => {
                    e.stopPropagation();
                    markManualResolutionDone(session);
                  }}
                >
                  Đã xử lý
                </Button>
              )}
            {canManageSchedule && (
              <Button
                size="sm"
                variant="outline"
                className="text-xs h-7 text-red-600 border-red-200 hover:bg-red-50"
                aria-label="Xoá buổi học"
                onClick={(e) => {
                  e.stopPropagation();
                  setRemovingSession(session);
                }}
              >
                <X className="h-4 w-4" aria-hidden />
              </Button>
            )}
          </div>
        </div>
      </Card>
    );
  };

  /** Thẻ trên lịch tuần và tháng. Buổi không thuộc ô cố định nào thì là thẻ buổi học. */
  const renderCalendarCard = (
    { event, session, startTime, endTime }: CalendarCard<ClassScheduleEvent, Session>,
    date: Date,
  ) => {
    if (!event) return session ? renderSessionCard(session, true) : null;

    const isCancelled = session?.status === SessionStatus.Cancelled;
    const cancelledLabel = isCancelled ? cancelledSlotLabel(session.cancelReason) : "";
    const pendingLabel = session?.status === SessionStatus.Pending ? "Chờ duyệt" : "";
    const teacherName = session ? getSessionTeacherName(session) : event.teacherName;
    const room = session?.room?.trim() || event.room;
    const timeRange = `${startTime} - ${endTime}`;

    const openDetail = () => {
      const classInfo = classes.find((c) => c._id === event.classId);
      if (!classInfo) return;
      setSelectedClassDetail(classInfo);
      setSelectedClassOccurrence({
        dateIso: date.toISOString(),
        classId: event.classId,
        sessionId: session?._id,
        startTime,
        endTime,
        room,
      });
    };

    return (
      <div
        key={`${event.classId}-${event.dayOfWeek}-${event.startTime}`}
        className={`p-1.5 rounded text-xs border-l-2 cursor-pointer hover:opacity-80 transition-opacity ${
          isCancelled ? "bg-gray-50 text-gray-500 border-gray-300" : CLASS_COLORS[event.colorIndex]
        }`}
        title={[
          `${event.className} - ${teacherName}`,
          timeRange,
          room && `Phòng: ${room}`,
          cancelledLabel || pendingLabel,
          "\nNhấn để xem chi tiết",
        ]
          .filter(Boolean)
          .join("\n")}
        onClick={openDetail}
      >
        <div className={`font-medium truncate ${isCancelled ? "line-through" : ""}`}>
          {event.className}
        </div>
        <div className="text-[10px]">
          {timeRange}
          {pendingLabel && ` · ${pendingLabel}`}
        </div>
        {isCancelled && (
          <div className="mt-0.5 truncate rounded bg-gray-200 px-1 text-[10px] font-medium text-gray-700">
            {cancelledLabel}
          </div>
        )}
        {session && !isCancelled && (
          <button
            type="button"
            aria-label={`Sửa buổi ${event.className} ${timeRange}`}
            className="mt-0.5 min-h-6 text-[11px] font-medium underline"
            onClick={(e) => {
              e.stopPropagation();
              handleEditSession(session);
            }}
          >
            Sửa buổi
          </button>
        )}
      </div>
    );
  };

  // Render week view
  const renderWeekView = () => {
    const weekDates = Array.from({ length: 7 }, (_, i) => {
      const d = new Date(dateRange.start);
      d.setDate(d.getDate() + i);
      return d;
    });
    const weekCards = weekDates.map(cardsOfDate);

    return (
      <div
        className="overflow-x-auto"
        role="region"
        aria-label="Lịch tuần"
        tabIndex={0}
      >
        <div className="min-w-225">
          {/* Header với ngày */}
          <div className="grid grid-cols-8 gap-1 mb-2">
            <div className="p-2 text-center text-sm font-medium text-gray-500">
              Giờ
            </div>
            {weekDates.map((date, i) => (
              <div
                key={i}
                {...dayAnchor(date)}
                className={cn(
                  "rounded-lg p-2 text-center outline-none",
                  date.toDateString() === new Date().toDateString() ? "bg-blue-100 text-blue-700" : "bg-gray-50",
                  localDateKey(date) === linkedDay && "ring-2 ring-inset ring-blue-500",
                )}
              >
                <div className="text-xs text-gray-700">{DAYS_OF_WEEK[i]}</div>
                <div className="font-semibold">{date.getDate()}</div>
              </div>
            ))}
          </div>

          {/* Time grid */}
          <div className="rounded-[20px] overflow-hidden bg-white">
            {hourRows(weekCards.flat()).map((hour) => (
              <div
                key={hour}
                className="grid grid-cols-8 border-b last:border-b-0"
              >
                <div className="p-2 text-xs text-gray-500 border-r bg-gray-50 text-center">
                  {hour}:00
                </div>
                {Array.from({ length: 7 }, (_, dayIndex) => {
                  const cards = weekCards[dayIndex].filter(
                    (card) => parseInt(card.startTime, 10) === hour,
                  );
                  return (
                    <div
                      key={dayIndex}
                      className="min-h-15 p-1 border-r last:border-r-0 hover:bg-gray-50 space-y-1"
                    >
                      {cards.map((card) => renderCalendarCard(card, weekDates[dayIndex]))}
                    </div>
                  );
                })}
              </div>
            ))}
          </div>
        </div>
      </div>
    );
  };

  // Render month view
  const renderMonthView = () => {
    const year = currentDate.getFullYear();
    const month = currentDate.getMonth();
    const firstDay = new Date(year, month, 1);
    const lastDay = new Date(year, month + 1, 0);
    const startDayOfWeek = firstDay.getDay() === 0 ? 6 : firstDay.getDay() - 1;
    const daysInMonth = lastDay.getDate();

    const weeks: Date[][] = [];
    let currentWeek: Date[] = [];

    // Fill empty days at start
    for (let i = 0; i < startDayOfWeek; i++) {
      const d = new Date(firstDay);
      d.setDate(d.getDate() - (startDayOfWeek - i));
      currentWeek.push(d);
    }

    // Fill days of month
    for (let day = 1; day <= daysInMonth; day++) {
      currentWeek.push(new Date(year, month, day));
      if (currentWeek.length === 7) {
        weeks.push(currentWeek);
        currentWeek = [];
      }
    }

    // Fill remaining days
    if (currentWeek.length > 0) {
      let nextDay = 1;
      while (currentWeek.length < 7) {
        currentWeek.push(new Date(year, month + 1, nextDay++));
      }
      weeks.push(currentWeek);
    }

    return (
      <div className="bg-white rounded-[20px] overflow-hidden">
        {/* Header */}
        <div className="grid grid-cols-7 bg-gray-50 border-b">
          {DAYS_OF_WEEK.map((day) => (
            <div
              key={day}
              className="p-2 text-center text-sm font-medium text-gray-600"
            >
              {day}
            </div>
          ))}
        </div>

        {/* Weeks */}
        {weeks.map((week, weekIndex) => (
          <div
            key={weekIndex}
            className="grid grid-cols-7 border-b last:border-b-0"
          >
            {week.map((date, dayIndex) => {
              const isCurrentMonth = date.getMonth() === month;
              const isToday = date.toDateString() === new Date().toDateString();
              const cards = cardsOfDate(date);

              return (
                <div
                  key={dayIndex}
                  className={`min-h-25 p-1 border-r last:border-r-0 ${
                    !isCurrentMonth ? "bg-gray-50" : ""
                  }`}
                >
                  <div
                    className={`text-sm mb-1 text-center ${
                      isToday
                        ? "w-6 h-6 rounded-full bg-blue-600 text-white mx-auto flex items-center justify-center"
                        : !isCurrentMonth
                          ? "text-gray-500"
                          : "text-gray-700"
                    }`}
                  >
                    {date.getDate()}
                  </div>
                  <div className="space-y-1">
                    {cards.slice(0, 3).map((card) => renderCalendarCard(card, date))}
                    {cards.length > 3 && (
                      <div className="text-xs text-gray-500 text-center">
                        +{cards.length - 3} khác
                      </div>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        ))}
      </div>
    );
  };

  // Render list view
  const renderListView = () => {
    const groupedByDate = filteredSessions.reduce(
      (acc, session) => {
        const dateKey = new Date(session.startTime).toDateString();
        if (!acc[dateKey]) acc[dateKey] = [];
        acc[dateKey].push(session);
        return acc;
      },
      {} as Record<string, Session[]>,
    );

    const sortedDates = Object.keys(groupedByDate).sort(
      (a, b) => new Date(a).getTime() - new Date(b).getTime(),
    );

    if (sortedDates.length === 0) {
      return (
        <div className="text-center py-12 text-gray-500">
          <p>Không có buổi học nào trong khoảng thời gian này</p>
        </div>
      );
    }

    return (
      <div className="space-y-6">
        {sortedDates.map((dateKey) => (
          <div key={dateKey}>
            <h3 className="font-semibold text-gray-700 mb-3 flex items-center gap-2">
              <span className="w-2 h-2 rounded-full bg-blue-500"></span>
              {new Date(dateKey).toLocaleDateString("vi-VN", {
                weekday: "long",
                day: "2-digit",
                month: "2-digit",
                year: "numeric",
              })}
              <span className="text-sm font-normal text-gray-500">
                ({groupedByDate[dateKey].length} buổi)
              </span>
            </h3>
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
              {groupedByDate[dateKey].map((session) =>
                renderSessionCard(session),
              )}
            </div>
          </div>
        ))}
      </div>
    );
  };

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex justify-end">
        <Button
          onClick={() => setShowCreateModal(true)}
          className="min-h-10"
        >
          <Plus className="h-4 w-4" aria-hidden /> Thêm buổi học bất thường
        </Button>
      </div>

      {/* Buổi giáo viên tạo/dời giờ, chờ admin duyệt */}
      {canManageSchedule && (
        <PendingSessionsPanel
          branchId={selectedBranchFilter || undefined}
          onChanged={() => setReloadKey((k) => k + 1)}
        />
      )}

      {/* Statistics */}
      {statistics && <StatStrip stats={[{ label: "Tổng buổi học", value: statistics.total }]} />}

      {/* Filters */}
      <Card className="p-4">
        <div className="flex flex-wrap gap-3">
          <select
            aria-label="Lọc theo lớp"
            value={selectedClassFilter}
            onChange={(e) => setSelectedClassFilter(e.target.value)}
            className={FILTER_SELECT}
          >
            <option value="">Tất cả lớp</option>
            {classes.map((c: Class) => (
              <option key={c._id} value={c._id}>
                {c.name}
              </option>
            ))}
          </select>

          <select
            aria-label="Lọc theo giáo viên"
            value={selectedTeacherFilter}
            onChange={(e) => setSelectedTeacherFilter(e.target.value)}
            className={FILTER_SELECT}
          >
            <option value="">Tất cả giáo viên</option>
            {teachers.map((t) => (
              <option key={t._id} value={t._id}>
                {t.name}
              </option>
            ))}
          </select>

          <select
            aria-label="Lọc theo cơ sở"
            value={selectedBranchFilter}
            onChange={(e) => setSelectedBranchFilter(e.target.value)}
            className={FILTER_SELECT}
          >
            <option value="">Tất cả cơ sở</option>
            {branches.map((b) => (
              <option key={b._id} value={b._id}>
                {b.name}
              </option>
            ))}
          </select>

          {(selectedClassFilter ||
            selectedTeacherFilter ||
            selectedBranchFilter) && (
            <Button
              variant="outline"
              size="sm"
              onClick={() => {
                setSelectedClassFilter("");
                setSelectedTeacherFilter("");
                setSelectedBranchFilter("");
              }}
              className="min-h-10"
            >
              Xóa bộ lọc
            </Button>
          )}

          <label className="inline-flex items-center gap-2 min-h-10 rounded-lg border border-gray-300 px-3 py-2 text-sm text-gray-700">
            <input
              type="checkbox"
              checked={showManualResolutionOnly}
              onChange={(e) => setShowManualResolutionOnly(e.target.checked)}
              className="rounded"
            />
            Chỉ hiển thị buổi bù chờ xử lý thủ công
          </label>
        </div>
      </Card>

      {/* Navigation & View Mode */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="flex items-center gap-2">
          <Button
            variant="outline"
            className="min-h-10 px-3"
            aria-label={viewMode === "week" ? "Tuần trước" : "Tháng trước"}
            onClick={navigatePrev}
          >
            <ChevronLeft className="h-4 w-4" aria-hidden />
          </Button>
          <Button variant="outline" className="min-h-10 whitespace-nowrap" onClick={goToToday}>
            Hôm nay
          </Button>
          <Button
            variant="outline"
            className="min-h-10 px-3"
            aria-label={viewMode === "week" ? "Tuần sau" : "Tháng sau"}
            onClick={navigateNext}
          >
            <ChevronRight className="h-4 w-4" aria-hidden />
          </Button>
          <span className="ml-2 font-semibold text-gray-700">
            {viewMode === "week"
              ? `${formatDisplayDate(dateRange.start)} - ${formatDisplayDate(
                  dateRange.end,
                )}`
              : currentDate.toLocaleDateString("vi-VN", {
                  month: "long",
                  year: "numeric",
                })}
          </span>
        </div>

        <Tabs
          value={viewMode}
          onValueChange={(v) => setViewMode(v as "week" | "month" | "list")}
        >
          <TabsList className="border border-gray-200">
            <TabsTrigger value="week" className="text-sm">
              <InlineIcon icon={CalendarRange} />
              Tuần
            </TabsTrigger>
            <TabsTrigger value="month" className="text-sm">
              <InlineIcon icon={CalendarDays} />
              Tháng
            </TabsTrigger>
            <TabsTrigger value="list" className="text-sm">
              <InlineIcon icon={List} flat />
              Danh sách
            </TabsTrigger>
          </TabsList>
        </Tabs>
      </div>

      {/* Error display */}
      {error && (
        <div className="bg-red-50 border border-red-200 rounded-lg p-4 flex items-center justify-between">
          <span className="text-red-700">{error}</span>
          <Button variant="outline" size="sm" onClick={clearError}>
            Đóng
          </Button>
        </div>
      )}

      {hasLoaded && <ScheduleDayLink onShow={() => {}} />}

      {/* Đang tải thì lịch mờ đi chứ không gỡ ra, để giữ chỗ đang cuộn và con trỏ bàn phím */}
      {isLoading && (
        <p role="status" className="sr-only">
          Đang tải lịch...
        </p>
      )}
      <Card aria-busy={isLoading} className={cn("p-4", isLoading && "pointer-events-none opacity-60")}>
        {viewMode === "week" && renderWeekView()}
        {viewMode === "month" && renderMonthView()}
        {viewMode === "list" &&
          (isLoading ? <OverviewLoading>Đang tải lịch...</OverviewLoading> : renderListView())}
      </Card>

      {/* Modals */}
      {showCreateModal && (
        <SessionFormModal
          session={editingSession}
          classes={classes}
          branches={branches}
          onSaved={() => setReloadKey((key) => key + 1)}
          onClose={handleCloseModal}
        />
      )}

      {removingSession && (
        <ArchiveDialog
          kind="sessions"
          id={removingSession._id}
          name={sessionDisplayName(removingSession)}
          onRemove={deleteSession}
          onSkip={canSkipSession(removingSession) ? () => openSkipSession(removingSession) : undefined}
          onCancelSession={
            removingSession.status === SessionStatus.Cancelled
              ? undefined
              : (reason) => cancelHeldSession(removingSession, reason)
          }
          onDone={() => setRemovingSession(null)}
          onClose={() => setRemovingSession(null)}
        />
      )}

      {/* Class Detail Modal */}
      {selectedClassDetail && (
        <ClassDetailModal
          classData={selectedClassDetail}
          canManageOccurrence={canManageSelectedOccurrence}
          selectedOccurrenceDate={selectedClassOccurrence?.dateIso}
          selectedOccurrenceTimeRange={
            selectedClassOccurrence
              ? `${selectedClassOccurrence.startTime} - ${selectedClassOccurrence.endTime}`
              : undefined
          }
          selectedOccurrenceRoom={selectedClassOccurrence?.room}
          occurrenceCancelled={
            selectedOccurrenceCancelled
              ? { reason: (selectedOccurrenceCancelled.cancelReason ?? "").trim() }
              : null
          }
          onSkipOccurrence={skipSelectedOccurrence}
          onRestoreOccurrence={
            selectedOccurrenceCancelled?.movedToSessionId ? undefined : restoreSelectedOccurrence
          }
          onClose={() => {
            setSelectedClassDetail(null);
            setSelectedClassOccurrence(null);
          }}
        />
      )}

      {showMakeupModal && selectedSessionForMakeup && (
        <div className="fixed inset-0 z-50 bg-black/40 backdrop-blur-sm flex items-center justify-center p-4">
          <Card className="w-full max-w-3xl p-5 max-h-[90vh] overflow-y-auto">
            <div className="flex items-start justify-between gap-3 mb-4">
              <div>
                <h3 className="text-lg font-bold text-gray-900">
                  Hủy buổi và xếp lịch học bù
                </h3>
                <p className="text-sm text-gray-600 mt-1">
                  Buổi gốc:{" "}
                  <span className="font-medium">
                    {getSessionClassName(selectedSessionForMakeup)}
                  </span>{" "}
                  - {formatSessionTime(selectedSessionForMakeup)}
                </p>
              </div>
              <Button variant="outline" size="sm" onClick={closeMakeupModal}>
                Đóng
              </Button>
            </div>

            <div className="grid md:grid-cols-2 gap-4">
              <div>
                <label className="block text-sm font-medium text-gray-700 mb-1">
                  Thời gian học bù bắt đầu
                </label>
                <input
                  type="datetime-local"
                  value={makeupStart}
                  onChange={(e) => {
                    setMakeupStart(e.target.value);
                    setPreviewResult(null);
                    setSuggestedSlots([]);
                  }}
                  className="w-full px-3 py-2 border rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
                />
              </div>
              <div>
                <label className="block text-sm font-medium text-gray-700 mb-1">
                  Thời gian học bù kết thúc
                </label>
                <input
                  type="datetime-local"
                  value={makeupEnd}
                  onChange={(e) => {
                    setMakeupEnd(e.target.value);
                    setPreviewResult(null);
                    setSuggestedSlots([]);
                  }}
                  className="w-full px-3 py-2 border rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
                />
              </div>
            </div>

            <div className="mt-4">
              <label className="block text-sm font-medium text-gray-700 mb-1">
                Lý do hủy buổi cũ
              </label>
              <textarea
                value={makeupReason}
                onChange={(e) => {
                  setMakeupReason(e.target.value);
                  setPreviewResult(null);
                  setSuggestedSlots([]);
                }}
                rows={3}
                placeholder="Ví dụ: Nghỉ lễ, giáo viên bận đột xuất..."
                className="w-full px-3 py-2 border rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
              />
            </div>

            <div className="mt-4 grid md:grid-cols-2 gap-4">
              <div>
                <label className="block text-sm font-medium text-gray-700 mb-1">
                  Chính sách xử lý trùng học sinh
                </label>
                <select
                  aria-label="Chính sách xử lý trùng học sinh"
                  value={makeupPolicy}
                  onChange={(e) => {
                    setMakeupPolicy(e.target.value as MakeupConflictPolicy);
                    setPreviewResult(null);
                    setSuggestedSlots([]);
                  }}
                  className="w-full px-3 py-2 border rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
                >
                  <option value={MakeupConflictPolicy.BlockAll}>
                    Chặn toàn bộ nếu có trùng
                  </option>
                  <option value={MakeupConflictPolicy.AllowWithThreshold}>
                    Cho phép theo ngưỡng trùng
                  </option>
                  <option
                    value={MakeupConflictPolicy.AllowWithManualResolution}
                  >
                    Cho phép và xử lý thủ công
                  </option>
                </select>
              </div>

              {makeupPolicy === MakeupConflictPolicy.AllowWithThreshold && (
                <div>
                  <label className="block text-sm font-medium text-gray-700 mb-1">
                    Ngưỡng tối đa học sinh trùng (%)
                  </label>
                  <input
                    type="number"
                    min={0}
                    max={100}
                    value={maxConflictRatePercent}
                    onChange={(e) => {
                      const v = Number(e.target.value);
                      setMaxConflictRatePercent(Number.isNaN(v) ? 0 : v);
                      setPreviewResult(null);
                      setSuggestedSlots([]);
                    }}
                    className="w-full px-3 py-2 border rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
                  />
                </div>
              )}
            </div>

            <div className="mt-4 rounded-xl border border-sky-200 bg-sky-50/60 p-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <div className="text-sm font-semibold text-sky-900">
                    Gợi ý khung giờ tối ưu
                  </div>
                  <div className="text-xs text-sky-700 mt-1">
                    Hệ thống thử nhiều khung giờ gần nhất và chọn 3 phương án có
                    xung đột thấp nhất.
                  </div>
                </div>
                <Button
                  variant="outline"
                  onClick={generateSuggestedSlots}
                  disabled={isGeneratingSuggestions || isSubmittingMakeup}
                  className="border-sky-300 text-sky-800 hover:bg-sky-100"
                >
                  {isGeneratingSuggestions
                    ? "Đang phân tích..."
                    : "Gợi ý 3 khung giờ"}
                </Button>
              </div>

              {suggestedSlots.length > 0 && (
                <div className="mt-3 grid md:grid-cols-3 gap-2">
                  {suggestedSlots.map((slot) => (
                    <button
                      key={`${slot.startTime}-${slot.endTime}`}
                      className="text-left rounded-lg border border-sky-200 bg-white p-3 hover:border-sky-400 hover:bg-sky-50 transition-colors"
                      onClick={() => applySuggestedSlot(slot)}
                    >
                      <div className="text-sm font-semibold text-gray-900">
                        {new Date(slot.startTime).toLocaleDateString("vi-VN")}
                      </div>
                      <div className="text-xs text-gray-600 mt-1">
                        {new Date(slot.startTime).toLocaleTimeString("vi-VN", {
                          hour: "2-digit",
                          minute: "2-digit",
                        })}
                        {" - "}
                        {new Date(slot.endTime).toLocaleTimeString("vi-VN", {
                          hour: "2-digit",
                          minute: "2-digit",
                        })}
                      </div>
                      <div className="text-[11px] text-sky-700 mt-2">
                        Trùng học sinh: {slot.report.conflictingStudentCount}
                      </div>
                    </button>
                  ))}
                </div>
              )}
            </div>

            {previewResult && (
              <div className="mt-5 rounded-xl border border-gray-200 bg-gray-50 p-4 space-y-3">
                <div className="flex flex-wrap items-center gap-2 text-sm">
                  <span className="px-2 py-1 rounded-full bg-blue-100 text-blue-700">
                    Sĩ số: {previewResult.report.totalStudents}
                  </span>
                  <span className="px-2 py-1 rounded-full bg-amber-100 text-amber-700">
                    Trùng học sinh:{" "}
                    {previewResult.report.conflictingStudentCount}
                  </span>
                  <span className="px-2 py-1 rounded-full bg-slate-200 text-slate-700">
                    Tỷ lệ:{" "}
                    {decimal(previewResult.report.conflictRate * 100)}%
                  </span>
                </div>

                {!previewResult.report.policyDecision.canCreate && (
                  <div className="text-sm text-red-700 bg-red-50 border border-red-200 rounded-lg p-3">
                    Không thể chuyển lịch:{" "}
                    {previewResult.report.policyDecision.reason ||
                      "vi phạm chính sách"}
                  </div>
                )}

                {previewResult.report.policyDecision
                  .requiresManualResolution && (
                  <div className="text-sm text-amber-800 bg-amber-50 border border-amber-200 rounded-lg p-3">
                    Có học sinh trùng lịch. Buổi bù vẫn tạo được nhưng admin cần
                    xử lý thủ công danh sách bên dưới.
                  </div>
                )}

                {previewResult.report.teacherConflicts.length > 0 && (
                  <div className="text-sm text-red-700">
                    Giáo viên bị trùng{" "}
                    {previewResult.report.teacherConflicts.length} buổi ở khung
                    giờ này.
                  </div>
                )}

                {previewResult.report.roomConflicts.length > 0 && (
                  <div className="text-sm text-red-700">
                    Phòng học bị trùng{" "}
                    {previewResult.report.roomConflicts.length} buổi ở khung giờ
                    này.
                  </div>
                )}

                {previewResult.report.conflictStudents.length > 0 && (
                  <div>
                    <div className="text-sm font-medium text-gray-800 mb-2">
                      Danh sách học sinh trùng lịch
                    </div>
                    <div className="max-h-44 overflow-auto rounded-lg border border-gray-200 bg-white">
                      {previewResult.report.conflictStudents.map((item) => (
                        <div
                          key={`${item.studentId}-${item.conflictingSessionId}`}
                          className="px-3 py-2 text-sm border-b last:border-b-0"
                        >
                          <span className="font-medium">
                            {item.studentName}
                          </span>{" "}
                          trùng với lớp {item.conflictingClassName}
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            )}

            <div className="mt-5 flex flex-wrap gap-2 justify-end">
              <Button
                variant="outline"
                onClick={() => runMakeupAction(true)}
                disabled={isSubmittingMakeup}
              >
                Xem trước xung đột
              </Button>
              <Button
                onClick={() => runMakeupAction(false)}
                disabled={
                  isSubmittingMakeup ||
                  (previewResult !== null &&
                    !previewResult.report.policyDecision.canCreate)
                }
                className="bg-linear-to-r from-emerald-600 to-teal-600 hover:from-emerald-700 hover:to-teal-700"
              >
                {isSubmittingMakeup
                  ? "Đang xử lý..."
                  : "Xác nhận hủy và tạo buổi bù"}
              </Button>
            </div>
          </Card>
        </div>
      )}
    </div>
  );
}
