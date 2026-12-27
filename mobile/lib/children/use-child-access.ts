import { useEffect } from "react";
import { Alert } from "react-native";
import api, { isMustChangePassword } from "@/lib/api";
import { useAuthStore } from "@/lib/stores/auth-store";
import { useChildrenStore } from "@/lib/stores/children-store";
import { isAboutChild } from "./select-child";

const EVERY_MS = 60 * 1000;

/**
 * Mounted once in the tabs. The center can unlink a child while the parent is
 * using the app: requests about that child are then refused (403 / 404).
 * Reload the children, which moves to another child, and say what happened.
 */
export function useChildAccess() {
  const parentId = useAuthStore((s) => (s.user?.role === "parent" ? s.user._id : undefined));
  const unlinkedName = useChildrenStore((s) => s.unlinkedName);

  useEffect(() => {
    if (!parentId) return;
    let last = 0;
    const handler = api.interceptors.response.use(undefined, (error) => {
      const status = error?.response?.status;
      const { selectedChild, fetchChildren } = useChildrenStore.getState();
      if (
        (status === 403 || status === 404) &&
        !isMustChangePassword(error) &&
        isAboutChild(error.config, selectedChild?._id) &&
        Date.now() - last > EVERY_MS
      ) {
        last = Date.now();
        void fetchChildren(parentId);
      }
      return Promise.reject(error);
    });
    return () => api.interceptors.response.eject(handler);
  }, [parentId]);

  useEffect(() => {
    if (!unlinkedName) return;
    const next = useChildrenStore.getState().selectedChild?.name;
    useChildrenStore.setState({ unlinkedName: null });
    Alert.alert(
      "Danh sách con đã thay đổi",
      `Tài khoản của bạn không còn liên kết với ${unlinkedName}.` +
        (next ? ` Ứng dụng đang hiển thị thông tin của ${next}.` : "") +
        " Nếu chưa đúng, vui lòng liên hệ trung tâm.",
    );
  }, [unlinkedName]);
}
