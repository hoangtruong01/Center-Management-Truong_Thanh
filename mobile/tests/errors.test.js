// lib/errors.ts — run from mobile/: npm run test:unit
const fs = require("fs");
const path = require("path");
const ROOT = path.join(__dirname, "..");
const ts = require(path.join(ROOT, "node_modules", "typescript"));
const js = ts.transpileModule(fs.readFileSync(path.join(ROOT, "lib/errors.ts"), "utf8"), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 },
}).outputText;
const mod = { exports: {} };
new Function("require", "module", "exports", js)(require, mod, mod.exports);
const E = mod.exports;
const F = "Không thể lưu";
const cases = [
  ["network axios", { isAxiosError: true, message: "Network Error" }, E.MSG_OFFLINE],
  ["timeout", { isAxiosError: true, code: "ECONNABORTED", message: "timeout of 30000ms exceeded" }, E.MSG_TIMEOUT],
  ["500", { response: { status: 500, data: { message: "Internal server error" } } }, E.MSG_SERVER],
  ["429", { response: { status: 429, data: {} } }, E.MSG_RATE_LIMIT],
  ["400 vi string", { response: { status: 400, data: { message: "Mật khẩu hiện tại không đúng" } } }, "Mật khẩu hiện tại không đúng"],
  ["400 vi array", { response: { status: 400, data: { message: ["Tên không được trống", "Email không hợp lệ"] } } }, "Tên không được trống\nEmail không hợp lệ"],
  ["400 english validation", { response: { status: 400, data: { message: ["property x should not exist"] } } }, F],
  ["403 english", { response: { status: 403, data: { message: "Forbidden resource" } } }, E.MSG_FORBIDDEN],
  ["403 vi", { response: { status: 403, data: { message: "Bạn không phụ trách lớp này" } } }, "Bạn không phụ trách lớp này"],
  ["404 english", { response: { status: 404, data: { message: "Not Found" } } }, F],
  ["plain Error vi", new Error("Điểm phải từ 0 đến 10"), "Điểm phải từ 0 đến 10"],
  ["plain Error en", new Error("Request failed with status code 400"), F],
  ["undefined", undefined, F],
];
let fail = 0;
for (const [name, err, want] of cases) {
  const got = E.friendlyError(err, F);
  const ok = got === want;
  if (!ok) fail++;
  console.log((ok ? "PASS " : "FAIL ") + name + (ok ? "" : ` -> ${JSON.stringify(got)}`));
}
// firstServerText: first message only, Vietnamese only
const firstCases = [
  ["array → first vi", { response: { status: 400, data: { message: ["Tên không được trống", "Email không hợp lệ"] } } }, "Tên không được trống"],
  ["class-validator en", { response: { status: 400, data: { message: ["newPassword must be longer than or equal to 6 characters"] } } }, null],
  ["english string", { response: { status: 403, data: { message: "Forbidden resource" } } }, null],
  ["trimmed vi string", { response: { status: 400, data: { message: "  Lớp đã đóng " } } }, "Lớp đã đóng"],
  ["no message (axios text only)", Object.assign(new Error("Request failed with status code 400"), { response: { status: 400, data: {} } }), null],
  ["empty first, vi second", { response: { status: 400, data: { message: ["", "Ngày không hợp lệ"] } } }, "Ngày không hợp lệ"],
];
for (const [name, err, want] of firstCases) {
  const got = E.firstServerText(err);
  const ok = got === want;
  if (!ok) fail++;
  console.log((ok ? "PASS " : "FAIL ") + "firstServerText: " + name + (ok ? "" : ` -> ${JSON.stringify(got)}`));
}
console.log(fail ? `${fail} FAILED` : "ALL PASSED");
process.exit(fail ? 1 : 0);
