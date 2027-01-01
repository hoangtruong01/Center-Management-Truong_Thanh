// FIN-07.MOB: receipts — run from mobile/: npm run test:unit
const fs = require("fs");
const path = require("path");
const assert = require("assert");
const Module = require("module");
const ts = require("typescript");
const ROOT = path.join(__dirname, "..");
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), "utf8");

let answer;
const ops = [];
let picked = { granted: true, directoryUri: "content://tree" };
let status = 200;
const platform = { OS: "android" };
const fakes = {
  "@/lib/api": { __esModule: true, default: { get: async (url) => answer(url) }, API_BASE_URL: "https://api.example", getAccessToken: async () => "t", refreshAccessTokenForDownload: async () => null },
  "react-native": { Platform: platform, Linking: {} },
  "expo-file-system/legacy": {
    cacheDirectory: "file:///cache/",
    EncodingType: { Base64: "base64" },
    makeDirectoryAsync: async () => {},
    deleteAsync: async () => {},
    moveAsync: async () => {},
    downloadAsync: async (url, _to, o) => (ops.push(["download", url, o.headers.Authorization]), { status, headers: {}, mimeType: "application/pdf" }),
    readAsStringAsync: async () => "UERG",
    writeAsStringAsync: async (uri, text, o) => ops.push(["write", uri, text, o.encoding]),
    StorageAccessFramework: {
      getUriForDirectoryInRoot: (n) => `content://${n}`,
      requestDirectoryPermissionsAsync: async () => picked,
      createFileAsync: async (dir, name, type) => (ops.push(["create", dir, name, type]), "content://tree/file"),
    },
  },
  "expo-sharing": { isAvailableAsync: async () => true, shareAsync: async (uri, o) => ops.push(["share", uri, o.mimeType]) },
  "expo-intent-launcher": {},
};
const resolve = Module._resolveFilename;
Module._resolveFilename = function (id, ...rest) {
  if (fakes[id]) return `fake:${id}`;
  return id.startsWith("@/") ? resolve.call(this, path.join(ROOT, `${id.slice(2)}.ts`), ...rest) : resolve.call(this, id, ...rest);
};
for (const id of Object.keys(fakes)) require.cache[`fake:${id}`] = { id, filename: id, loaded: true, exports: fakes[id] };
Module._extensions[".ts"] = (m, file) =>
  m._compile(ts.transpileModule(fs.readFileSync(file, "utf8"), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020, esModuleInterop: true } }).outputText, file);
const R = require("../lib/payments/receipts.ts");
const S = require("../lib/assignments/save-file.ts");
const flat = (s) => s.replace(/\u00a0/g, " ");
const refuse = (code, data) => Object.assign(new Error("x"), { response: { status: code, data } });

const tests = [];
const test = (name, fn) => tests.push([name, fn]);

test("a number only for received money; older payments and older servers have none", () => {
  assert.equal(R.receiptNoOf({ status: "success", receiptNo: "BL-2027-000018" }), "BL-2027-000018");
  assert.equal(R.receiptNoOf({ status: "pending_cash", receiptNo: "BL-2027-000018" }), "");
  for (const receiptNo of [undefined, null, " "]) assert.equal(R.receiptNoOf({ status: "success", receiptNo }), "");
});

test("refund: amount and day; the day can be missing", () => {
  assert.equal(flat(R.refundText({ refundedAmount: 1200000, refundedAt: "2027-01-13T05:00:00.000Z" })), "Đã hoàn 1.200.000 ₫ ngày 13/01/2027");
  assert.equal(flat(R.refundText({ refundedAmount: 500000, refundedAt: null })), "Đã hoàn 500.000 ₫");
  assert.equal(R.refundText({ refundedAmount: 0 }), "");
  assert.equal(R.refundText({}), "");
});

test("list: received money only, newest first; a strange answer is an empty list", () => {
  const p = (id, over) => ({ _id: id, amount: 1, status: "success", ...over });
  const list = [p("a", { paidAt: "2027-01-01" }), p("b", { status: "cancelled" }), p("c", { amount: 0 }), p("d", { createdAt: "2027-01-05" })];
  assert.deepEqual(R.receivedPayments(list).map((x) => x._id), ["d", "a"]);
  assert.deepEqual(R.receivedPayments({ items: [] }), []);
  assert.deepEqual(R.receivedPayments(null), []);
});

test("words of a row: class, child, fee, time; a fee no longer listed is just Học phí", () => {
  const fees = [{ _id: "f1", className: "Toán 1", title: "Học phí tháng 01", studentName: "Bảo" }, { _id: "f2", className: "Toán 1", title: "Học phí tháng 02", studentName: "Bảo" }];
  const p = { _id: "p", status: "success", amount: 1, method: "PAYOS", requestIds: ["f1", "f2"], paidAt: "2027-01-12T12:42:00.000Z" };
  assert.deepEqual(R.paymentWords(p, fees, true), { title: "Toán 1", detail: "Bảo · Học phí tháng 01, Học phí tháng 02\n12/01/2027 19:42 · Chuyển khoản PayOS" });
  assert.equal(R.paymentWords(p, fees, false).detail.startsWith("Học phí tháng 01"), true);
  assert.deepEqual(R.paymentWords({ _id: "p", status: "success", amount: 1 }, fees, true), { title: "Học phí", detail: "" });
});

test("paper: who took the money only for cash; nothing the server left empty", () => {
  const r = { amount: 1, student: { name: "Bảo", code: "HS0001" }, items: [{ title: "Học phí tháng 01", className: "Toán 1", amount: 1 }], method: "CASH", paidAt: "2027-01-12T12:42:00.000Z", collectedBy: "Quản trị viên" };
  assert.deepEqual(R.receiptLines(r).map((l) => l.value), ["Bảo (HS0001)", "Toán 1", "Học phí tháng 01", "Tiền mặt", "12/01/2027 19:42", "Quản trị viên"]);
  assert.equal(R.receiptLines({ ...r, method: "PAYOS" }).some((l) => l.label === "Người thu"), false);
  assert.deepEqual(R.receiptLines({ amount: 1, student: null, items: null, method: null, paidAt: null }), []);
  assert.deepEqual(R.receiptItems(r), []);
  const two = { ...r, items: [...r.items, { title: "Học phí tháng 02", className: "Văn 1", amount: 2000 }] };
  assert.deepEqual(R.receiptItems(two).map((i) => flat(i.value)), ["1 ₫", "2.000 ₫"]);
  assert.equal(R.receiptLines(two).some((l) => l.label === "Lớp"), false);
});

test("no receipt is said plainly; no network can be tried again", async () => {
  answer = () => { throw refuse(409, { code: "RECEIPT_NOT_AVAILABLE" }); };
  assert.match((await R.fetchReceipt("p")).none, /không có biên lai/);
  answer = () => { throw refuse(404, {}); };
  assert.match((await R.fetchReceipt("p")).none, /Không tìm thấy/);
  answer = () => { throw new Error("Network Error"); };
  await assert.rejects(R.fetchReceipt("p"), /kiểm tra mạng/);
  answer = (url) => ({ data: { receiptNo: url } });
  assert.equal((await R.fetchReceipt("p")).receipt.receiptNo, "/payments/p/receipt");
});

test("save: into the folder that was picked; not picked is not an error; an iPhone shares", async () => {
  const { path: url, options } = R.receiptFile("p1", "BL-2027-000018");
  assert.equal(await S.savePrivateFile(url, options), true);
  assert.deepEqual(ops, [["download", "https://api.example/payments/p1/receipt.pdf", "Bearer t"], ["create", "content://tree", "BL-2027-000018", "application/pdf"], ["write", "content://tree/file", "UERG", "base64"]]);
  picked = { granted: false };
  ops.length = 0;
  assert.equal(await S.savePrivateFile(url, options), false);
  assert.equal(ops.length, 1);
  platform.OS = "ios";
  ops.length = 0;
  assert.equal(await S.savePrivateFile(url, options), false);
  assert.deepEqual(ops[1], ["share", "file:///cache/receipts/p1/BL-2027-000018.pdf", "application/pdf"]);
  status = 500;
  ops.length = 0;
  await assert.rejects(S.sharePrivateFile(url, options), /Không tải được tệp/);
  assert.equal(ops.length, 1);
});

test("after paying: the button only when the payment has a number", () => {
  for (const file of ["app/payment-result.tsx", "components/PaymentModal.tsx", "lib/payments/use-pending-payments-check.ts"]) assert.match(read(file), /receiptNo && /, file);
  assert.match(read("app/_layout.tsx"), /name="receipt\/\[id\]"/);
});

(async () => {
  let passed = 0;
  for (const [name, fn] of tests) {
    try { await fn(); passed++; console.log("ok  ", name); }
    catch (e) { console.log("FAIL", name, "\n   ", e.message); process.exitCode = 1; }
  }
  console.log(`${passed} passed`);
})();
