import { useCallback, useEffect, useState } from "react";
import { ActivityIndicator, Alert, ScrollView, StyleSheet, Text, TouchableOpacity, View } from "react-native";
import { router, useFocusEffect, useLocalSearchParams } from "expo-router";
import { Ionicons } from "@expo/vector-icons";
import api from "@/lib/api";
import { friendlyError } from "@/lib/errors";
import {
  dayLabel,
  fetchRequest,
  hhmm,
  MakeupRequest,
  requestErrorMessage,
  setFlash,
  slotLabel,
  STATUS_PILL,
  takeFlash,
  WITHDRAW_ENABLED,
  withdrawnMoveText,
  withdrawRequest,
} from "@/lib/makeup/requests";
import { COLORS, LoadingState, MessageState, Pill, ScreenHeader, styles as ui } from "@/components/assignments/ui";
import { colors } from "@/lib/theme/colors";

/** One make-up request: status, reason, the centre's answer, and what can still be done. */
export default function MakeupRequestScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const [req, setReq] = useState<MakeupRequest | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [gone, setGone] = useState(false);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [originalLabel, setOriginalLabel] = useState<string | null>(null);

  const load = useCallback(async () => {
    if (!id) return;
    try {
      setError(null);
      setReq(await fetchRequest(id));
    } catch (e: any) {
      setGone(e?.response?.status === 404);
      setError(
        e?.response?.status === 404
          ? "Không tìm thấy yêu cầu, hoặc bạn không còn dạy lớp này."
          : friendlyError(e, "Không tải được yêu cầu."),
      );
    } finally {
      setLoading(false);
    }
  }, [id]);

  const [flash, setFlashText] = useState<string | null>(null);

  // Reload when coming back from "Đổi giờ"; show its confirmation here
  useFocusEffect(
    useCallback(() => {
      load();
      const m = takeFlash();
      if (m) {
        setFlashText(m);
        const t = setTimeout(() => setFlashText(null), 3000);
        return () => clearTimeout(t);
      }
    }, [load]),
  );

  // Label of the missed session, when the server keeps the link (originalSessionId)
  useEffect(() => {
    setOriginalLabel(null);
    if (!req?.originalSessionId) return;
    let alive = true;
    api
      .get(`/sessions/${req.originalSessionId}`)
      .then((res) => {
        const start = new Date(res.data?.startTime);
        if (alive && !Number.isNaN(start.getTime())) setOriginalLabel(`${dayLabel(start)} ${hhmm(start)}`);
      })
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, [req?.originalSessionId]);

  if (loading || !req) {
    return (
      <View style={local.container}>
        <ScreenHeader title="Yêu cầu buổi bù" />
        {loading ? (
          <LoadingState />
        ) : (
          <MessageState
            icon="alert-circle-outline"
            title="Không mở được yêu cầu"
            text={error || undefined}
            actionLabel={gone ? "Quay lại" : "Thử lại"}
            onAction={
              gone
                ? () => router.back()
                : () => {
                    setLoading(true);
                    load();
                  }
            }
          />
        )}
      </View>
    );
  }

  const pill = STATUS_PILL[req.status];
  const refused = req.status === "rejected" || req.status === "cancelled";

  const withdraw = () =>
    Alert.alert("Rút yêu cầu?", "Trung tâm sẽ không xét yêu cầu này nữa.", [
      { text: "Không", style: "cancel" },
      {
        text: "Rút yêu cầu",
        style: "destructive",
        onPress: async () => {
          setBusy(true);
          try {
            const moved = withdrawnMoveText(await withdrawRequest(req._id));
            if (moved) {
              // The lesson itself stays: show it as the server left it
              Alert.alert("Đã rút yêu cầu đổi giờ", moved);
              await load();
              return;
            }
            setFlash("Đã rút yêu cầu buổi bù");
            router.back();
          } catch (e) {
            const known = requestErrorMessage(e, "Chưa rút được yêu cầu, thử lại");
            Alert.alert("Chưa rút được yêu cầu", known.message);
            load();
          } finally {
            setBusy(false);
          }
        },
      },
    ]);

  return (
    <View style={local.container}>
      <ScreenHeader title={req.className} subtitle={slotLabel(req.startTime, req.endTime)} />
      <ScrollView contentContainerStyle={local.body}>
        {flash && (
          <View style={local.flash} accessibilityLiveRegion="polite">
            <Ionicons name="checkmark-circle" size={18} color={colors.green} />
            <Text style={local.flashText}>{flash}</Text>
          </View>
        )}
        <View style={ui.card}>
          <View style={local.row}>
            <Text style={local.label}>Trạng thái</Text>
            <Pill pill={pill} />
          </View>
          <Info icon="calendar-outline" text={slotLabel(req.startTime, req.endTime)} />
          {req.room ? <Info icon="location-outline" text={`Phòng ${req.room}`} /> : null}
          {originalLabel ? <Info icon="refresh-outline" text={`Bù cho buổi ${originalLabel}`} /> : null}
        </View>

        {req.note ? (
          <View style={ui.card}>
            <Text style={local.label}>Lý do của bạn</Text>
            <Text style={local.text}>{req.note}</Text>
          </View>
        ) : null}

        {refused && (
          <View style={[ui.card, local.refusedCard]}>
            <Text style={[local.label, { color: colors.red }]}>
              {req.status === "rejected" ? "Trung tâm không duyệt" : "Buổi này đã huỷ"}
            </Text>
            <Text style={[local.text, { color: colors.red }]}>{req.cancelReason || "Không ghi lý do."}</Text>
          </View>
        )}

        {req.status === "pending" && (
          <Text style={local.hint}>Học sinh chưa thấy buổi này. Bạn sẽ nhận thông báo khi trung tâm duyệt.</Text>
        )}
        {req.status === "approved" && (
          <Text style={local.hint}>Buổi bù đã có trong lịch dạy của bạn và lịch học của lớp.</Text>
        )}

        {req.status === "pending" && (
          <>
            <TouchableOpacity
              style={local.primary}
              onPress={() => router.push(`/makeup/form?id=${req._id}` as any)}
              disabled={busy}
              accessibilityRole="button"
            >
              <Text style={local.primaryText}>Đổi giờ</Text>
            </TouchableOpacity>
            {WITHDRAW_ENABLED && (
              <TouchableOpacity style={local.secondary} onPress={withdraw} disabled={busy} accessibilityRole="button">
                {busy ? <ActivityIndicator color={colors.red} /> : <Text style={local.secondaryText}>Rút yêu cầu</Text>}
              </TouchableOpacity>
            )}
          </>
        )}
        {(req.status === "rejected" || req.status === "withdrawn") && (
          <TouchableOpacity
            style={local.primary}
            onPress={() => router.replace(`/makeup/form?from=${req._id}` as any)}
            accessibilityRole="button"
            accessibilityLabel="Gửi lại yêu cầu với giờ mới"
          >
            <Text style={local.primaryText}>Gửi lại</Text>
          </TouchableOpacity>
        )}
      </ScrollView>
    </View>
  );
}

function Info({ icon, text }: { icon: keyof typeof Ionicons.glyphMap; text: string }) {
  return (
    <View style={local.info}>
      <Ionicons name={icon} size={16} color={COLORS.muted} />
      <Text style={local.text}>{text}</Text>
    </View>
  );
}

const local = StyleSheet.create({
  container: { flex: 1, backgroundColor: COLORS.background },
  body: { padding: 16, gap: 12, paddingBottom: 40 },
  row: { flexDirection: "row", alignItems: "center", justifyContent: "space-between" },
  label: { fontSize: 13, fontWeight: "700", color: colors.ink },
  text: { flex: 1, fontSize: 15, color: COLORS.text, lineHeight: 21 },
  info: { flexDirection: "row", alignItems: "center", gap: 8 },
  hint: { fontSize: 13, color: COLORS.muted, lineHeight: 19 },
  refusedCard: { backgroundColor: colors.redSoft },
  flash: { flexDirection: "row", alignItems: "center", gap: 8, padding: 12, borderRadius: 12, backgroundColor: colors.greenSoft },
  flashText: { flex: 1, fontSize: 14, fontWeight: "600", color: colors.green },
  primary: { minHeight: 50, borderRadius: 12, backgroundColor: COLORS.primary, alignItems: "center", justifyContent: "center" },
  primaryText: { color: colors.white, fontSize: 16, fontWeight: "700" },
  secondary: {
    minHeight: 50,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: colors.red,
    backgroundColor: colors.white,
    alignItems: "center",
    justifyContent: "center",
  },
  secondaryText: { color: colors.red, fontSize: 16, fontWeight: "700" },
});
