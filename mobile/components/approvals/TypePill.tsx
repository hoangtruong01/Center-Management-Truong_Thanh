import { Pill } from "@/components/assignments/ui";
import { closedText, isClosed, typeText, TYPE_LABEL, type RequestItem } from "@/lib/approvals/requests";
import type { Tone } from "@/lib/theme/colors";

const TONE: Record<RequestItem["type"], Tone> = { contact: "gray", password_reset: "amber", register: "green", leave_request: "violet" };

/** On a card: the type, or how it ended. On the request itself (`full`): type and topic. */
export function TypePill({ request, full }: { request: RequestItem; full?: boolean }) {
  if (!full && isClosed(request)) return <Pill pill={{ label: closedText(request), tone: "gray" }} />;
  return <Pill pill={{ label: full ? typeText(request) : TYPE_LABEL[request.type], tone: TONE[request.type] }} />;
}
