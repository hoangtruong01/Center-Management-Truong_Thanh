import React from "react";
import {
  Text,
  StyleSheet,
  ActivityIndicator,
  ViewStyle,
  TextStyle,
  View,
} from "react-native";
import { colors } from "@/lib/theme/colors";
import { PressScale } from "./PressScale";

interface ButtonProps {
  title: string;
  onPress: () => void;
  variant?: "primary" | "secondary" | "outline" | "danger" | "success";
  size?: "sm" | "md" | "lg";
  loading?: boolean;
  disabled?: boolean;
  style?: ViewStyle;
  textStyle?: TextStyle;
  icon?: React.ReactNode;
  fullWidth?: boolean;
}

const VARIANT_COLORS = {
  primary: colors.brand,
  secondary: colors.muted,
  danger: colors.red,
  success: colors.green,
};

export function Button({
  title,
  onPress,
  variant = "primary",
  size = "md",
  loading = false,
  disabled = false,
  style,
  textStyle,
  icon,
  fullWidth = false,
}: ButtonProps) {
  const isDisabled = disabled || loading;

  if (variant === "outline") {
    return (
      <PressScale
        style={[
          styles.base,
          styles.outline,
          styles[`size_${size}`],
          fullWidth && styles.fullWidth,
          style,
        ]}
        onPress={onPress}
        disabled={isDisabled}
      >
        {loading ? (
          <ActivityIndicator color={colors.brand} size="small" />
        ) : (
          <View style={styles.contentContainer}>
            {icon}
            <Text
              style={[
                styles.text,
                styles.text_outline,
                styles[`text_${size}`],
                textStyle,
              ]}
            >
              {title}
            </Text>
          </View>
        )}
      </PressScale>
    );
  }

  return (
    <PressScale
      onPress={onPress}
      disabled={isDisabled}
      style={[fullWidth && styles.fullWidth, style]}
    >
      <View
        style={[
          styles.filled,
          { backgroundColor: VARIANT_COLORS[variant] },
          styles[`size_${size}`],
        ]}
      >
        {loading ? (
          <ActivityIndicator color={colors.white} size="small" />
        ) : (
          <View style={styles.contentContainer}>
            {icon}
            <Text
              style={[
                styles.text,
                styles.text_filled,
                styles[`text_${size}`],
                textStyle,
              ]}
            >
              {title}
            </Text>
          </View>
        )}
      </View>
    </PressScale>
  );
}

const styles = StyleSheet.create({
  base: {
    borderRadius: 14,
    alignItems: "center",
    justifyContent: "center",
  },
  filled: {
    borderRadius: 14,
    alignItems: "center",
    justifyContent: "center",
    shadowColor: "#000",
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.15,
    shadowRadius: 8,
    elevation: 4,
  },
  outline: {
    backgroundColor: "transparent",
    borderWidth: 2,
    borderColor: colors.brand,
  },
  fullWidth: {
    width: "100%",
  },
  size_sm: {
    height: 40,
    paddingHorizontal: 16,
  },
  size_md: {
    height: 50,
    paddingHorizontal: 20,
  },
  size_lg: {
    height: 58,
    paddingHorizontal: 28,
  },
  contentContainer: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
  },
  text: {
    fontWeight: "700",
  },
  text_filled: {
    color: colors.white,
  },
  text_outline: {
    color: colors.brand,
  },
  text_sm: {
    fontSize: 14,
  },
  text_md: {
    fontSize: 16,
  },
  text_lg: {
    fontSize: 18,
  },
});
