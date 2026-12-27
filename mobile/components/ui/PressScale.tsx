import { Pressable, type PressableProps, type StyleProp, type ViewStyle } from "react-native";
import Animated, {
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withTiming,
} from "react-native-reanimated";
import { PRESS } from "@/lib/theme/motion";

const AnimatedPressable = Animated.createAnimatedComponent(Pressable);

interface PressScaleProps extends Omit<PressableProps, "style"> {
  style?: StyleProp<ViewStyle>;
}

/** Button body: down to 97% and a little paler while pressed; only paler when the phone asks for less motion. */
export function PressScale({ style, disabled, ...props }: PressScaleProps) {
  const reducedMotion = useReducedMotion();
  const down = useSharedValue(0);
  const move = (to: number) => down.set(reducedMotion ? to : withTiming(to, PRESS));

  const feedback = useAnimatedStyle(() => ({
    opacity: disabled ? 0.5 : 1 - 0.15 * down.get(),
    transform: [{ scale: reducedMotion ? 1 : 1 - 0.03 * down.get() }],
  }));

  return (
    <AnimatedPressable
      accessibilityRole="button"
      accessibilityState={{ disabled: !!disabled }}
      {...props}
      disabled={disabled}
      onPressIn={() => move(1)}
      onPressOut={() => move(0)}
      style={[style, feedback]}
    />
  );
}
