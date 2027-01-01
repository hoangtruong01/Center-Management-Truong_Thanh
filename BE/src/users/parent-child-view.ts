import { learningStatusOf } from './learning-status';
import type { LearningStatus } from './schemas/user.schema';

/**
 * Thông tin con mà phụ huynh nhận được (GET /users/parent/:id/children, GET /users/child-by-email).
 * Đúng các trường web (parent-dashboard-store) và mobile (children-store) đang đọc.
 * Không có SĐT/tên phụ huynh, học bổng, ghi chú nội bộ.
 */
export interface ParentChildView {
  _id: string;
  name: string;
  email?: string;
  phone?: string;
  studentCode?: string;
  dateOfBirth?: Date;
  avatarUrl?: string;
  status?: string;
  branchId?: string;
  /** 'admin': admin gán (childrenIds); 'email': khớp childEmail. Có cả hai thì là 'admin'. */
  linkSource?: ChildLinkSource;
  /** Con đã lưu trữ: PH vẫn xem được lịch sử. */
  archivedAt?: Date;
  /** ACC-06. Lý do và ghi chú của trạng thái là nội bộ. */
  learningStatus: LearningStatus;
  learningStatusAt: Date | null;
  expectedReturnAt: Date | null;
}

export type ChildLinkSource = 'admin' | 'email';

type ChildLike = {
  _id?: unknown;
  name?: string;
  email?: string;
  phone?: string;
  studentCode?: string;
  dateOfBirth?: Date;
  avatarUrl?: string;
  status?: string;
  branchId?: unknown;
  linkSource?: ChildLinkSource;
  archivedAt?: Date | null;
  learningStatus?: LearningStatus;
  learningStatusAt?: Date;
  expectedReturnAt?: Date;
  toObject?: () => unknown;
};

export function toParentChildView(child: ChildLike): ParentChildView {
  const c = (
    typeof child.toObject === 'function' ? child.toObject() : child
  ) as ChildLike;
  const view: ParentChildView = {
    _id: String(c._id),
    name: c.name ?? '',
    ...learningStatusOf(c),
  };
  if (c.email) view.email = c.email;
  if (c.phone) view.phone = c.phone;
  if (c.studentCode) view.studentCode = c.studentCode;
  if (c.dateOfBirth) view.dateOfBirth = c.dateOfBirth;
  if (c.avatarUrl) view.avatarUrl = c.avatarUrl;
  if (c.status) view.status = c.status;
  if (c.branchId) view.branchId = String(c.branchId);
  if (c.linkSource) view.linkSource = c.linkSource;
  if (c.archivedAt) view.archivedAt = c.archivedAt;
  return view;
}
