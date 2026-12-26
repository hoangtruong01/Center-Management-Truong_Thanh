// `npm run android` on Windows, macOS and Linux: finds the Android SDK in its
// usual place (unless ANDROID_HOME is set), adds adb/emulator to PATH, starts Expo.
const fs = require("fs");
const os = require("os");
const path = require("path");
const { spawn } = require("child_process");

const home = os.homedir();
const sdk =
  process.env.ANDROID_HOME ||
  {
    win32: path.join(process.env.LOCALAPPDATA || path.join(home, "AppData", "Local"), "Android", "Sdk"),
    darwin: path.join(home, "Library", "Android", "sdk"),
  }[process.platform] ||
  path.join(home, "Android", "Sdk");

const env = { ...process.env };
if (fs.existsSync(sdk)) {
  // Windows names it "Path": reuse the existing key instead of adding a second one.
  const key = Object.keys(env).find((k) => k.toUpperCase() === "PATH") || "PATH";
  env.ANDROID_HOME = sdk;
  env[key] = [path.join(sdk, "emulator"), path.join(sdk, "platform-tools"), env[key]]
    .filter(Boolean)
    .join(path.delimiter);
} else {
  console.warn(`Android SDK not found at ${sdk}. Set ANDROID_HOME if it is elsewhere.`);
}

const cli = require.resolve("expo/bin/cli");
spawn(process.execPath, [cli, "start", "--android", ...process.argv.slice(2)], {
  stdio: "inherit",
  env,
}).on("exit", (code) => process.exit(code ?? 1));
