"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import AddChild from "@/components/admin/add-child";
import ChildAvatar from "@/components/parent/child-avatar";
import { Button } from "@/components/ui/button";
import {
  classNamesOf,
  fetchLinkedChildren,
  isLinkedByEmail,
  linkChild,
  MAX_CHILDREN_PER_PARENT,
  unlinkChild,
  type LinkedChild,
  type ParentBrief,
  type StudentBrief,
} from "@/lib/admin-child-links";
import { errorText } from "@/lib/approvals/requests";
import { useClassesStore } from "@/lib/stores/classes-store";
import { useUsersStore } from "@/lib/stores/users-store";
import { cn } from "@/lib/utils";

type Message = { kind: "ok" | "error"; text: string };

/** Khối "Con đã liên kết" trong chi tiết phụ huynh: admin gán và bỏ con (ACC-01). */
export default function ParentChildren({ parent }: { parent: ParentBrief }) {
  const parentId = parent._id;
  const { classes, isLoaded: classesLoaded, fetchClasses } = useClassesStore();
  const [classesFailed, setClassesFailed] = useState(false);
  const [children, setChildren] = useState<LinkedChild[] | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [confirming, setConfirming] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<Message | null>(null);
  const search = useRef<HTMLInputElement>(null);

  const load = useCallback(async () => {
    try {
      setChildren(await fetchLinkedChildren(parentId));
      setLoadError(null);
    } catch (error) {
      setLoadError(errorText(error, "Không tải được danh sách con. Vui lòng thử lại."));
    }
  }, [parentId]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- chỉ đặt state sau khi API trả về
    void load();
  }, [load]);

  useEffect(() => {
    fetchClasses().catch(() => setClassesFailed(true));
  }, [fetchClasses]);

  const classText = (studentId: string) => {
    if (classesLoaded) return classNamesOf(classes, studentId);
    return classesFailed ? "Chưa tải được lớp" : "Đang tải lớp...";
  };

  /** Danh sách tài khoản đang mở phải biết con mới, để đếm đúng số phụ huynh của học sinh. */
  const apply = (next: LinkedChild[]) => {
    setChildren(next);
    const childrenIds = next.filter((c) => c.linkSource === "admin").map((c) => c._id);
    useUsersStore.setState((s) => ({
      people: {
        ...s.people,
        parent: s.people.parent?.map((u) => (u._id === parentId ? { ...u, childrenIds } : u)),
      },
    }));
  };

  const run = async (action: () => Promise<LinkedChild[]>, done: (next: LinkedChild[]) => string, fallback: string) => {
    setBusy(true);
    setMessage(null);
    try {
      const next = await action();
      apply(next);
      setMessage({ kind: "ok", text: done(next) });
      search.current?.focus();
      return true;
    } catch (error) {
      setMessage({ kind: "error", text: errorText(error, fallback) });
      return false;
    } finally {
      setBusy(false);
      setConfirming(null);
    }
  };

  const add = (student: StudentBrief) =>
    run(
      () => linkChild(parentId, student._id),
      () => `Đã liên kết ${student.name}. Phụ huynh đã nhận thông báo.`,
      `Chưa liên kết được ${student.name}. Vui lòng thử lại.`,
    );

  const remove = (child: LinkedChild) =>
    run(
      () => unlinkChild(parentId, child._id),
      (next) =>
        next.some((c) => c._id === child._id)
          ? `Đã bỏ phần gán của admin. ${child.name} vẫn liên kết theo email.`
          : `Đã bỏ liên kết ${child.name}.`,
      `Chưa bỏ được liên kết ${child.name}. Vui lòng thử lại.`,
    );

  if (loadError) {
    return (
      <Frame>
        <div role="alert" className="text-sm text-red-700">
          <p>{loadError}</p>
          <Button variant="outline" className="mt-2 min-h-10" onClick={() => void load()}>
            Thử lại
          </Button>
        </div>
      </Frame>
    );
  }
  if (!children) {
    return (
      <Frame>
        <p role="status" className="text-sm text-gray-600">
          Đang tải danh sách con...
        </p>
      </Frame>
    );
  }

  const isFull = children.filter((c) => c.linkSource === "admin").length >= MAX_CHILDREN_PER_PARENT;

  return (
    <Frame count={children.length}>
      <ul className="divide-y divide-gray-200 rounded-xl border border-gray-200">
        {children.length === 0 && (
          <li className="p-4 text-center text-sm text-gray-600">Chưa liên kết học sinh nào.</li>
        )}
        {children.map((child) => {
          const byAdmin = child.linkSource === "admin";
          return (
            <li key={child._id} className="flex flex-wrap items-center gap-2.5 px-3.5 py-3 text-sm">
              <ChildAvatar name={child.name} avatarUrl={child.avatarUrl} />
              <div className="min-w-0 flex-1 basis-36">
                <p className="text-gray-900">
                  <strong>{child.name}</strong>
                  {child.studentCode && ` · ${child.studentCode}`}
                </p>
                <p className="text-gray-600">
                  {classText(child._id)}
                  {child.archivedAt && " · đã lưu trữ"}
                </p>
              </div>
              <div className="ml-auto flex items-center gap-2">
                <span
                  className={cn(
                    "whitespace-nowrap rounded-md px-2 py-0.5 text-xs font-bold",
                    byAdmin ? "bg-green-100 text-green-800" : "bg-gray-200 text-gray-700",
                  )}
                >
                  {byAdmin ? "Admin gán" : "Theo email"}
                </span>
                {byAdmin && confirming !== child._id && (
                  <Button
                    variant="outline"
                    className="min-h-10"
                    aria-label={`Bỏ liên kết ${child.name}`}
                    disabled={busy}
                    onClick={() => {
                      setMessage(null);
                      setConfirming(child._id);
                    }}
                  >
                    Bỏ
                  </Button>
                )}
              </div>
              {confirming === child._id && (
                <div className="flex basis-full flex-wrap items-center justify-end gap-2">
                  <p className="flex-1 basis-52 text-gray-700">
                    {isLinkedByEmail(parent, child)
                      ? "Học sinh này còn khớp ô Email con, phụ huynh vẫn xem được."
                      : "Phụ huynh sẽ không xem được thông tin của học sinh này nữa."}
                  </p>
                  <Button
                    autoFocus
                    variant="outline"
                    className="min-h-10"
                    disabled={busy}
                    onClick={() => setConfirming(null)}
                  >
                    Giữ lại
                  </Button>
                  <Button
                    variant="destructive"
                    className="min-h-10"
                    disabled={busy}
                    onClick={() => void remove(child)}
                  >
                    Bỏ liên kết
                  </Button>
                </div>
              )}
            </li>
          );
        })}
      </ul>
      <p className="text-sm text-gray-600">
        Con liên kết theo email: đổi ở ô &quot;Email con&quot; khi sửa hồ sơ phụ huynh.
      </p>

      <div role={message?.kind === "error" ? "alert" : "status"}>
        {message && (
          <p
            className={cn(
              "rounded-lg px-3.5 py-2.5 text-sm",
              message.kind === "ok" ? "bg-green-50 text-green-800" : "bg-red-50 text-red-700",
            )}
          >
            {message.text}
          </p>
        )}
      </div>

      {isFull ? (
        <p className="text-sm text-gray-700">
          Phụ huynh đã được gán đủ {MAX_CHILDREN_PER_PARENT} học sinh. Bỏ bớt trước khi thêm.
        </p>
      ) : (
        <AddChild
          parentId={parentId}
          linkedIds={children.map((c) => c._id)}
          classText={classText}
          busy={busy}
          inputRef={search}
          onAdd={add}
        />
      )}
    </Frame>
  );
}

function Frame({ count, children }: { count?: number; children: React.ReactNode }) {
  return (
    <section aria-labelledby="parent-children-title" className="space-y-3 rounded-xl border border-gray-200 p-4">
      <h4 id="parent-children-title" className="font-semibold text-gray-900">
        Con đã liên kết{count !== undefined && ` (${count})`}
      </h4>
      {children}
    </section>
  );
}
