/**
 * Sự kiện thông báo thời gian thực, phát qua socket.io mặc định (dùng chung kết nối
 * với ChatGateway, xác thực bằng access token lúc kết nối).
 *
 * - Thông báo riêng: gửi tới room `user_<userId>`.
 * - Thông báo chung (userId rỗng): gửi tới room AUTHENTICATED_ROOM, chỉ gồm socket
 *   đã xác thực xong.
 */
export const NOTIFICATION_NEW_EVENT = 'notification:new';

/** Room chứa mọi socket đã xác thực (join trong ChatGateway.handleConnection). */
export const AUTHENTICATED_ROOM = 'authenticated';

export const userRoom = (userId: string) => `user_${userId}`;

export interface NotificationRealtimePayload {
  _id: string;
  title: string;
  body: string;
  type?: string;
  /** null = thông báo chung. */
  userId: string | null;
  studentId?: string;
  /** Màn hình app mở khi bấm vào, vd "/assignments/<id>". */
  link?: string;
  /** Chỉ có ở thông báo từ trung tâm (type 'announcement'). */
  announcementId?: string;
  read: boolean;
  createdAt: string;
}
