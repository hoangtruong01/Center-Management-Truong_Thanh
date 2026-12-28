import { create } from "zustand";

/**
 * What is said when something is finished: a small bar for everyday work, a
 * full screen for handing in homework and for fees the server has received.
 * Drawn by components/ui/DoneLayer at the root of the app, so it stays when
 * the screen that asked for it closes. Never for work kept on the phone only.
 */
export interface DoneAction {
  label: string;
  onPress?: () => void;
}

export interface Celebration {
  title: string;
  text?: string;
  /** Closes when none is given. */
  actions?: DoneAction[];
  /** Late work: no confetti. */
  quiet?: boolean;
}

interface DoneState {
  bar: { id: number; text: string } | null;
  /** The first one is on screen; two fees can be confirmed together. */
  screens: (Celebration & { id: number })[];
}

export const useDoneStore = create<DoneState>(() => ({ bar: null, screens: [] }));

let ids = 0;
let timer: ReturnType<typeof setTimeout> | undefined;
/** Long enough to read: at least 2.8 seconds. */
const timeFor = (text: string) => Math.max(2800, text.length * 75);

/** Small bar with a tick. */
export function showDone(text: string) {
  clearTimeout(timer);
  const id = ++ids;
  useDoneStore.setState({ bar: { id, text } });
  timer = setTimeout(() => {
    if (useDoneStore.getState().bar?.id === id) useDoneStore.setState({ bar: null });
  }, timeFor(text));
}

export function celebrate(what: Celebration): number {
  const id = ++ids;
  useDoneStore.setState((s) => ({ screens: [...s.screens, { ...what, id }] }));
  return id;
}

/** E.g. "Bài tiếp theo", known a moment later. Nothing when it was closed meanwhile. */
export const addAction = (id: number, action: DoneAction) =>
  useDoneStore.setState((s) => ({
    screens: s.screens.map((x) => (x.id === id ? { ...x, actions: [...(x.actions ?? []), action] } : x)),
  }));

export const closeCelebration = (id: number) =>
  useDoneStore.setState((s) => ({ screens: s.screens.filter((x) => x.id !== id) }));
