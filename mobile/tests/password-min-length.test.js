// SEC-03 (3.5): mật khẩu MỚI ít nhất 8 ký tự, giống BE (ChangePasswordDto / @IsNewPassword).
// Mật khẩu phổ biến / giống email, SĐT do BE chặn và trả câu tiếng Việt.
// Đăng nhập KHÔNG kiểm 8 (mật khẩu cũ 6–7 ký tự vẫn đăng nhập được).
// Run from mobile/: npm run test:unit
const path = require("path");
const fs = require("fs");
const assert = require("assert");
const ROOT = path.join(__dirname, "..");
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), "utf8");

let passed = 0;
const test = (name, fn) => {
  try { fn(); passed++; console.log("ok  ", name); }
  catch (e) { console.log("FAIL", name, "\n   ", e.message); process.exitCode = 1; }
};

test("màn đổi mật khẩu bắt buộc: MIN_LENGTH = 8", () => {
  assert.ok(/const MIN_LENGTH = 8;/.test(read("app/change-password.tsx")));
});

test("hồ sơ: kiểm và placeholder 8 ký tự", () => {
  const src = read("app/(tabs)/profile.tsx");
  assert.ok(src.includes("passwordForm.newPassword.length < 8"));
  assert.ok(src.includes("Mật khẩu mới phải có ít nhất 8 ký tự"));
  assert.ok(src.includes("Nhập mật khẩu mới (ít nhất 8 ký tự)"));
});

test("không còn quy tắc 6 ký tự cho mật khẩu mới trong app/, lib/, components/", () => {
  const offenders = [];
  const walk = (dir) => {
    for (const f of fs.readdirSync(dir, { withFileTypes: true })) {
      const p = path.join(dir, f.name);
      if (f.isDirectory()) walk(p);
      else if (/\.(ts|tsx)$/.test(f.name)) {
        const src = fs.readFileSync(p, "utf8");
        if (/ít nhất 6 ký tự|MIN_LENGTH = 6\b|newPassword\.length < 6/.test(src)) {
          offenders.push(path.relative(ROOT, p));
        }
      }
    }
  };
  ["app", "lib", "components"].forEach((d) => walk(path.join(ROOT, d)));
  assert.deepEqual(offenders, []);
});

test("đăng nhập vẫn nhận mật khẩu cũ: login-input không đòi 8 ký tự", () => {
  const src = read("lib/auth/login-input.ts");
  assert.ok(!/length\s*<\s*8/.test(src));
});

console.log(`${passed} passed`);
