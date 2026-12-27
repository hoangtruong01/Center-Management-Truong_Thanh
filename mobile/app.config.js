// Extends app.json. Adds a build-time guard so a store build can never ship
// pointing at localhost / a LAN IP / plain http.
//
// The API URL comes from EXPO_PUBLIC_API_URL:
//  - local dev: mobile/.env (see .env.example), optional
//  - EAS builds: `eas env:create --environment production --name EXPO_PUBLIC_API_URL ...`
//    (eas.json maps each build profile to an EAS environment)

const PROFILE = process.env.EAS_BUILD_PROFILE || "";
const API_URL = process.env.EXPO_PUBLIC_API_URL || "";

const isPrivateHost = (url) =>
  /localhost|127\.0\.0\.1|10\.0\.2\.2|192\.168\.|\b10\.\d+\.\d+\.\d+/.test(url);

if (PROFILE === "production" || PROFILE === "preview") {
  if (!API_URL || !API_URL.startsWith("https://") || isPrivateHost(API_URL)) {
    throw new Error(
      `[app.config] Build profile "${PROFILE}" needs EXPO_PUBLIC_API_URL to be a public https URL (got "${API_URL || "<empty>"}"). ` +
        `Set it with: eas env:create --environment ${PROFILE} --name EXPO_PUBLIC_API_URL --value https://...`,
    );
  }
}

// EAS project id, needed for Expo push tokens. `eas init` writes it into
// app.json (extra.eas.projectId); EXPO_PUBLIC_EAS_PROJECT_ID can set it too.
// It is an identifier, not a secret.
const EAS_PROJECT_ID = process.env.EXPO_PUBLIC_EAS_PROJECT_ID || "";

// Firebase file for Android push (EAS "file" variable, never committed).
const GOOGLE_SERVICES = process.env.GOOGLE_SERVICES_JSON || "";

module.exports = ({ config }) => {
  const projectId = config.extra?.eas?.projectId || EAS_PROJECT_ID;
  return {
    ...config,
    android: {
      ...config.android,
      ...(GOOGLE_SERVICES ? { googleServicesFile: GOOGLE_SERVICES } : {}),
    },
    // OTA updates come from the EAS project; without one, expo-updates stays off.
    updates: {
      ...config.updates,
      ...(projectId ? { url: `https://u.expo.dev/${projectId}` } : { enabled: false }),
    },
    extra: {
      ...config.extra,
      buildProfile: PROFILE || "local",
      ...(projectId ? { eas: { ...(config.extra?.eas || {}), projectId } } : {}),
    },
  };
};
