import AsyncStorage from "@react-native-async-storage/async-storage";
import { create } from "zustand";
import { createSavedCopies, type CopyKind } from "./saved-copies";

export const savedCopies = createSavedCopies(AsyncStorage);

/** number: showing a copy saved at that time · "missing": no copy · null: live data. */
type CopyState = number | "missing" | null;

const LIVE: Record<CopyKind, CopyState> = { schedule: null, fees: null, grades: null };

export const useSavedCopyStatus = create<Record<CopyKind, CopyState>>(() => ({ ...LIVE }));

export const setCopyState = (kind: CopyKind | null | undefined, value: CopyState) => {
  if (kind && useSavedCopyStatus.getState()[kind] !== value) {
    useSavedCopyStatus.setState({ [kind]: value });
  }
};

export const clearSavedCopies = () => {
  useSavedCopyStatus.setState({ ...LIVE });
  return savedCopies.clear();
};
