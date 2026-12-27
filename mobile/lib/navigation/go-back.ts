import { router } from "expo-router";

/**
 * Header back button: the previous screen when there is one. Opened directly
 * (push, link): the fallback, Home by default.
 */
export function goBack(fallback = "/(tabs)"): void {
  if (router.canGoBack()) router.back();
  else router.replace(fallback as any);
}
