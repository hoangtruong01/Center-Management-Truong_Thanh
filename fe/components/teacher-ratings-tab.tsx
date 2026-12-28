"use client";
import { useState, useEffect } from "react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Progress } from "@/components/ui/progress";
import {
  Star,
  MessageSquare,
  TrendingUp,
  Award,
  BookOpen,
  Users,
  Clock,
  FileText,
  Smile,
  Lock,
} from "lucide-react";
import { toast } from "react-toastify";
import {
  feedbackService,
  TeacherRating,
  TeacherRatingGroup,
  EvaluationCriteria,
  CRITERIA_LABELS,
} from "@/lib/services/feedback.service";
import { logError } from "@/lib/log";
import { decimalFixed } from "@/lib/decimal";

// Icons for each criteria
const CRITERIA_ICONS: Record<keyof EvaluationCriteria, React.ReactNode> = {
  teachingQuality: <BookOpen className="w-4 h-4" />,
  communication: <MessageSquare className="w-4 h-4" />,
  punctuality: <Clock className="w-4 h-4" />,
  materialPreparation: <FileText className="w-4 h-4" />,
  studentInteraction: <Users className="w-4 h-4" />,
};

const DEFAULT_MIN_FEEDBACKS = 3;

/** Số có 1 chữ số thập phân; null/không phải số thì "—" (không hiện 0). */
const formatScore = (value: number | null | undefined): string =>
  typeof value === "number" && Number.isFinite(value) ? decimalFixed(value) : "—";

const formatCount = (value: number | null | undefined): string =>
  typeof value === "number" && Number.isFinite(value) ? String(value) : "—";

const groupLabel = (g: Pick<TeacherRatingGroup, "className" | "periodName">) =>
  [g.className || "Không rõ lớp", g.periodName].filter(Boolean).join(" · ");

export default function TeacherRatingsTab() {
  const [data, setData] = useState<TeacherRating | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    loadData();
  }, []);

  const loadData = async () => {
    setLoading(true);
    try {
      const ratings = await feedbackService.getMyRatings();
      setData(ratings);
    } catch (error) {
      logError("Error loading ratings:", error);
      toast.error("Không thể tải đánh giá");
    } finally {
      setLoading(false);
    }
  };

  const getRatingColor = (rating: number | null): string => {
    if (rating === null) return "text-gray-500";
    if (rating >= 4.5) return "text-green-600";
    if (rating >= 4) return "text-blue-600";
    if (rating >= 3) return "text-yellow-600";
    return "text-red-600";
  };

  const getRatingBadge = (rating: number): { label: string; color: string } => {
    if (rating >= 4.5)
      return { label: "Xuất sắc", color: "bg-green-100 text-green-700" };
    if (rating >= 4)
      return { label: "Tốt", color: "bg-blue-100 text-blue-700" };
    if (rating >= 3)
      return { label: "Khá", color: "bg-yellow-100 text-yellow-700" };
    if (rating >= 2)
      return { label: "Trung bình", color: "bg-orange-100 text-orange-700" };
    return { label: "Cần cải thiện", color: "bg-red-100 text-red-700" };
  };

  if (loading) {
    return (
      <div className="flex items-center justify-center py-12">
        <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-blue-600"></div>
      </div>
    );
  }

  if (!data || !data.totalFeedbacks) {
    return (
      <Card>
        <CardContent className="text-center py-12">
          <Star className="w-16 h-16 text-gray-300 mx-auto mb-4" />
          <h3 className="text-lg font-medium text-gray-600 mb-2">
            Chưa có đánh giá
          </h3>
          <p className="text-gray-500">
            Bạn sẽ nhận được đánh giá từ học sinh sau khi kết thúc đợt đánh giá.
          </p>
        </CardContent>
      </Card>
    );
  }

  const { stats, totalFeedbacks } = data;
  const minFeedbacks = data.minFeedbacksForComments || DEFAULT_MIN_FEEDBACKS;
  const groups = Array.isArray(data.classes) ? data.classes : [];
  const averageRating =
    typeof stats?.averageRating === "number" ? stats.averageRating : null;
  const averageCriteria = stats?.averageCriteria ?? null;
  const statsHidden = data.statsHidden ?? averageRating === null;
  const ratingBadge = averageRating !== null ? getRatingBadge(averageRating) : null;

  const visibleComments = groups.reduce(
    (sum, g) => sum + (g.commentsHidden ? 0 : g.comments?.length ?? 0),
    0,
  );
  const anyCommentsVisible = groups.some((g) => !g.commentsHidden);
  const criteriaValues = averageCriteria
    ? Object.values(averageCriteria).filter(
        (v): v is number => typeof v === "number" && Number.isFinite(v),
      )
    : [];
  const bestCriteria = criteriaValues.length > 0 ? Math.max(...criteriaValues) : null;

  const hiddenNote = (what: string) =>
    `Cần ít nhất ${minFeedbacks} đánh giá để xem ${what}`;

  return (
    <div className="space-y-6">
      {/* Overview Card */}
      <Card className="border border-blue-200 bg-linear-to-br from-blue-50 to-indigo-50">
        <CardContent className="p-6">
          <div className="flex flex-col md:flex-row items-center md:items-start gap-6">
            {/* Average Rating */}
            <div className="text-center">
              <div className="relative">
                <div
                  className={`text-6xl font-bold ${getRatingColor(averageRating)}`}
                >
                  {formatScore(averageRating)}
                </div>
                <div className="flex justify-center mt-2">
                  {[1, 2, 3, 4, 5].map((star) => (
                    <Star
                      key={star}
                      className={`w-5 h-5 ${
                        averageRating !== null && star <= Math.round(averageRating)
                          ? "fill-yellow-400 text-yellow-400"
                          : "text-gray-300"
                      }`}
                    />
                  ))}
                </div>
              </div>
              {ratingBadge && (
                <Badge className={`mt-3 ${ratingBadge.color}`}>
                  {ratingBadge.label}
                </Badge>
              )}
              <p className="text-sm text-gray-500 mt-2">
                Dựa trên {totalFeedbacks} đánh giá
              </p>
              {statsHidden && (
                <p className="text-xs text-gray-500 mt-1 flex items-center justify-center gap-1">
                  <Lock className="w-3 h-3" />
                  {hiddenNote("số liệu")}
                </p>
              )}
            </div>

            {/* Criteria Breakdown */}
            {averageCriteria && (
              <div className="flex-1 w-full md:w-auto">
                <h4 className="font-medium text-gray-700 mb-4 flex items-center gap-2">
                  <TrendingUp className="w-4 h-4" />
                  Chi tiết đánh giá
                </h4>
                <div className="space-y-3">
                  {(
                    Object.keys(CRITERIA_LABELS) as Array<
                      keyof EvaluationCriteria
                    >
                  ).map((key) => {
                    const value = averageCriteria[key];
                    const hasValue = typeof value === "number" && Number.isFinite(value);
                    return (
                      <div key={key} className="space-y-1">
                        <div className="flex items-center justify-between text-sm">
                          <span className="flex items-center gap-2 text-gray-600">
                            {CRITERIA_ICONS[key]}
                            {CRITERIA_LABELS[key]}
                          </span>
                          <span className="font-medium">{formatScore(value)}</span>
                        </div>
                        <Progress
                          value={hasValue ? (value / 5) * 100 : 0}
                          className="h-2"
                        />
                      </div>
                    );
                  })}
                </div>
              </div>
            )}
          </div>
        </CardContent>
      </Card>

      {/* Theo lớp / đợt */}
      {groups.length > 0 && (
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <Users className="w-5 h-5 text-blue-600" />
              Theo lớp và đợt đánh giá
            </CardTitle>
          </CardHeader>
          <CardContent>
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b text-left text-gray-500">
                    <th className="py-2 pr-4 font-medium">Lớp</th>
                    <th className="py-2 pr-4 font-medium">Đợt</th>
                    <th className="py-2 pr-4 font-medium text-right">Số đánh giá</th>
                    <th className="py-2 font-medium text-right">Điểm trung bình</th>
                  </tr>
                </thead>
                <tbody>
                  {groups.map((g, i) => (
                    <tr
                      key={`${g.className ?? ""}|${g.periodName ?? ""}|${i}`}
                      className="border-b last:border-0"
                    >
                      <td className="py-2 pr-4 text-gray-900">
                        {g.className || "Không rõ lớp"}
                      </td>
                      <td className="py-2 pr-4 text-gray-600">{g.periodName || "—"}</td>
                      <td className="py-2 pr-4 text-right">{formatCount(g.totalFeedbacks)}</td>
                      <td className="py-2 text-right">
                        {g.statsHidden ? (
                          <span className="text-xs text-gray-500">
                            {hiddenNote("số liệu")}
                          </span>
                        ) : (
                          <span className={`font-semibold ${getRatingColor(g.averageRating)}`}>
                            {formatScore(g.averageRating)}
                          </span>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </CardContent>
        </Card>
      )}

      {/* Feedback Comments */}
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <MessageSquare className="w-5 h-5 text-blue-600" />
            Nhận xét từ học sinh
          </CardTitle>
        </CardHeader>
        <CardContent>
          {groups.length === 0 ? (
            <div className="text-center py-8">
              <Smile className="w-12 h-12 text-gray-300 mx-auto mb-3" />
              <p className="text-gray-500">Chưa có nhận xét nào</p>
            </div>
          ) : (
            <div className="space-y-5">
              {groups.map((g, i) => (
                <div key={`${g.className ?? ""}|${g.periodName ?? ""}|${i}`}>
                  <Badge variant="outline" className="text-xs mb-2">
                    {groupLabel(g)}
                  </Badge>
                  {g.commentsHidden ? (
                    <p className="text-sm text-gray-500 flex items-center gap-1">
                      <Lock className="w-3.5 h-3.5" />
                      {hiddenNote("nhận xét")}
                    </p>
                  ) : g.comments.length === 0 ? (
                    <p className="text-sm text-gray-500">Chưa có nhận xét nào</p>
                  ) : (
                    <div className="space-y-2">
                      {g.comments.map((comment, j) => (
                        <div
                          key={j}
                          className="p-4 bg-gray-50 rounded-lg border-l-4 border-blue-400"
                        >
                          <p className="text-gray-700 italic">
                            &ldquo;{comment}&rdquo;
                          </p>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              ))}
            </div>
          )}
        </CardContent>
      </Card>

      {/* Quick Stats */}
      <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
        <Card>
          <CardContent className="p-4 text-center">
            <Award className="w-8 h-8 text-yellow-500 mx-auto mb-2" />
            <div className="text-2xl font-bold text-gray-800">
              {formatCount(totalFeedbacks)}
            </div>
            <p className="text-sm text-gray-500">Tổng đánh giá</p>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="p-4 text-center">
            <Star className="w-8 h-8 text-yellow-500 mx-auto mb-2" />
            <div className="text-2xl font-bold text-gray-800">
              {formatCount(data.goodRatings)}
            </div>
            <p className="text-sm text-gray-500">Đánh giá tốt</p>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="p-4 text-center">
            <MessageSquare className="w-8 h-8 text-blue-500 mx-auto mb-2" />
            <div className="text-2xl font-bold text-gray-800">
              {anyCommentsVisible ? visibleComments : "—"}
            </div>
            <p className="text-sm text-gray-500">Có nhận xét</p>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="p-4 text-center">
            <TrendingUp className="w-8 h-8 text-green-500 mx-auto mb-2" />
            <div className="text-2xl font-bold text-gray-800">
              {formatScore(bestCriteria)}
            </div>
            <p className="text-sm text-gray-500">Điểm cao nhất</p>
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
