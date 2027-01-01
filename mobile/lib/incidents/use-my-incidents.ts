import { useEffect, useState } from "react";
import { Alert } from "react-native";
import { friendlyError } from "@/lib/errors";
import { useIncidentsStore } from "@/lib/stores";
import type { Incident, IncidentStatus, IncidentType } from "@/lib/stores";

/** The user's own incidents. They are fetched each time `visible` turns on. */
export function useMyIncidents(visible: boolean) {
  const {
    myIncidents,
    selectedIncident,
    isLoading,
    fetchMyIncidents,
    createIncident,
    setSelectedIncident,
  } = useIncidentsStore();

  const [showReportModal, setShowReportModal] = useState(false);
  const [showDetailModal, setShowDetailModal] = useState(false);
  const [activeFilter, setActiveFilter] = useState<"all" | IncidentStatus>(
    "all",
  );

  useEffect(() => {
    if (visible) {
      fetchMyIncidents();
    }
  }, [visible, fetchMyIncidents]);

  const handleReportSubmit = async (
    type: IncidentType,
    description: string,
  ) => {
    try {
      // BE tells the admins by itself
      await createIncident({ type, description, platform: "mobile" });
      setShowReportModal(false);
      Alert.alert(
        "Thành công",
        "Báo cáo sự cố của bạn đã được gửi. Chúng tôi sẽ xem xét và phản hồi sớm nhất.",
      );
      return true;
    } catch (err) {
      Alert.alert(
        "Lỗi",
        friendlyError(err, "Không thể gửi báo cáo. Vui lòng thử lại."),
      );
      return false;
    }
  };

  const handleIncidentPress = (incident: Incident) => {
    setSelectedIncident(incident);
    setShowDetailModal(true);
  };

  const filteredIncidents =
    activeFilter === "all"
      ? myIncidents
      : myIncidents.filter((i) => i.status === activeFilter);

  const stats = {
    total: myIncidents.length,
    pending: myIncidents.filter((i) => i.status === "pending").length,
    inProgress: myIncidents.filter((i) => i.status === "in_progress").length,
    resolved: myIncidents.filter((i) => i.status === "resolved").length,
  };

  const filters = [
    { key: "all" as const, label: "Tất cả", count: stats.total },
    { key: "pending" as const, label: "Chờ xử lý", count: stats.pending },
    {
      key: "in_progress" as const,
      label: "Đang xử lý",
      count: stats.inProgress,
    },
    {
      key: "resolved" as const,
      label: "Đã giải quyết",
      count: stats.resolved,
    },
  ];

  return {
    filteredIncidents,
    selectedIncident,
    isLoading,
    stats,
    filters,
    activeFilter,
    setActiveFilter,
    refresh: fetchMyIncidents,
    showReportModal,
    setShowReportModal,
    handleReportSubmit,
    showDetailModal,
    handleIncidentPress,
    closeDetail: () => {
      setShowDetailModal(false);
      setSelectedIncident(null);
    },
  };
}
