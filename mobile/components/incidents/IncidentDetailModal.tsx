import {
  View,
  Text,
  ScrollView,
  TouchableOpacity,
  Modal,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { Ionicons } from "@expo/vector-icons";
import {
  getIncidentTypeLabel,
  getIncidentStatusLabel,
  getIncidentStatusColor,
} from "@/lib/stores";
import type { Incident } from "@/lib/stores";
import { formatDateTimeVN } from "@/lib/format/date";
import { resolverName } from "@/lib/incidents/resolved";
import { getIncidentTypeIcon } from "@/lib/incidents/types";
import { colors } from "@/lib/theme/colors";
import { styles } from "./detail-styles";

export function IncidentDetailModal({
  incident,
  visible,
  onClose,
}: {
  incident: Incident | null;
  visible: boolean;
  onClose: () => void;
}) {
  if (!incident) return null;

  const statusColors = getIncidentStatusColor(incident.status);

  return (
    <Modal
      visible={visible}
      animationType="slide"
      presentationStyle="pageSheet"
      onRequestClose={onClose}
    >
      <SafeAreaView style={styles.modalContainer}>
        <View style={styles.modalHeader}>
          <TouchableOpacity
            onPress={onClose}
            style={styles.closeBtn}
            accessibilityRole="button"
            accessibilityLabel="Đóng"
          >
            <Ionicons name="close" size={24} color={colors.muted} />
          </TouchableOpacity>
          <Text style={styles.modalTitle}>Chi tiết sự cố</Text>
          <View style={{ width: 40 }} />
        </View>

        <ScrollView
          style={styles.modalContent}
          contentContainerStyle={styles.modalContentInner}
          showsVerticalScrollIndicator={false}
        >
          {/* Status Badge */}
          <View style={styles.detailStatusSection}>
            <View
              style={[
                styles.detailStatusBadge,
                { backgroundColor: statusColors.bg },
              ]}
            >
              <Ionicons name="flag" size={16} color={statusColors.text} />
              <Text
                style={[
                  styles.detailStatusText,
                  { color: statusColors.text },
                ]}
              >
                {getIncidentStatusLabel(incident.status)}
              </Text>
            </View>
          </View>

          {/* Type & Date */}
          <View style={styles.detailInfoCard}>
            <View style={styles.detailInfoRow}>
              <View style={styles.detailInfoIcon}>
                <Ionicons
                  name={getIncidentTypeIcon(incident.type)}
                  size={20}
                  color={colors.brandDark}
                />
              </View>
              <View style={styles.detailInfoContent}>
                <Text style={styles.detailInfoLabel}>Loại sự cố</Text>
                <Text style={styles.detailInfoValue}>
                  {getIncidentTypeLabel(incident.type)}
                </Text>
              </View>
            </View>

            <View style={styles.detailDivider} />

            <View style={styles.detailInfoRow}>
              <View style={styles.detailInfoIcon}>
                <Ionicons name="calendar" size={20} color={colors.green} />
              </View>
              <View style={styles.detailInfoContent}>
                <Text style={styles.detailInfoLabel}>Thời gian báo cáo</Text>
                <Text style={styles.detailInfoValue}>
                  {formatDateTimeVN(incident.createdAt)}
                </Text>
              </View>
            </View>

            <View style={styles.detailDivider} />

            <View style={styles.detailInfoRow}>
              <View style={styles.detailInfoIcon}>
                <Ionicons
                  name={
                    incident.platform === "mobile"
                      ? "phone-portrait"
                      : "desktop"
                  }
                  size={20}
                  color={colors.amber}
                />
              </View>
              <View style={styles.detailInfoContent}>
                <Text style={styles.detailInfoLabel}>Nền tảng</Text>
                <Text style={styles.detailInfoValue}>
                  {incident.platform === "mobile" ? "Di động" : "Web"}
                </Text>
              </View>
            </View>
          </View>

          {/* Description */}
          <View style={styles.detailSection}>
            <Text style={styles.detailSectionTitle}>Mô tả sự cố</Text>
            <View style={styles.detailDescriptionCard}>
              <Text style={styles.detailDescription}>
                {incident.description}
              </Text>
            </View>
          </View>

          {/* Admin Note */}
          {incident.adminNote && (
            <View style={styles.detailSection}>
              <Text style={styles.detailSectionTitle}>
                Phản hồi từ quản trị
              </Text>
              <View style={styles.adminNoteCard}>
                <Ionicons name="chatbubble" size={16} color={colors.brandDark} />
                <Text style={styles.adminNoteContent}>
                  {incident.adminNote}
                </Text>
              </View>
            </View>
          )}

          {/* Resolved info */}
          {incident.resolvedAt && (
            <View style={styles.detailSection}>
              <Text style={styles.detailSectionTitle}>
                Thông tin giải quyết
              </Text>
              <View style={styles.resolvedCard}>
                <Ionicons
                  name="checkmark-circle"
                  size={20}
                  color={colors.green}
                />
                <View style={styles.resolvedContent}>
                  <Text style={styles.resolvedText}>
                    Đã giải quyết vào {formatDateTimeVN(incident.resolvedAt)}
                  </Text>
                  {resolverName(incident.resolvedBy) && (
                    <Text style={styles.resolvedBy}>
                      bởi {resolverName(incident.resolvedBy)}
                    </Text>
                  )}
                </View>
              </View>
            </View>
          )}
        </ScrollView>
      </SafeAreaView>
    </Modal>
  );
}
