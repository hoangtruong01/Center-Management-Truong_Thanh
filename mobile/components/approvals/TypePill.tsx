import { Pill } from "@/components/assignments/ui";
import { closedText, isClosed, typeText, TYPE_LABEL, type RequestItem } from "@/lib/approvals/requests";

const GREY = { background: "#E8ECF1", color: "#3A4654" };
const COLORS = {
  contact: GREY,
  password_reset: { background: "#FDEECB", color: "#7A4700" },
  register: { background: "#DCF5E5", color: "#0B5F30" },
};

/** On a card: the type, or how it ended. On the request itself (`full`): type and topic. */
export function TypePill({ request, full }: { request: RequestItem; full?: boolean }) {
  if (!full && isClosed(request)) return <Pill pill={{ label: closedText(request), ...GREY }} />;
  return <Pill pill={{ label: full ? typeText(request) : TYPE_LABEL[request.type], ...COLORS[request.type] }} />;
}
