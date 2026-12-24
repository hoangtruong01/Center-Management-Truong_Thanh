import api from "../api";

/**
 * Notifications are created by the server (attendance ?notify=1, incidents,
 * payments, sessions…): the app never POSTs /notifications itself, because
 * that text would show on the lock screen. Only deletion is left here.
 */
export const notificationService = {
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
  // Attendance notifications are sent by the server (POST /attendance… ?notify=1,
  // BE f8ebcff): the app must not send its own.
};
