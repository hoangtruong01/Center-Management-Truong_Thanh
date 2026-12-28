import { Alert, Image, Linking, StyleSheet, Text, TouchableOpacity, View } from "react-native";
import * as ImagePicker from "expo-image-picker";
import { Ionicons } from "@expo/vector-icons";
import { formatSize } from "@/lib/assignments/files";
import { LEAVE_IMAGES_MAX } from "@/lib/leave/api";
import { checkPhoto, dropPhoto, type LeavePhoto } from "@/lib/leave/photos";
import { pickLibraryPhotos, takeCameraPhoto } from "@/lib/photos";
import { colors } from "@/lib/theme/colors";

interface Props {
  photos: LeavePhoto[];
  onChange: (change: (photos: LeavePhoto[]) => LeavePhoto[]) => void;
  disabled?: boolean;
}

/** Photos kept on the phone until the request is sent. */
export function LeavePhotos({ photos, onChange, disabled }: Props) {
  const room = LEAVE_IMAGES_MAX - photos.length;

  const add = (picked: Awaited<ReturnType<typeof pickLibraryPhotos>>) => {
    if (!picked) return;
    const checked = picked.map(checkPhoto);
    const good = checked.filter((p): p is LeavePhoto => !("error" in p)).slice(0, room);
    const problems = new Set(checked.flatMap((p) => ("error" in p ? [p.error] : [])));
    if (picked.length > room) problems.add(`Mỗi đơn kèm tối đa ${LEAVE_IMAGES_MAX} ảnh.`);
    if (good.length) onChange((list) => [...list, ...good]);
    if (problems.size) Alert.alert("Có ảnh chưa thêm được", [...problems].join("\n"));
  };

  const take = async () => {
    const { granted } = await ImagePicker.requestCameraPermissionsAsync();
    if (granted) return add(await takeCameraPhoto());
    Alert.alert("Chưa có quyền dùng camera", "Hãy cho phép ứng dụng dùng camera trong Cài đặt để chụp ảnh.", [
      { text: "Để sau", style: "cancel" },
      { text: "Mở Cài đặt", onPress: () => void Linking.openSettings() },
    ]);
  };

  const ask = () =>
    Alert.alert("Thêm ảnh", `Tối đa ${LEAVE_IMAGES_MAX} ảnh, mỗi ảnh 5 MB. Chỉ giáo viên của lớp và trung tâm xem được.`, [
      { text: "Huỷ", style: "cancel" },
      { text: "Chụp ảnh", onPress: () => void take() },
      { text: "Chọn ảnh", onPress: async () => add(await pickLibraryPhotos(room)) },
    ]);

  const remove = (photo: LeavePhoto) => {
    onChange((list) => list.filter((p) => p !== photo));
    void dropPhoto(photo);
  };

  return (
    <View style={styles.box}>
      {photos.map((p, i) => (
        <View key={p.uri} style={styles.row}>
          <Image source={{ uri: p.uri }} style={styles.thumb} accessibilityIgnoresInvertColors />
          <Text style={styles.name}>
            Ảnh {i + 1}
            {p.size ? `, ${formatSize(p.size)}` : ""}
          </Text>
          <TouchableOpacity
            onPress={() => remove(p)}
            disabled={disabled}
            style={styles.remove}
            accessibilityRole="button"
            accessibilityLabel={`Bỏ ảnh ${i + 1}`}
          >
            <Ionicons name="close" size={22} color={colors.muted} />
          </TouchableOpacity>
        </View>
      ))}
      {room > 0 && (
        <TouchableOpacity onPress={ask} disabled={disabled} style={styles.add} accessibilityRole="button">
          <Ionicons name="image-outline" size={18} color={colors.ink} />
          <Text style={styles.addText}>Thêm ảnh</Text>
        </TouchableOpacity>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  box: { gap: 8 },
  row: { flexDirection: "row", alignItems: "center", gap: 10 },
  thumb: { width: 44, height: 44, borderRadius: 8, backgroundColor: colors.line },
  name: { flex: 1, fontSize: 14, color: colors.ink },
  remove: { width: 44, height: 44, alignItems: "center", justifyContent: "center" },
  add: {
    alignSelf: "flex-start",
    minHeight: 44,
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    paddingHorizontal: 14,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: colors.line,
    backgroundColor: colors.white,
  },
  addText: { fontSize: 14, fontWeight: "700", color: colors.ink },
});
