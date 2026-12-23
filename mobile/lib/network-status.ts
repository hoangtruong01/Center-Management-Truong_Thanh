import axios from "axios";
import { create } from "zustand";
import { API_BASE_URL } from "./config";

/**
 * "Can we reach the server?" — without a native package (NetInfo is not in
 * the dependencies): driven by the API itself. A request that fails without
 * a response triggers a quick probe; only if the probe fails too is the app
 * shown as offline (one slow request must not flash the banner). Any later
 * successful request, or a successful probe, clears it.
 *
 * This also covers "the phone has internet but the server is down", which
 * NetInfo would not see.
 */

interface NetworkStatusState {
  offline: boolean;
  checking: boolean;
}

export const useNetworkStatus = create<NetworkStatusState>(() => ({
  offline: false,
  checking: false,
}));

const PROBE_TIMEOUT_MS = 8000;
let probing: Promise<boolean> | null = null;

/** True when the server answered (any HTTP status). */
export const probeServer = (): Promise<boolean> => {
  if (!probing) {
    useNetworkStatus.setState({ checking: true });
    probing = axios
      .get(`${API_BASE_URL}/`, {
        timeout: PROBE_TIMEOUT_MS,
        validateStatus: () => true,
      })
      .then(() => true)
      .catch(() => false)
      .then((reachable) => {
        useNetworkStatus.setState({ offline: !reachable, checking: false });
        return reachable;
      })
      .finally(() => {
        probing = null;
      });
  }
  return probing;
};

export const reportNetworkFailure = () => {
  probeServer();
};

export const reportNetworkSuccess = () => {
  if (useNetworkStatus.getState().offline) {
    useNetworkStatus.setState({ offline: false });
  }
};
