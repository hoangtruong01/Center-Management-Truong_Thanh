import { View, Text, TouchableOpacity } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import {
  getIncidentTypeLabel,
  getIncidentStatusLabel,
  getIncidentStatusColor,
} from "@/lib/stores";
import type { Incident } from "@/lib/stores";
import { formatDateTimeVN } from "@/lib/format/date";
import { getIncidentTypeIcon } from "@/lib/incidents/types";
import { colors } from "@/lib/theme/colors";
import { styles } from "./list-styles";

interface Props {
  incident: Incident;
  onPress: () => void;
}

export function IncidentCard({ incident, onPress }: Props) {
  const statusColors = getIncidentStatusColor(incident.status);

  return (
    <TouchableOpacity
      style={styles.incidentCard}
      onPress={onPress}
      activeOpacity={0.7}
    >
      <View style={styles.incidentCardHeader}>
        <View style={styles.incidentCardTitleRow}>
          <View
            style={[
              styles.incidentTypeIcon,
              { backgroundColor: statusColors.bg },
            ]}
          >
            <Ionicons
              name={getIncidentTypeIcon(incident.type)}
              size={18}
              color={statusColors.text}
            />
          </View>
          <View style={styles.incidentCardTitleInfo}>
            <Text style={styles.incidentCardTitle}>
              {getIncidentTypeLabel(incident.type)}
            </Text>
            <Text style={styles.incidentCardDate}>
              {formatDateTimeVN(incident.createdAt)}
            </Text>
          </View>
        </View>
        <View
          style={[
            styles.incidentStatusBadge,
            { backgroundColor: statusColors.bg },
          ]}
        >
          <Text
            style={[
              styles.incidentStatusText,
              { color: statusColors.text },
            ]}
          >
            {getIncidentStatusLabel(incident.status)}
          </Text>
        </View>
      </View>
      <Text
        style={styles.incidentCardDescription}
        numberOfLines={2}
      >
        {incident.description}
      </Text>
      {incident.adminNote && (
        <View style={styles.incidentAdminNote}>
          <Ionicons
            name="chatbubble"
            size={12}
            color={colors.brandDark}
          />
          <Text
            style={styles.incidentAdminNoteText}
            numberOfLines={1}
          >
            Phản hồi: {incident.adminNote}
          </Text>
        </View>
      )}
    </TouchableOpacity>
  );
}
