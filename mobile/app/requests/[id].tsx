import { useState } from "react";
import { Alert, Linking, Platform, ScrollView, Share, StyleSheet, Text, View } from "react-native";
import { Redirect, useLocalSearchParams } from "expo-router";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { Ionicons } from "@expo/vector-icons";
import TempPasswordSheet, { type TempPasswordInfo } from "@/components/accounts/TempPasswordSheet";
import { ActionSheet, type SheetAction } from "@/components/approvals/ActionSheet";
import { TypePill } from "@/components/approvals/TypePill";
import { Button } from "@/components/ui";
import { isJustReset, MSG_USER_GONE } from "@/lib/accounts/temp-password";
import {
  accountGone,
  actionError,
  actionsOf,
  approveRegister,
  closedText,
  isClosed,
  isRefused,
  issuePassword,
  nameOf,
  noteOf,
  rejectRegister,
  resolveRequest,
  roleOf,
  timeText,
  type RequestAction,
  type RequestItem,
} from "@/lib/approvals/requests";
import { formatPhone, telUrl } from "@/lib/attendance/alerts";
import { goBack } from "@/lib/navigation/go-back";
import { useNetworkStatus } from "@/lib/network-status";
import { useAuthStore } from "@/lib/stores/auth-store";
import { showDone } from "@/lib/stores/done-store";
import { useRequestsStore } from "@/lib/stores/requests-store";
import { colors } from "@/lib/theme/colors";

const LIST = "/(tabs)/admin/requests";

/** A temporary password has its own box: nothing more to say. */
const DONE_TEXT = {
  resolve: "Đã đánh dấu đã xử lý",
  reject: "Đã từ chối yêu cầu",
  approve: "Đã duyệt yêu cầu",
};

/** One request (approved draft UXM-10). Outside the tabs: admins only. */
export default function RequestScreen() {
  const role = useAuthStore((s) => s.user?.role);
  const { id } = useLocalSearchParams<{ id: string }>();
  const item = useRequestsStore((s) => s.current);

  if (role !== "admin") return role ? <Redirect href="/(tabs)" /> : null;
  // The API has no request by id: a link opened directly goes to the list.
  if (!item || item._id !== id) return <Redirect href={LIST as any} />;
  return <RequestDetail item={item} />;
}

function RequestDetail({ item }: { item: RequestItem }) {
  const insets = useSafeAreaInsets();
  const offline = useNetworkStatus((s) => s.offline);
  const { done, handleTaken } = useRequestsStore.getState();
  const [sheet, setSheet] = useState<SheetAction | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  /** The server will not set a password (archived account…): it can still be closed. */
  const [refused, setRefused] = useState(false);
  /** Another admin has just given a password: the next press replaces it. */
  const [again, setAgain] = useState(false);
  // The password stays here only while its box is open.
  const [temp, setTemp] = useState<TempPasswordInfo | null>(null);

  const name = nameOf(item);
  const role = roleOf(item);
  const phone = item.phone;

  const run = async (action: RequestAction, text = "") => {
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      if (action === "reset") {
        const { request, password } = await issuePassword(item, again);
        const info = { title: `Mật khẩu tạm của ${name}`, name, email: item.email ?? "", password };
        // iOS cannot present a modal while another one is closing: wait for it.
        if (Platform.OS === "ios") setTimeout(() => setTemp(info), 450);
        else setTemp(info);
        done(request);
      } else if (action === "resolve") done(await resolveRequest(item, text));
      else if (action === "reject") done(await rejectRegister(item, text));
      else done(await approveRegister(item));
      if (action !== "reset") showDone(DONE_TEXT[action]);
      setSheet(null);
    } catch (e) {
      if (handleTaken(e)) {
        setSheet(null);
        goBack(LIST);
        return;
      }
      setError(actionError(e, action));
      if (isJustReset(e)) setAgain(true);
      else if (action === "reset" && isRefused(e)) {
        setRefused(true);
        setSheet(null);
      }
    } finally {
      setBusy(false);
    }
  };

  const show = (action: SheetAction | null) => {
    setError(null);
    setAgain(false);
    setSheet(action);
  };

  const actions: RequestAction[] = refused && !isClosed(item) ? ["resolve"] : actionsOf(item);
  const off = offline || busy;

  return (
    <View style={styles.screen}>
      <ScrollView contentContainerStyle={styles.content}>
        {isClosed(item) && (
          <View style={styles.closed} accessibilityLiveRegion="polite">
            <Text style={styles.closedTitle}>{closedText(item)}</Text>
            {noteOf(item) && <Text style={styles.closedNote}>{noteOf(item)}</Text>}
          </View>
        )}
        {error && !sheet && (
          <Text style={styles.error} accessibilityRole="alert">
            {error}
          </Text>
        )}
        <View style={styles.card}>
          <TypePill request={item} full />
          <Text style={styles.name} accessibilityRole="header">
            {name}
          </Text>
          <Text style={styles.time}>{timeText(item.createdAt)}</Text>
          {item.message && (
            <Text style={styles.message} selectable>
              {item.message}
            </Text>
          )}
          <Row label="Điện thoại" value={phone ? formatPhone(phone) : "Không có"} />
          <Row label="Email" value={item.email ?? "Không có"} />
          {role && <Row label="Vai trò" value={role} />}
          {accountGone(item) && <Text style={styles.gone}>{MSG_USER_GONE}</Text>}
        </View>
      </ScrollView>

      {actions.length > 0 && (
        <View style={[styles.bar, { paddingBottom: insets.bottom + 14 }]}>
          {phone && (
            <Button
              title={`Gọi ${formatPhone(phone)}`}
              icon={<Ionicons name="call-outline" size={20} color={colors.ink} />}
              variant="outline"
              onPress={() => call(phone)}
              style={styles.plain}
              textStyle={styles.plainText}
            />
          )}
          {actions.includes("reset") && (
            <Button title="Cấp mật khẩu tạm" onPress={() => show("reset")} disabled={off} />
          )}
          {actions.includes("resolve") && (
            <Button title="Đánh dấu đã xử lý" onPress={() => show("resolve")} disabled={off} />
          )}
          {actions.includes("reject") && (
            <View style={styles.pair}>
              <Button
                title="Từ chối"
                variant="outline"
                onPress={() => show("reject")}
                disabled={off}
                style={styles.reject}
                textStyle={styles.rejectText}
              />
              {actions.includes("approve") && (
                <Button
                  title="Duyệt"
                  onPress={() => run("approve")}
                  loading={busy && !sheet}
                  disabled={off}
                  style={styles.half}
                />
              )}
            </View>
          )}
        </View>
      )}

      <ActionSheet
        action={sheet}
        again={again}
        name={name}
        busy={busy}
        disabled={offline}
        error={error}
        onSubmit={run}
        onClose={() => show(null)}
      />
      <TempPasswordSheet info={temp} onClose={() => setTemp(null)} />
    </View>
  );
}

const Row = ({ label, value }: { label: string; value: string }) => (
  <View style={styles.row}>
    <Text style={styles.rowLabel}>{label}</Text>
    <Text style={styles.rowValue} selectable>
      {value}
    </Text>
  </View>
);

function call(phone: string) {
  Linking.openURL(telUrl(phone)).catch(() =>
    Alert.alert("Không gọi được", `Thiết bị này không gọi điện được. Số: ${formatPhone(phone)}`, [
      { text: "Đóng", style: "cancel" },
      {
        text: "Chia sẻ / sao chép số",
        onPress: () => {
          Share.share({ message: phone }).catch(() => undefined);
        },
      },
    ]),
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.page },
  content: { padding: 14, gap: 10 },
  closed: { borderRadius: 12, paddingVertical: 12, paddingHorizontal: 14, backgroundColor: colors.greenSoft, gap: 2 },
  closedTitle: { fontSize: 15, fontWeight: "700", color: colors.green },
  closedNote: { fontSize: 15, lineHeight: 21, color: colors.green },
  error: {
    borderRadius: 12,
    paddingVertical: 12,
    paddingHorizontal: 14,
    backgroundColor: colors.amberSoft,
    color: colors.amber,
    fontSize: 14,
    lineHeight: 20,
    overflow: "hidden",
  },
  card: { backgroundColor: colors.white, borderRadius: 14, padding: 14 },
  name: { fontSize: 19, fontWeight: "800", color: colors.ink, marginTop: 8 },
  time: { fontSize: 13, color: colors.muted, marginTop: 3 },
  message: { fontSize: 15, lineHeight: 22, color: colors.ink, marginTop: 12, marginBottom: 4 },
  row: { flexDirection: "row", gap: 8, marginTop: 8 },
  rowLabel: { width: 96, fontSize: 15, color: colors.muted },
  rowValue: { flex: 1, fontSize: 15, color: colors.ink },
  gone: { fontSize: 14, fontWeight: "600", color: colors.amber, marginTop: 12 },
  bar: {
    backgroundColor: colors.white,
    borderTopWidth: 1,
    borderTopColor: colors.line,
    paddingTop: 14,
    paddingHorizontal: 14,
    gap: 10,
  },
  plain: { borderWidth: 1, borderColor: colors.line },
  plainText: { color: colors.ink },
  pair: { flexDirection: "row", gap: 10 },
  half: { flex: 1 },
  reject: { flex: 1, borderWidth: 1, borderColor: colors.red },
  rejectText: { color: colors.red },
});
