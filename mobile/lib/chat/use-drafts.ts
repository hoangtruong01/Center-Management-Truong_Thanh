import { useRef, useState } from "react";
import { validateChatText } from "@/lib/chat/send";
import type { SendResult } from "@/lib/chat/send";

interface Draft {
  text: string;
  sending: boolean;
  /** Why the last message to this person was not sent */
  error: string | null;
}

const EMPTY: Draft = { text: "", sending: false, error: null };

/**
 * What is typed in the chat box, kept per person: text meant for one is never
 * shown to, sent to or cleared for another, even when a reply of the server
 * comes after the chat was closed.
 */
export function useDrafts(send: (to: string, text: string) => Promise<SendResult>) {
  const [drafts, setDrafts] = useState<Record<string, Draft>>({});
  const inFlight = useRef(new Set<string>());

  const change = (to: string, part: Partial<Draft>) =>
    setDrafts((all) => ({ ...all, [to]: { ...(all[to] ?? EMPTY), ...part } }));

  return {
    draftOf: (to: string | undefined): Draft => (to && drafts[to]) || EMPTY,

    type: (to: string, text: string) => change(to, { text, error: null }),

    submit: async (to: string) => {
      if (inFlight.current.has(to)) return;
      const { text } = drafts[to] ?? EMPTY;
      const invalid = validateChatText(text);
      if (invalid) {
        change(to, { error: invalid });
        return;
      }
      inFlight.current.add(to);
      change(to, { sending: true, error: null });
      const result = await send(to, text);
      inFlight.current.delete(to);
      // A refused message keeps its text so it can be fixed and sent again
      change(to, result.ok ? EMPTY : { sending: false, error: result.error });
    },
  };
}
