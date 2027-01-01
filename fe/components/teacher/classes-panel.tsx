"use client";

import { useState } from "react";
import { CalendarDays, FileSpreadsheet } from "lucide-react";
import { OverviewCard, OverviewNote, OverviewLoading } from "@/components/overview/overview-ui";
import ExportAttendanceDialog from "@/components/reports/export-attendance-dialog";
import StudentDetailDialog from "@/components/teacher/student-detail-dialog";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Icon, InlineIcon, SubjectTile } from "@/components/ui/icon";
import type { Class } from "@/lib/stores/classes-store";
import { cn } from "@/lib/utils";

const DAY_NAMES = ["Chủ nhật", "Thứ hai", "Thứ ba", "Thứ tư", "Thứ năm", "Thứ sáu", "Thứ bảy"];

type Student = NonNullable<Class["students"]>[number];

/** Màn Lớp học của giáo viên: chọn lớp, xem lịch, danh sách học sinh, xuất điểm danh. */
export default function ClassesPanel({ classes, loading }: { classes: Class[]; loading: boolean }) {
  const [pickedId, setPickedId] = useState<string | null>(null);
  const [exporting, setExporting] = useState<Class | null>(null);
  const [student, setStudent] = useState<Student | null>(null);
  // Chưa bấm chọn thì mở sẵn lớp đầu tiên
  const picked = classes.find(({ _id }) => _id === pickedId) ?? classes[0];

  if (loading) {
    return (
      <Card className="overflow-hidden">
        <OverviewLoading>Đang tải...</OverviewLoading>
      </Card>
    );
  }
  if (classes.length === 0) {
    return <Card className="p-8 text-center text-gray-600">Bạn chưa được phân công lớp nào</Card>;
  }

  return (
    <div className="space-y-4">
      <div role="group" aria-label="Chọn lớp" className="flex flex-wrap gap-1.5">
        {classes.map((c) => (
          <button
            key={c._id}
            type="button"
            aria-pressed={c._id === picked._id}
            onClick={() => setPickedId(c._id)}
            className={cn(
              "min-h-10 rounded-full border px-3.5 text-sm focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-500",
              c._id === picked._id
                ? "border-blue-600 bg-blue-50 font-bold text-blue-700"
                : "border-gray-200 bg-white text-gray-900 hover:bg-gray-50",
            )}
          >
            {c.name}
          </button>
        ))}
      </div>

      {picked && (
        <>
          <Card className="space-y-3 p-4">
            <div className="flex flex-wrap items-center gap-3">
              <SubjectTile subject={picked.subject || picked.name} />
              <div className="min-w-0 flex-1 basis-52">
                <h2 className="wrap-break-word font-extrabold text-gray-900">{picked.name}</h2>
                <p className="text-[13px] text-gray-600">
                  Môn: {picked.subject || "Chưa xác định"} · Khối: {picked.grade || "Chưa xác định"} · Số học sinh:{" "}
                  {picked.studentIds?.length || 0}/{picked.maxStudents}
                </p>
              </div>
              <Button variant="outline" size="sm" className="min-h-10" onClick={() => setExporting(picked)}>
                <Icon icon={FileSpreadsheet} className="mr-1.5 h-4 w-4" />
                Xuất điểm danh
              </Button>
            </div>
            {picked.description && <p className="text-sm text-gray-700">{picked.description}</p>}
            {!!picked.schedule?.length && (
              <div className="border-t border-gray-200 pt-3 text-sm">
                <h3 className="mb-1 font-bold text-gray-900">
                  <InlineIcon icon={CalendarDays} />
                  Lịch học
                </h3>
                {picked.schedule.map((s, index) => (
                  <p key={index} className="text-gray-700">
                    {DAY_NAMES[s.dayOfWeek]}: {s.startTime} - {s.endTime}
                    {s.room && ` (${s.room})`}
                  </p>
                ))}
              </div>
            )}
          </Card>

          <OverviewCard title={`Danh sách học sinh (${picked.students?.length || 0})`}>
            {!picked.students?.length ? (
              <OverviewNote>Lớp chưa có học sinh nào</OverviewNote>
            ) : (
              <ul className="grid gap-px border-t border-gray-200 bg-gray-200 sm:grid-cols-2">
                {picked.students.map((s) => (
                  <li key={s._id} className="flex items-center justify-between gap-3 bg-white px-4 py-3">
                    <div className="min-w-0">
                      <p className="wrap-break-word font-bold text-gray-900">{s.name}</p>
                      <p className="wrap-break-word text-[13px] text-gray-600">{s.email}</p>
                    </div>
                    <Button
                      variant="outline"
                      size="sm"
                      className="min-h-10 shrink-0"
                      aria-label={`Chi tiết ${s.name}`}
                      onClick={() => setStudent(s)}
                    >
                      Chi tiết
                    </Button>
                  </li>
                ))}
              </ul>
            )}
          </OverviewCard>
        </>
      )}

      {exporting && (
        <ExportAttendanceDialog
          classes={[{ _id: exporting._id, name: exporting.name }]}
          onClose={() => setExporting(null)}
        />
      )}
      {student && <StudentDetailDialog student={student} onClose={() => setStudent(null)} />}
    </div>
  );
}
