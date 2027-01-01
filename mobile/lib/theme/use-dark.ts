import { Appearance } from "react-native";
import { useUiStore } from "@/lib/stores/ui-store";

/** Dark colours are on: chosen in the app, or by the phone. */
export function useDark(): boolean {
  const { theme } = useUiStore();
  return (theme === "system" ? Appearance.getColorScheme() : theme) === "dark";
}
