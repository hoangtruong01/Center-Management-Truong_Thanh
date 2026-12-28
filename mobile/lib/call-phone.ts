import { Alert, Linking, Share } from "react-native";
import { formatPhone, telUrl } from "@/lib/attendance/alerts";

/** Opens the phone's dialer; a device that cannot call offers the number to share instead. */
export function callPhone(phone: string) {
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
