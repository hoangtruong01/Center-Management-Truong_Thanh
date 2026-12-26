import api from "../api"
import { logError } from "@/lib/log";

export const notificationService = {
    delete: async (id: string) => {
        try {
            const response = await api.delete(`/notifications/${id}`);
            return response.data;
        } catch (error) {
            logError("Lỗi xóa thông báo:", error);
            throw error;
        }
    },
    deleteAll: async () => {
        try {
            const response = await api.delete("/notifications");
            return response.data;
        } catch (error) {
            logError("Lỗi xóa tất cả thông báo:", error);
            throw error;
        }
    },
};