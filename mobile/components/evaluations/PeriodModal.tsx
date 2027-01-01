/** Create or edit an evaluation period. */
import { useEffect, useState } from "react";
import { ActivityIndicator, Alert, Modal, Platform, ScrollView, Text, TextInput, TouchableOpacity, View } from "react-native";
import DateTimePicker, { type DateTimePickerEvent } from "@react-native-community/datetimepicker";
import { Ionicons } from "@expo/vector-icons";
import { branchChoices, type BranchFlags } from "@/lib/branches/status";
import { periodBody } from "@/lib/feedback/periods";
import { formatDateVN } from "@/lib/format/date";
import { colors } from "@/lib/theme/colors";
import type { EvaluationPeriod } from "./admin-types";
import { styles } from "./admin-styles";

type PeriodBody = ReturnType<typeof periodBody>;

export function PeriodModal({
  visible,
  onClose,
  onSubmit,
  period,
  branches,
  isLoading,
}: {
  visible: boolean;
  onClose: () => void;
  onSubmit: (data: PeriodBody) => void;
  period?: EvaluationPeriod | null;
  branches: ({ _id: string; name: string } & BranchFlags)[];
  isLoading: boolean;
}) {
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [startDate, setStartDate] = useState(new Date());
  const [endDate, setEndDate] = useState(
    new Date(Date.now() + 7 * 24 * 60 * 60 * 1000),
  );
  const [selectedBranch, setSelectedBranch] = useState<string>("");
  const [showStartPicker, setShowStartPicker] = useState(false);
  const [showEndPicker, setShowEndPicker] = useState(false);
  const [showBranchPicker, setShowBranchPicker] = useState(false);

  const periodBranch =
    (typeof period?.branchId === "object" ? period.branchId?._id : period?.branchId) || "";

  useEffect(() => {
    if (period) {
      setName(period.name);
      setDescription(period.description || "");
      setStartDate(new Date(period.startDate));
      setEndDate(new Date(period.endDate));
      setSelectedBranch(periodBranch);
    } else {
      setName("");
      setDescription("");
      setStartDate(new Date());
      setEndDate(new Date(Date.now() + 7 * 24 * 60 * 60 * 1000));
      setSelectedBranch("");
    }
  }, [period, visible]);

  const handleSubmit = () => {
    if (!name.trim()) {
      Alert.alert("Lỗi", "Vui lòng nhập tên kỳ đánh giá");
      return;
    }
    if (endDate <= startDate) {
      Alert.alert("Lỗi", "Ngày kết thúc phải sau ngày bắt đầu");
      return;
    }
    // Edit: an emptied description is sent as "" so it is really cleared.
    onSubmit(
      periodBody(
        { name, description, startDate, endDate, branchId: selectedBranch },
        !!period,
      ),
    );
  };

  const handleStartChange = (event: DateTimePickerEvent, date?: Date) => {
    setShowStartPicker(Platform.OS === "ios");
    if (date) setStartDate(date);
  };

  const handleEndChange = (event: DateTimePickerEvent, date?: Date) => {
    setShowEndPicker(Platform.OS === "ios");
    if (date) setEndDate(date);
  };

  const selectedBranchName =
    branches.find((b) => b._id === selectedBranch)?.name || "Tất cả cơ sở";

  return (
    <Modal visible={visible} animationType="slide" transparent>
      <View style={styles.modalOverlay}>
        <View style={styles.modalContainer}>
          <View style={styles.modalHeader}>
            <Text style={styles.modalTitle}>
              {period ? "Chỉnh sửa kỳ đánh giá" : "Tạo kỳ đánh giá mới"}
            </Text>
            <TouchableOpacity onPress={onClose} accessibilityRole="button" accessibilityLabel="Đóng">
              <Ionicons name="close" size={24} color={colors.muted} />
            </TouchableOpacity>
          </View>

          <ScrollView style={styles.modalForm}>
            <Text style={styles.label}>Tên kỳ đánh giá *</Text>
            <TextInput
              style={styles.input}
              placeholder="VD: Đánh giá giữa kỳ 1"
              value={name}
              onChangeText={setName}
              placeholderTextColor={colors.muted}
            />

            <Text style={styles.label}>Mô tả</Text>
            <TextInput
              style={[styles.input, styles.textArea]}
              placeholder="Mô tả kỳ đánh giá..."
              value={description}
              onChangeText={setDescription}
              multiline
              numberOfLines={3}
              placeholderTextColor={colors.muted}
            />

            <Text style={styles.label}>Cơ sở</Text>
            <TouchableOpacity
              style={styles.pickerButton}
              onPress={() => setShowBranchPicker(true)}
            >
              <Text style={styles.pickerButtonText}>{selectedBranchName}</Text>
              <Ionicons name="chevron-down" size={20} color={colors.muted} />
            </TouchableOpacity>

            <View style={styles.dateRow}>
              <View style={{ flex: 1 }}>
                <Text style={styles.label}>Ngày bắt đầu</Text>
                <TouchableOpacity
                  style={styles.dateButton}
                  onPress={() => setShowStartPicker(true)}
                >
                  <Ionicons name="calendar" size={18} color={colors.brandDark} />
                  <Text style={styles.dateButtonText}>
                    {formatDateVN(startDate.toISOString())}
                  </Text>
                </TouchableOpacity>
              </View>
              <View style={{ flex: 1 }}>
                <Text style={styles.label}>Ngày kết thúc</Text>
                <TouchableOpacity
                  style={styles.dateButton}
                  onPress={() => setShowEndPicker(true)}
                >
                  <Ionicons name="calendar" size={18} color={colors.brandDark} />
                  <Text style={styles.dateButtonText}>
                    {formatDateVN(endDate.toISOString())}
                  </Text>
                </TouchableOpacity>
              </View>
            </View>

            {showStartPicker && (
              <DateTimePicker
                value={startDate}
                mode="date"
                onChange={handleStartChange}
              />
            )}
            {showEndPicker && (
              <DateTimePicker
                value={endDate}
                mode="date"
                onChange={handleEndChange}
              />
            )}
          </ScrollView>

          <TouchableOpacity
            style={[styles.submitButton, isLoading && { opacity: 0.7 }]}
            onPress={handleSubmit}
            disabled={isLoading}
          >
            {isLoading ? (
              <ActivityIndicator color={colors.white} />
            ) : (
              <Text style={styles.submitButtonText}>
                {period ? "Lưu thay đổi" : "Tạo kỳ đánh giá"}
              </Text>
            )}
          </TouchableOpacity>

          {/* Branch Picker Modal */}
          <Modal visible={showBranchPicker} transparent animationType="fade">
            <TouchableOpacity
              style={styles.pickerOverlay}
              activeOpacity={1}
              onPress={() => setShowBranchPicker(false)}
            >
              <View style={styles.pickerList}>
                <TouchableOpacity
                  style={styles.pickerItem}
                  onPress={() => {
                    setSelectedBranch("");
                    setShowBranchPicker(false);
                  }}
                >
                  <Text style={styles.pickerItemText}>Tất cả cơ sở</Text>
                  {selectedBranch === "" && (
                    <Ionicons name="checkmark" size={20} color={colors.brandDark} />
                  )}
                </TouchableOpacity>
                {branchChoices(branches, periodBranch).map((branch) => (
                  <TouchableOpacity
                    key={branch._id}
                    style={styles.pickerItem}
                    onPress={() => {
                      setSelectedBranch(branch._id);
                      setShowBranchPicker(false);
                    }}
                  >
                    <Text style={styles.pickerItemText}>{branch.name}</Text>
                    {selectedBranch === branch._id && (
                      <Ionicons name="checkmark" size={20} color={colors.brandDark} />
                    )}
                  </TouchableOpacity>
                ))}
              </View>
            </TouchableOpacity>
          </Modal>
        </View>
      </View>
    </Modal>
  );
}
