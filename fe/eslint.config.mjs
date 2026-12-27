import { defineConfig, globalIgnores } from "eslint/config";
import nextVitals from "eslint-config-next/core-web-vitals";
import nextTs from "eslint-config-next/typescript";

const eslintConfig = defineConfig([
  ...nextVitals,
  ...nextTs,
  // DAT-09: không console.log (lộ dữ liệu cá nhân). Ghi lỗi qua lib/log.ts (logError/logWarn).
  {
    rules: {
      "no-console": ["error", { allow: ["error", "warn"] }],
    },
  },
  // UXW-02: hộp của trình duyệt không theo giao diện và chặn cả trang. Hỏi lại thì dùng useConfirm()
  // (components/ui/confirm-dialog.tsx), báo tin thì dùng notify (lib/notify.ts).
  {
    rules: {
      "no-alert": "error",
    },
  },
  // Override default ignores of eslint-config-next.
  globalIgnores([
    // Default ignores of eslint-config-next:
    ".next/**",
    "out/**",
    "build/**",
    "next-env.d.ts",
  ]),
]);

export default eslintConfig;
