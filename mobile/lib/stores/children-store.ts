import { create } from "zustand";
import axios from "axios";
import AsyncStorage from "@react-native-async-storage/async-storage";
import api, { getAuthData } from "@/lib/api";
import { pickChild } from "@/lib/children/select-child";
import type { LearningFields } from "@/lib/learning/status";

// Only an id (not personal data) is stored, keyed by the parent account.
const selectedChildKey = (parentId: string) => `selected-child:${parentId}`;

/**
 * A parent's child as GET /users/parent/:id/children returns it to a parent
 * (parent-child-view.ts: _id, name, email?, phone?, studentCode?, dateOfBirth?,
 * avatarUrl?, status?, branchId?, archivedAt?). No fullName on the server.
 */
export interface ChildInfo extends LearningFields {
  _id: string;
  name: string;
  email?: string;
  avatarUrl?: string;
  studentCode?: string;
  /** set when the center archived the child: history only */
  archivedAt?: string;
}

interface ChildrenState {
  children: ChildInfo[];
  selectedChild: ChildInfo | null;
  isLoading: boolean;
  /** last fetch failed (network or server error, not 401) */
  loadFailed: boolean;
  /** parent whose children are loaded; used to remember the selected child */
  parentId: string | null;
  /** selected child missing from the last list (unlinked); shown once by useChildAccess */
  unlinkedName: string | null;

  fetchChildren: (parentId: string) => Promise<void>;
  setSelectedChild: (child: ChildInfo) => void;
  reset: () => void;
}

export const useChildrenStore = create<ChildrenState>((set, get) => ({
  children: [],
  selectedChild: null,
  isLoading: false,
  loadFailed: false,
  parentId: null,
  unlinkedName: null,

  fetchChildren: async (parentId: string) => {
    if (!parentId || get().isLoading) return;

    // Avoid making protected requests before auth token is ready.
    const authData = await getAuthData();
    if (!authData?.state?.accessToken) {
      set({ children: [], selectedChild: null, isLoading: false });
      return;
    }

    set({ isLoading: true, loadFailed: false });
    try {
      const response = await api.get(`/users/parent/${parentId}/children`);
      const childrenData: ChildInfo[] = Array.isArray(response.data)
        ? response.data.map((c: any) => ({
            _id: c._id,
            name: c.name || "Học sinh",
            email: c.email,
            avatarUrl: c.avatarUrl,
            studentCode: c.studentCode,
            archivedAt: c.archivedAt ?? undefined,
            learningStatus: c.learningStatus,
            learningStatusAt: c.learningStatusAt,
            expectedReturnAt: c.expectedReturnAt,
          }))
          // Active children first
          .sort((a: ChildInfo, b: ChildInfo) => Number(!!a.archivedAt) - Number(!!b.archivedAt))
        : [];

      // Nếu API trả về mảng rỗng, thử fallback với childEmail
      if (childrenData.length === 0) {
        // Sẽ được xử lý bởi component gọi
      }

      // Always take the fresh object from the API, and clear the selection
      // when the parent no longer has any linked child (never keep showing an
      // unlinked child).
      const remembered = await AsyncStorage.getItem(selectedChildKey(parentId));
      const current = get().selectedChild;
      const unlinked = !!current && !childrenData.some((c) => c._id === current._id);

      set({
        children: childrenData,
        selectedChild: pickChild(childrenData, current?._id, remembered),
        parentId,
        ...(unlinked ? { unlinkedName: current.name } : {}),
      });
    } catch (error) {
      const status = axios.isAxiosError(error)
        ? error.response?.status
        : undefined;

      if (status === 401) {
        // Session may be expired; keep app stable and avoid noisy stack logs.
        set({ children: [], selectedChild: null });
        console.warn("[CHILDREN] Unauthorized while fetching children (401)");
      } else {
        set({ loadFailed: true });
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
    set({
      children: [],
      selectedChild: null,
      isLoading: false,
      loadFailed: false,
      parentId: null,
      unlinkedName: null,
    });
  },
}));
