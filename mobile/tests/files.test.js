// lib/assignments/files.ts — run from mobile/: npm run test:unit
const fs = require("fs");
const path = require("path");
const assert = require("assert");
const ROOT = path.join(__dirname, "..");
const ts = require(path.join(ROOT, "node_modules", "typescript"));
const js = ts.transpileModule(fs.readFileSync(path.join(ROOT, "lib/assignments/files.ts"), "utf8"), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 },
}).outputText;

const posts = [];
const stubs = {
  "react-native": { Linking: {}, Platform: { OS: "android" } },
  "expo-file-system/legacy": {},
  "expo-sharing": {},
  "@/lib/app-config/gate-store": { isMaintenanceError: (e) => e.response.data?.code === "MAINTENANCE", reportMaintenance: (d) => (globalThis.reported = d) },
  "expo-intent-launcher": {},
  "@/lib/api": {
    __esModule: true,
    API_BASE_URL: "https://api.example",
    getAccessToken: async () => "t",
    refreshAccessTokenForDownload: async () => null,
    default: {
      post: async (url, body, opts) => {
        posts.push([url, body, opts]);
        opts.onUploadProgress({ loaded: 5, total: 10 });
        return { data: { _id: "f1", fileUrl: "/submissions/files/f1", fileName: "bai.jpg", mimeType: "image/jpeg", size: 10 } };
      },
    },
  },
};
global.FormData = class { constructor() { this.parts = []; } append(k, v) { this.parts.push([k, v]); } };
const mod = { exports: {} };
new Function("require", "module", "exports", js)((n) => stubs[n] ?? require(n), mod, mod.exports);
const F = mod.exports;

let passed = 0;
const test = async (name, fn) => {
  try { await fn(); passed++; console.log("ok  ", name); }
  catch (e) { console.log("FAIL", name, "\n   ", e.message); process.exitCode = 1; }
};

(async () => {
  await test("iPhone photo converted to JPEG keeps a .jpg name", () => {
    const r = F.preparePickedFile({ uri: "file:///x/IMG_0001.HEIC", name: "IMG_0001.HEIC", mimeType: "image/jpeg", size: 1000 }, "anh");
    assert.deepEqual(r, { uri: "file:///x/IMG_0001.HEIC", name: "IMG_0001.jpg", mimeType: "image/jpeg", size: 1000 });
  });
  await test("camera photo without a name gets fallback name", () => {
    const r = F.preparePickedFile({ uri: "file:///cache/ABC", name: null, mimeType: "image/jpeg" }, "anh-bai-lam-1");
    assert.equal(r.name, "ABC.jpg");
    const r2 = F.preparePickedFile({ uri: "file:///cache/", name: null, mimeType: "image/png" }, "anh-bai-lam-1");
    assert.equal(r2.name, "anh-bai-lam-1.png");
  });
  await test("missing MIME guessed from extension", () => {
    const r = F.preparePickedFile({ uri: "u", name: "Bài làm.docx", mimeType: null }, "tep");
    assert.equal(r.mimeType, "application/vnd.openxmlformats-officedocument.wordprocessingml.document");
    assert.equal(r.name, "Bài làm.docx");
    const p = F.preparePickedFile({ uri: "u", name: "a.pdf", mimeType: "application/octet-stream" }, "tep");
    assert.equal(p.mimeType, "application/pdf");
  });
  await test("refuses unsupported type and > 10 MB", () => {
    assert.equal(F.preparePickedFile({ uri: "u", name: "virus.exe", mimeType: "application/x-msdownload" }, "t").error, F.MSG_FILE_TYPE);
    assert.equal(F.preparePickedFile({ uri: "u", name: "zip.zip", mimeType: null }, "t").error, F.MSG_FILE_TYPE);
    assert.equal(F.preparePickedFile({ uri: "u", name: "a.pdf", mimeType: "application/pdf", size: 10 * 1024 * 1024 + 1 }, "t").error, F.MSG_FILE_TOO_BIG);
    assert.ok(!F.preparePickedFile({ uri: "u", name: "a.pdf", mimeType: "application/pdf", size: 10 * 1024 * 1024 }, "t").error);
  });
  await test("private refs", () => {
    assert.equal(F.privateFileId("/submissions/files/0123456789abcdef01234567"), "0123456789abcdef01234567");
    assert.equal(F.privateFileId("https://x/submissions/files/0123456789abcdef01234567"), null);
    assert.equal(F.privateFileId("/submissions/files/123"), null);
  });
  await test("Content-Disposition names (UTF-8 first)", () => {
    assert.equal(F.nameFromDisposition(`inline; filename="Bai lam.pdf"; filename*=UTF-8''B%C3%A0i%20l%C3%A0m.pdf`), "Bài làm.pdf");
    assert.equal(F.nameFromDisposition(`attachment; filename="a.docx"`), "a.docx");
    assert.equal(F.nameFromDisposition(undefined), null);
  });
  await test("formatSize", () => {
    assert.equal(F.formatSize(1258291), "1,2 MB");
    assert.equal(F.formatSize(340 * 1024), "340 KB");
    assert.equal(F.formatSize(0), "");
  });
  await test("upload sends assignmentId then file, reports progress", async () => {
    let progress = 0;
    const r = await F.uploadSubmissionFile("a1", { uri: "file:///b.jpg", name: "b.jpg", mimeType: "image/jpeg", size: 10 }, (p) => (progress = p));
    const [url, form, opts] = posts[0];
    assert.equal(url, "/submissions/upload");
    assert.deepEqual(form.parts.map((p) => p[0]), ["assignmentId", "file"]);
    assert.deepEqual(form.parts[1][1], { uri: "file:///b.jpg", name: "b.jpg", type: "image/jpeg" });
    assert.equal(opts.headers["Content-Type"], "multipart/form-data");
    assert.equal(progress, 0.5);
    assert.equal(r.fileUrl, "/submissions/files/f1");
  });
  console.log(`${passed} passed`);
})();
