import { useEffect, type ReactNode } from "react";
import { AccessibilityInfo, BackHandler, Platform, StyleSheet, Text, View } from "react-native";
import Animated, { FadeIn, FadeInDown, FadeOut } from "react-native-reanimated";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { Ionicons } from "@expo/vector-icons";
import { closeCelebration, useDoneStore } from "@/lib/stores/done-store";
import { colors } from "@/lib/theme/colors";
import { DoneScreen } from "./DoneScreen";

/** Over the bottom bar. */
const ABOVE_TABS = 84;

/** The app with, over it, what has just been finished (lib/stores/done-store). */
export function DoneLayer({ children }: { children: ReactNode }) {
  const { bottom } = useSafeAreaInsets();
  const bar = useDoneStore((s) => s.bar);
  const screen = useDoneStore((s) => s.screens[0]);
  const open = screen?.id;

  useEffect(() => {
    // Android reads the bar itself (accessibilityLiveRegion)
    if (bar && Platform.OS === "ios") AccessibilityInfo.announceForAccessibility(bar.text);
  }, [bar]);
  useEffect(() => {
    if (open === undefined) return;
    const back = BackHandler.addEventListener("hardwareBackPress", () => {
      closeCelebration(open);
      return true;
    });
    return () => back.remove();
  }, [open]);

  return (
    <View style={styles.app}>
      <View
        style={styles.app}
        importantForAccessibility={screen ? "no-hide-descendants" : "auto"}
        accessibilityElementsHidden={!!screen}
      >
        {children}
      </View>
      {screen && (
        <Animated.View key={screen.id} entering={FadeIn.duration(200)} exiting={FadeOut.duration(150)} style={styles.over} accessibilityViewIsModal>
          <DoneScreen
            title={screen.title}
            text={screen.text}
            quiet={screen.quiet}
            actions={(screen.actions ?? [{ label: "Đóng" }]).map((a) => ({
              label: a.label,
              onPress: () => {
                closeCelebration(screen.id);
                a.onPress?.();
              },
            }))}
          />
        </Animated.View>
      )}
      {bar && (
        <Animated.View
          key={bar.id}
          entering={FadeInDown.duration(300)}
          exiting={FadeOut.duration(200)}
          style={[styles.bar, { bottom: bottom + ABOVE_TABS }]}
          accessibilityLiveRegion="polite"
          role="status"
        >
          <Ionicons name="checkmark-circle" size={22} color={colors.greenSoft} />
          <Text style={styles.barText}>{bar.text}</Text>
        </Animated.View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  app: { flex: 1 },
  over: { ...StyleSheet.absoluteFillObject, backgroundColor: colors.white },
  bar: {
    position: "absolute",
    left: 16,
    right: 16,
    pointerEvents: "none",
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    paddingHorizontal: 16,
    paddingVertical: 14,
    borderRadius: 16,
    backgroundColor: colors.ink,
    shadowColor: "#000",
    shadowOffset: { width: 0, height: 8 },
    shadowOpacity: 0.25,
    shadowRadius: 18,
    elevation: 8,
  },
  barText: { flex: 1, fontSize: 15, lineHeight: 21, fontWeight: "700", color: colors.white },
});
