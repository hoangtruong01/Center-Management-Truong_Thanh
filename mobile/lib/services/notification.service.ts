import api from "../api";

type NotificationType = "info" | "success" | "warning" | "error";

/**
 * POST /notifications without a userId creates a notification for every
 * user, so the app must always name the recipient.
 */
export interface SendNotificationParams {
  userId: string;
  title: string;
  body: string;
  type?: NotificationType;
}

export interface NotifyAdminParams {
  title: string;
  body: string;
  type?: NotificationType;
}

export const notificationService = {
  send: async (params: SendNotificationParams) => {
    if (!params.userId) {
      throw new Error("Thiếu người nhận thông báo");
    }
    try {
      const response = await api.post("/notifications", params);
      return response.data;
    } catch (error) {
      console.error("Lỗi thông báo:", error);
      throw error;
    }
  },
  notifyAdmin: async (params: NotifyAdminParams) => {
    try {
      const response = await api.post("/notifications/notify-admin", params);
      return response.data;
    } catch (error) {
      console.error("Lỗi thông báo Admin:", error);
      throw error;
    }
  },
  delete: async (id: string) => {
    try {
      const response = await api.delete(`/notifications/${id}`);
      return response.data;
    } catch (error) {
      console.error("Lỗi xóa thông báo:", error);
      throw error;
    }
  },
  deleteAll: async () => {
    try {
      const response = await api.delete("/notifications");
      return response.data;
    } catch (error) {
      console.error("Lỗi xóa tất cả thông báo:", error);
      throw error;
    }
  },
  notifyMakeUpClass: async (dto: {
    classId: string;
    className: string;
    subject: string;
    date: string;
    startTime: string;
    endTime: string;
    room?: string;
  }) => {
    try {
      const response = await api.post("/notifications/notify-makeup", dto);
      return response.data;
    } catch (error) {
      console.error("Lỗi thông báo học bù:", error);
      throw error;
    }
  },
  notifyAttendance: async (params: {
    studentId: string;
    studentName: string;
    status: string;
    className: string;
    date: string;
  }) => {
    const statusMap: any = {
      present: "có mặt",
      absent: "vắng mặt",
      late: "đi trễ",
      excused: "vắng có phép",
    };
    const statusText = statusMap[params.status] || params.status;

    return notificationService.send({
      userId: params.studentId,
      title: "Cập nhật điểm danh",
      body: `Học sinh ${params.studentName} đã được điểm danh ${statusText} lớp ${params.className} ngày ${params.date}`,
      type: params.status === "present" ? "success" : "warning",
    });
  },
};
