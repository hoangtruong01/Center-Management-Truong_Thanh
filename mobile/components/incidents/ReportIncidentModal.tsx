import { useRef, useState } from "react";
import {
  View,
  Text,
  ScrollView,
  TouchableOpacity,
  TextInput,
  Modal,
  KeyboardAvoidingView,
  Platform,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { Ionicons } from "@expo/vector-icons";
import { getIncidentTypeLabel } from "@/lib/stores";
import type { IncidentType } from "@/lib/stores";
import { getIncidentTypeIcon, incidentTypeOptions } from "@/lib/incidents/types";
import { colors } from "@/lib/theme/colors";
import { styles } from "./report-styles";

/** Two steps: the kind of incident, then its description. */
export function ReportIncidentModal({
  visible,
  onClose,
  onSubmit,
  isLoading,
}: {
  visible: boolean;
  onClose: () => void;
  /** Resolves to true once the server has the report */
  onSubmit: (type: IncidentType, description: string) => Promise<boolean>;
  isLoading: boolean;
}) {
  const [selectedType, setSelectedType] = useState<IncidentType | null>(null);
  const [description, setDescription] = useState("");
  const [step, setStep] = useState<"type" | "description">("type");

  const isSending = useRef(false);

  const resetForm = () => {
    setSelectedType(null);
    setDescription("");
    setStep("type");
  };

  const handleClose = () => {
    // While sending the words stay: they are needed again if it fails
    if (!isSending.current) resetForm();
    onClose();
  };

  const handleSubmit = async () => {
    if (isSending.current || !selectedType || description.trim().length < 10) return;
    isSending.current = true;
    const isSent = await onSubmit(selectedType, description.trim());
    isSending.current = false;
    if (isSent) resetForm();
  };

  return (
    <Modal
      visible={visible}
      animationType="slide"
      presentationStyle="pageSheet"
      onRequestClose={handleClose}
    >
      <SafeAreaView style={styles.modalContainer}>
        <KeyboardAvoidingView
          behavior={Platform.OS === "ios" ? "padding" : "height"}
          style={{ flex: 1 }}
        >
          {/* Header */}
          <View style={styles.modalHeader}>
            <TouchableOpacity
              onPress={handleClose}
              style={styles.closeBtn}
              accessibilityRole="button"
              accessibilityLabel="Đóng"
            >
              <Ionicons name="close" size={24} color={colors.muted} />
            </TouchableOpacity>
            <Text style={styles.modalTitle}>Báo cáo sự cố</Text>
            <View style={{ width: 40 }} />
          </View>

          <ScrollView
            style={styles.modalContent}
            contentContainerStyle={styles.modalContentInner}
            showsVerticalScrollIndicator={false}
          >
            {step === "type" ? (
              <>
                <Text style={styles.stepTitle}>Chọn loại sự cố</Text>
                <Text style={styles.stepSubtitle}>
                  Chọn một trong các loại sự cố dưới đây
                </Text>

                <View style={styles.typeGrid}>
                  {incidentTypeOptions.map((option) => (
                    <TouchableOpacity
                      key={option.value}
                      style={[
                        styles.typeOption,
                        selectedType === option.value &&
                        styles.typeOptionSelected,
                      ]}
                      onPress={() => setSelectedType(option.value)}
                      activeOpacity={0.7}
                    >
                      <View style={[styles.typeOptionIcon, { backgroundColor: selectedType === option.value ? colors.brandDark : colors.graySoft }]}>
                        <Ionicons
                          name={option.icon}
                          size={24}
                          color={
                            selectedType === option.value
                              ? colors.white
                              : colors.muted
                          }
                        />
                      </View>
                      <Text
                        style={[
                          styles.typeOptionLabel,
                          selectedType === option.value &&
                          styles.typeOptionLabelSelected,
                        ]}
                      >
                        {option.label}
                      </Text>
                    </TouchableOpacity>
                  ))}
                </View>

                <TouchableOpacity
                  style={[
                    styles.nextButton,
                    !selectedType && styles.nextButtonDisabled,
                  ]}
                  onPress={() => setStep("description")}
                  disabled={!selectedType}
                  activeOpacity={0.8}
                >
                  <Text style={styles.nextButtonText}>Tiếp tục</Text>
                  <Ionicons name="arrow-forward" size={20} color={colors.white} />
                </TouchableOpacity>
              </>
            ) : (
              <>
                <TouchableOpacity
                  style={styles.backStepButton}
                  onPress={() => setStep("type")}
                  hitSlop={{ top: 15, bottom: 15, left: 15, right: 15 }}
                >
                  <Ionicons name="arrow-back" size={20} color={colors.brandDark} />
                  <Text style={styles.backStepButtonText}>Quay lại</Text>
                </TouchableOpacity>

                <View style={styles.selectedTypePreview}>
                  <View style={[styles.selectedTypeIcon, { backgroundColor: colors.brand }]}>
                    <Ionicons
                      name={getIncidentTypeIcon(selectedType!)}
                      size={20}
                      color={colors.white}
                    />
                  </View>
                  <Text style={styles.selectedTypeLabel}>
                    {getIncidentTypeLabel(selectedType!)}
                  </Text>
                </View>

                <Text style={styles.stepTitle}>Mô tả chi tiết</Text>
                <Text style={styles.stepSubtitle}>
                  Mô tả sự cố bạn gặp phải (ít nhất 10 ký tự)
                </Text>

                <TextInput
                  style={styles.descriptionInput}
                  placeholder="Vui lòng mô tả chi tiết sự cố bạn gặp phải..."
                  placeholderTextColor={colors.muted}
                  multiline
                  numberOfLines={6}
                  textAlignVertical="top"
                  value={description}
                  onChangeText={setDescription}
                  maxLength={1000}
                />

                <Text style={styles.charCount}>
                  {description.length}/1000 ký tự
                </Text>

                <TouchableOpacity
                  style={[
                    styles.submitButton,
                    (description.trim().length < 10 || isLoading) &&
                    styles.submitButtonDisabled,
                  ]}
                  onPress={handleSubmit}
                  disabled={description.trim().length < 10 || isLoading}
                  activeOpacity={0.8}
                >
                  <View style={[styles.submitButtonGradient, { backgroundColor: description.trim().length < 10 || isLoading ? colors.muted : colors.green }]}>
                    {isLoading ? (
                      <Text style={styles.submitButtonText}>Đang gửi...</Text>
                    ) : (
                      <>
                        <Ionicons name="send" size={20} color={colors.white} />
                        <Text style={styles.submitButtonText}>
                          Gửi báo cáo
                        </Text>
                      </>
                    )}
                  </View>
                </TouchableOpacity>
              </>
            )}
          </ScrollView>
        </KeyboardAvoidingView>
      </SafeAreaView>
    </Modal>
  );
}
