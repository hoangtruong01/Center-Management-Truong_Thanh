"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import { flushSync } from "react-dom";
import { Info } from "lucide-react";
import { Choices, DayField, Group, INPUT } from "@/components/leave/leave-fields";
import LeavePhotos from "@/components/leave/leave-photos";
import { Button } from "@/components/ui/button";
import { useConfirm } from "@/components/ui/confirm-dialog";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Skeleton, SkeletonRegion } from "@/components/ui/skeleton";
import { errorText } from "@/lib/approvals/requests";
import {
  dropLeaveImage,
  isStaleLesson,
  LEAVE_NOTE_MAX,
  sendLeave,
  uploadLeaveImage,
  type LeaveLesson,
  type LeaveReason,
} from "@/lib/leave/api";
import { checkLeave, classCount, firstDay, lastDay, lessonKey, moveStart, type DayRange } from "@/lib/leave/form";
import type { LeavePhoto } from "@/lib/leave/photos";
import { lessonText, linesByClass, REASON_TEXT } from "@/lib/leave/text";
import { notify } from "@/lib/notify";
import { useGet } from "@/lib/paging/use-get";
import type { ChildInfo } from "@/lib/stores/parent-dashboard-store";

type Mode = "pick" | "days";

const MODES: { key: Mode; label: string }[] = [
  { key: "pick", label: "Chọn buổi" },
  { key: "days", label: "Nhiều ngày" },
];
const REASONS = (["sick", "family", "other"] as const).map((key) => ({ key, label: REASON_TEXT[key] }));

interface LeaveFormDialogProps {
  /** Các con đang học, ít nhất một. */
  family: ChildInfo[];
  /** Con đang chọn ở Lịch học. */
  childId?: string;
  /** Buổi vừa bấm "Xin nghỉ". */
  lesson?: LeaveLesson;
  /** Lịch trên màn hình đã cũ. */
  onStale: () => void;
  onSent: () => void;
  onClose: () => void;
}

export default function LeaveFormDialog({
  family,
  childId,
  lesson,
  onStale,
  onSent,
  onClose,
}: LeaveFormDialogProps) {
  const confirm = useConfirm();
  const formRef = useRef<HTMLFormElement>(null);
  const [studentId, setStudentId] = useState(
    () => (family.find((child) => child._id === childId) ?? family[0])._id,
  );
  const [start] = useState(() => firstDay(lesson?.startTime, Date.now()));
  const [mode, setMode] = useState<Mode>("pick");
  const [range, setRange] = useState<DayRange>({ from: start, to: start });
  const [chosen, setChosen] = useState<ReadonlySet<string>>(
    () => new Set(lesson ? [lessonKey(lesson)] : []),
  );
  const [reason, setReason] = useState<LeaveReason | null>(null);
  const [note, setNote] = useState("");
  const [photos, setPhotos] = useState<LeavePhoto[]>([]);
  const [tried, setTried] = useState(false);
  const [sending, setSending] = useState(false);
  const [failed, setFailed] = useState("");
  const [version, setVersion] = useState(0);

  const days = mode === "pick" ? { from: start, to: lastDay(start) } : range;
  const found = useGet<LeaveLesson[]>("/leave-requests/lessons", { studentId, ...days }, version);
  // Đang tải theo con hoặc ngày khác thì không dùng lại buổi cũ
  const list = found.loading || found.error ? null : found.data;
  const open = list?.filter((l) => l.canRequest) ?? [];
  const lessons = mode === "pick" ? open.filter((l) => chosen.has(lessonKey(l))) : open;
  const alreadyAsked = list?.filter((l) => l.blockedReason === "HAS_REQUEST").length ?? 0;
  const requests = classCount(lessons);
  const errors = tried ? checkLeave({ lessons, reason, note }) : {};

  // Ảnh thu nhỏ còn lại khi hộp đóng
  const latest = useRef(photos);
  useEffect(() => {
    latest.current = photos;
  }, [photos]);
  useEffect(() => () => latest.current.forEach((p) => URL.revokeObjectURL(p.preview)), []);

  const close = async () => {
    if (sending) return;
    const isDirty = reason || note.trim() || photos.length > 0;
    if (
      isDirty &&
      !(await confirm({
        title: "Bỏ đơn đang viết?",
        description: "Nội dung bạn vừa nhập sẽ không được lưu.",
        confirmLabel: "Bỏ đơn",
        cancelLabel: "Viết tiếp",
        danger: true,
      }))
    )
      return;
    for (const { id } of photos) if (id) void dropLeaveImage(id);
    onClose();
  };

  const toggle = (key: string) => {
    const next = new Set(chosen);
    if (!next.delete(key)) next.add(key);
    setChosen(next);
  };

  const send = async (e: FormEvent) => {
    e.preventDefault();
    if (sending || !list) return;
    flushSync(() => {
      setTried(true);
      setFailed("");
    });
    if (!reason || Object.keys(checkLeave({ lessons, reason, note })).length > 0) {
      formRef.current
        ?.querySelector<HTMLElement>('[data-invalid] input, [aria-invalid="true"]')
        ?.focus();
      return;
    }
    setSending(true);
    try {
      const ready = [...photos];
      for (const [i, photo] of photos.entries()) {
        if (photo.id) continue;
        ready[i] = { ...photo, id: await uploadLeaveImage(photo.file) };
        setPhotos([...ready]);
      }
      const imageIds = ready.flatMap(({ id }) => id ?? []);
      await sendLeave({ studentId, lessons, reason, note, imageIds });
      notify.success(requests > 1 ? `Đã gửi ${requests} đơn xin nghỉ` : "Đã gửi đơn xin nghỉ");
      onSent();
    } catch (error) {
      setSending(false);
      setFailed(sendErrorText(error));
      if (!isStaleLesson(error)) return;
      setVersion((n) => n + 1);
      onStale();
    }
  };

  return (
    <Dialog open onOpenChange={close}>
      <DialogContent>
        <DialogHeader className="pr-8 text-left">
          <DialogTitle>Xin nghỉ</DialogTitle>
        </DialogHeader>
        <form ref={formRef} noValidate onSubmit={send} className="mt-4 space-y-5">
          <Group label="Con">
            {family.length > 1 ? (
              <Choices
                options={family.map((child) => ({ key: child._id, label: child.name }))}
                value={studentId}
                onChange={(id) => {
                  setStudentId(id);
                  setChosen(new Set());
                }}
              />
            ) : (
              <p className="font-bold text-gray-900">{family[0].name}</p>
            )}
          </Group>

          <Group label="Cách chọn">
            <Choices look="segments" options={MODES} value={mode} onChange={setMode} />
          </Group>

          {mode === "days" && (
            <div className="grid gap-3 min-[360px]:grid-cols-2">
              <DayField
                label="Từ ngày"
                value={range.from}
                min={start}
                onChange={(from) => setRange((r) => moveStart(r, from))}
              />
              <DayField
                label="Đến ngày"
                value={range.to}
                min={range.from}
                max={lastDay(range.from)}
                onChange={(to) => setRange((r) => ({ ...r, to }))}
              />
            </div>
          )}

          <Group
            label={mode === "pick" ? "Buổi xin nghỉ" : "Các buổi trong những ngày này"}
            error={open.length > 0 ? errors.lessons : undefined}
          >
            {found.error ? (
              <div role="alert" className="space-y-2 text-sm text-red-700">
                <p>{found.error}</p>
                <Button type="button" variant="outline" className="min-h-10" onClick={found.retry}>
                  Thử lại
                </Button>
              </div>
            ) : !list ? (
              <SkeletonRegion label="Đang tải lịch học...">
                <Skeleton className="h-28 rounded-xl" />
              </SkeletonRegion>
            ) : open.length === 0 ? (
              <p className="text-sm text-gray-600">
                {mode === "pick"
                  ? "14 ngày tới không có buổi nào xin nghỉ được."
                  : "Không có buổi nào xin nghỉ được trong những ngày này."}
              </p>
            ) : mode === "pick" ? (
              <LessonChecks lessons={open} chosen={chosen} onToggle={toggle} />
            ) : (
              <div className="rounded-xl bg-gray-50 p-4 text-sm text-gray-900">
                <p className="font-bold">Con sẽ nghỉ {lessons.length} buổi</p>
                {linesByClass(lessons).map((line) => (
                  <p key={line}>{line}</p>
                ))}
              </div>
            )}
            {alreadyAsked > 0 && (
              <p className="mt-2 text-sm text-gray-600">
                {alreadyAsked} buổi đã có đơn xin nghỉ nên không hiện ở đây.
              </p>
            )}
          </Group>

          {requests > 1 && (
            <p className="flex gap-2 rounded-xl bg-blue-50 p-3 text-sm text-blue-800">
              <Info aria-hidden className="mt-0.5 h-4 w-4 shrink-0" />
              Những buổi này thuộc {requests} lớp nên sẽ gửi thành {requests} đơn. Giáo viên lớp nào
              duyệt đơn của lớp đó.
            </p>
          )}

          <Group label="Lý do" error={errors.reason}>
            <Choices options={REASONS} value={reason} onChange={setReason} />
          </Group>

          <div>
            <label htmlFor="leave-note" className="text-sm font-semibold text-gray-900">
              Ghi chú{" "}
              <span className="font-normal text-gray-600">
                {reason === "other" ? "(bắt buộc)" : "(không bắt buộc)"}
              </span>
            </label>
            <textarea
              id="leave-note"
              rows={3}
              maxLength={LEAVE_NOTE_MAX}
              value={note}
              onChange={(e) => setNote(e.target.value)}
              aria-required={reason === "other"}
              aria-invalid={!!errors.note}
              aria-describedby={errors.note ? "leave-note-error" : undefined}
              className={`${INPUT} mt-1.5`}
            />
            {errors.note && (
              <p id="leave-note-error" className="mt-1 text-sm text-red-700">
                {errors.note}
              </p>
            )}
          </div>

          <LeavePhotos photos={photos} onChange={setPhotos} disabled={sending} />

          {failed && (
            <p role="alert" className="rounded-xl bg-red-50 p-3 text-sm text-red-700">
              {failed}
            </p>
          )}
          <Button type="submit" className="min-h-11 w-full" disabled={sending || open.length === 0}>
            {sending ? "Đang gửi..." : requests > 1 ? `Gửi ${requests} đơn` : "Gửi đơn"}
          </Button>
        </form>
      </DialogContent>
    </Dialog>
  );
}

const sendErrorText = (error: unknown) =>
  (error as { response?: unknown }).response
    ? errorText(error, "Chưa gửi được đơn. Vui lòng thử lại.")
    : "Chưa gửi được đơn vì mất kết nối. Kiểm tra mạng rồi bấm gửi lại.";

function LessonChecks({
  lessons,
  chosen,
  onToggle,
}: {
  lessons: LeaveLesson[];
  chosen: ReadonlySet<string>;
  onToggle: (key: string) => void;
}) {
  return (
    <div className="max-h-64 divide-y divide-gray-200 overflow-y-auto rounded-xl border border-gray-200">
      {lessons.map((lesson) => {
        const key = lessonKey(lesson);
        return (
          <label key={key} className="flex min-h-12 cursor-pointer items-center gap-3 px-3.5 py-2 text-sm hover:bg-gray-50">
            <input
              type="checkbox"
              checked={chosen.has(key)}
              onChange={() => onToggle(key)}
              className="h-5 w-5 shrink-0 accent-blue-600"
            />
            <span className="min-w-0">
              <span className="block font-bold text-gray-900">{lessonText(lesson.startTime)}</span>
              <span className="wrap-break-word block text-gray-600">{lesson.className}</span>
            </span>
          </label>
        );
      })}
    </div>
  );
}
