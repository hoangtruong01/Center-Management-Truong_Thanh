import { TouchableOpacity, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { colors } from "@/lib/theme/colors";
import { styles } from "./styles";

interface Props {
  value: number;
  onChange?: (val: number) => void;
  size?: number;
  disabled?: boolean;
  emptyColor?: string;
}

export function StarRating({ value, onChange, size = 28, disabled = false, emptyColor = colors.muted }: Props) {
  return (
    <View style={styles.starContainer}>
      {[1, 2, 3, 4, 5].map((star) => (
        <TouchableOpacity
          key={star}
          disabled={disabled}
          onPress={() => onChange?.(star)}
        >
          <Ionicons
            name={star <= value ? "star" : "star-outline"}
            size={size}
            color={star <= value ? colors.sun : emptyColor}
          />
        </TouchableOpacity>
      ))}
    </View>
  );
}
