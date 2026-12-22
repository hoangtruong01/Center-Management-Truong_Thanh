import { create } from "zustand";
import axios from "axios";
import AsyncStorage from "@react-native-async-storage/async-storage";
import api, { getAuthData } from "@/lib/api";

// Only an id (not personal data) is stored, keyed by the parent account.
const selectedChildKey = (parentId: string) => `selected-child:${parentId}`;

export interface ChildInfo {
  _id: string;
  name: string;
  fullName?: string;
  email: string;
  avatarUrl?: string;
  studentCode?: string;
}

interface ChildrenState {
  children: ChildInfo[];
  selectedChild: ChildInfo | null;
  isLoading: boolean;
  /** parent whose children are loaded; used to remember the selected child */
  parentId: string | null;

  fetchChildren: (parentId: string) => Promise<void>;
  setSelectedChild: (child: ChildInfo) => void;
  reset: () => void;
}

export const useChildrenStore = create<ChildrenState>((set, get) => ({
  children: [],
  selectedChild: null,
  isLoading: false,
  parentId: null,

  fetchChildren: async (parentId: string) => {
    if (!parentId || get().isLoading) return;

    // Avoid making protected requests before auth token is ready.
    const authData = await getAuthData();
    if (!authData?.state?.accessToken) {
      set({ children: [], selectedChild: null, isLoading: false });
      return;
    }

    set({ isLoading: true });
    try {
      const response = await api.get(`/users/parent/${parentId}/children`);
      const childrenData: ChildInfo[] = Array.isArray(response.data)
        ? response.data.map((c: any) => ({
            _id: c._id,
            name: c.fullName || c.name || "Học sinh",
            fullName: c.fullName,
            email: c.email,
            avatarUrl: c.avatarUrl,
            studentCode: c.studentCode,
          }))
        : [];

      // Nếu API trả về mảng rỗng, thử fallback với childEmail
      if (childrenData.length === 0) {
        // Sẽ được xử lý bởi component gọi
      }

      // Pick, in order: the child already selected in this session, the child
      // remembered from the last session, then the first child. Always take the
      // fresh object from the API, and clear the selection when the parent no
      // longer has any linked child (never keep showing an unlinked child).
      const currentId =
        get().selectedChild?._id ??
        (await AsyncStorage.getItem(selectedChildKey(parentId)));
      const nextSelected =
        childrenData.find((c) => c._id === currentId) ??
        childrenData[0] ??
        null;

      set({ children: childrenData, selectedChild: nextSelected, parentId });
    } catch (error) {
      const status = axios.isAxiosError(error)
        ? error.response?.status
        : undefined;

      if (status === 401) {
        // Session may be expired; keep app stable and avoid noisy stack logs.
        set({ children: [], selectedChild: null });
        console.warn("[CHILDREN] Unauthorized while fetching children (401)");
      } else {
        console.error("[CHILDREN] Error fetching children:", error);
      }
    } finally {
      set({ isLoading: false });
    }
  },

  setSelectedChild: (child: ChildInfo) => {
    set({ selectedChild: child });
    // Remember the choice for the next app launch (per parent account)
    const { parentId } = get();
    if (parentId) {
      AsyncStorage.setItem(selectedChildKey(parentId), child._id).catch(() => {});
    }
  },

  reset: () => {
    set({ children: [], selectedChild: null, isLoading: false, parentId: null });
  },
}));
