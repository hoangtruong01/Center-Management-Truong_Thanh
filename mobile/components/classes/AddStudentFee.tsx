import { useEffect, useState } from "react";
import { ScrollView, StyleSheet, Text, View } from "react-native";
import { HomeCard, HomeRow } from "@/components/home/HomeCard";
import { IconTile } from "@/components/ui/icons";
import { Button } from "@/components/ui/Button";
import { Segments } from "@/components/ui/Choice";
import { FEE_POLICIES, fetchFeePreview, newChargeText, type FeePolicy } from "@/lib/classes/fee-policy";
import type { ClassStudent } from "@/lib/classes/students";
import { moneyText } from "@/lib/format/numbers";
import { useLoad } from "@/lib/home/use-load";
import { colors } from "@/lib/theme/colors";

interface Props {
  classId: string;
  className: string;
  student: ClassStudent;
  onAdd: (studentId: string, policy: FeePolicy) => Promise<boolean>;
  onCancel: () => void;
  /** The server has no preview yet: the student is added as before. */
  onUnsupported: () => void;
}

/** The fees a student will get on joining, before the admin agrees to them. */
export function AddStudentFee({ classId, className, student, onAdd, onCancel, onUnsupported }: Props) {
  /** null: the policy of the class */
  const [picked, setPicked] = useState<FeePolicy | null>(null);
  const [adding, setAdding] = useState(false);
  const { data, loading, failed, reload } = useLoad(`${classId}|${student._id}|${picked ?? ""}`, async () => ({
    preview: await fetchFeePreview(classId, student._id, picked ?? undefined),
  }));
  const preview = data?.preview;
  const unsupported = data !== null && !preview;
  useEffect(() => {
    if (unsupported) onUnsupported();
    // Once, when the answer comes
  }, [unsupported]);
  const [classPolicy, setClassPolicy] = useState<FeePolicy | null>(null);
  useEffect(() => {
    if (preview) setClassPolicy(preview.classPolicy);
  }, [preview]);

  const policy = picked ?? classPolicy;
  const add = async () => {
    if (!preview || adding) return;
    setAdding(true);
    const added = await onAdd(student._id, preview.policy);
    setAdding(false);
    // Refused: the amounts may be different now
    if (!added) void reload();
  };

  return (
    <ScrollView style={styles.page} contentContainerStyle={styles.content} showsVerticalScrollIndicator={false}>
      <HomeCard title="Học sinh">
        <HomeRow
          lead={<IconTile name="person" tone="brand" />}
          title={student.fullName || student.name || student.email || "Học sinh"}
          detail={`Vào lớp ${className} từ hôm nay`}
        />
      </HomeCard>
      {classPolicy && (
        <View style={styles.group}>
          <Text style={styles.label}>Học phí tháng này</Text>
          <Segments label="Học phí tháng này" options={FEE_POLICIES.map(({ value, text }) => ({ value, text }))} value={policy} onChange={setPicked} disabled={adding} />
          <Text style={styles.hint}>
            {policy === classPolicy ? "Theo cài đặt của lớp." : "Chỉ đổi cho em này, cài đặt của lớp giữ nguyên."}
          </Text>
        </View>
      )}
      <HomeCard
        title="Khoản thu sẽ tạo"
        loading={loading || unsupported}
        rows={2}
        failed={failed}
        onRetry={reload}
        empty={preview?.charges.length === 0 && "Lớp chưa có khoản thu nào từ tháng này nên chưa tạo khoản thu cho em."}
      >
        {preview?.charges.map((c) => (
          <HomeRow
            key={c.classPaymentRequestId}
            title={c.title}
            detail={newChargeText(c, preview.policy)}
            end={<Text style={styles.money}>{moneyText(c.skipped ? 0 : c.finalAmount)}</Text>}
          />
        ))}
      </HomeCard>
      {preview && !loading && !failed && (
        <View style={styles.total}>
          <Text style={styles.totalText}>Tổng phụ huynh cần đóng</Text>
          <Text style={styles.totalMoney}>{moneyText(preview.total)}</Text>
        </View>
      )}
      <View style={styles.actions}>
        <Button title="Huỷ" variant="outline" onPress={onCancel} disabled={adding} style={styles.act} />
        <Button title="Thêm vào lớp" onPress={add} loading={adding} disabled={!preview || loading || failed} style={styles.act} />
      </View>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  page: { flex: 1 },
  content: { gap: 16, paddingBottom: 40 },
  group: { gap: 8 },
  label: { fontSize: 15, fontWeight: "700", color: colors.ink },
  hint: { fontSize: 13, lineHeight: 18, color: colors.muted },
  money: { fontSize: 15, fontWeight: "800", color: colors.ink },
  total: { flexDirection: "row", flexWrap: "wrap", justifyContent: "space-between", alignItems: "center", gap: 8 },
  totalText: { fontSize: 15, fontWeight: "600", color: colors.ink },
  totalMoney: { fontSize: 20, fontWeight: "800", color: colors.ink },
  actions: { flexDirection: "row", gap: 12 },
  act: { flex: 1 },
});
