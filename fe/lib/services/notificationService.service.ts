import api from "../api"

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
};