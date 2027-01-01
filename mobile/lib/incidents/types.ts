import type { ComponentProps } from "react";
import type { Ionicons } from "@expo/vector-icons";
import { getIncidentTypeLabel } from "@/lib/stores/incidents-store";
import type { IncidentType } from "@/lib/stores/incidents-store";

type IconName = ComponentProps<typeof Ionicons>["name"];

/** Kinds of incident in the order of the report form */
const ICONS: [IncidentType, IconName][] = [
  ["bug_error", "bug"],
  ["ui_issue", "phone-portrait"],
  ["performance_issue", "speedometer"],
  ["login_issue", "log-in"],
  ["data_issue", "server"],
  ["payment_issue", "card"],
  ["feature_request", "bulb"],
  ["other", "ellipsis-horizontal"],
];

export const incidentTypeOptions = ICONS.map(([value, icon]) => ({
  value,
  icon,
  label: getIncidentTypeLabel(value),
}));

export const getIncidentTypeIcon = (type: IncidentType): IconName =>
  incidentTypeOptions.find((o) => o.value === type)?.icon || "alert-circle";
