import { create } from "zustand";
import { errorCode } from "@/lib/errors";
import { maintenanceOf, OPEN, type Gate } from "./app-config";

/** 503 code of every API closed to people who are not admins (PLT-20). */
export const MAINTENANCE = "MAINTENANCE";

/** A server that does not answer, or answers 503 without this code, is not under maintenance. */
export const isMaintenanceError = (error: any): boolean =>
  error?.response?.status === 503 && errorCode(error) === MAINTENANCE;

interface GateState {
  gate: Gate;
  /** "Đăng nhập quản trị" was tapped: the login screen shows although it is maintenance. */
  adminSignIn: boolean;
  /** Changes with every answer, so an older check still on its way is left out. */
  turn: number;
}

export const useGate = create<GateState>(() => ({ gate: OPEN, adminSignIn: false, turn: 0 }));

export const setGate = (gate: Gate) =>
  useGate.setState((s) => ({ gate, turn: s.turn + 1, adminSignIn: s.adminSignIn && gate.kind === "maintenance" }));

/** From a refused request, the chat connection or the admin's own screen. An update asked for stays on top. */
export const reportMaintenance = (info: unknown) => {
  if (useGate.getState().gate.kind !== "update") setGate(maintenanceOf(info));
};

export const maintenanceOver = () => {
  if (useGate.getState().gate.kind === "maintenance") setGate(OPEN);
};

export const openAdminSignIn = () => useGate.setState({ adminSignIn: true });
export const closeAdminSignIn = () => useGate.setState({ adminSignIn: false });

/** Resolves once the system is open again; at once when it is. */
export const whenOpen = (): Promise<void> =>
  new Promise((resolve) => {
    if (useGate.getState().gate.kind !== "maintenance") return resolve();
    const stop = useGate.subscribe(({ gate }) => {
      if (gate.kind === "maintenance") return;
      stop();
      resolve();
    });
  });
