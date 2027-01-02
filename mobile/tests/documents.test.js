// Class documents after BE 26604de: download with the Bearer header (no token
// in the URL), upload to /documents/upload, Vietnamese errors.
// lib/api/documents.ts + openPrivateFile in lib/assignments/files.ts
// Run from mobile/: npm run test:unit
const fs = require("fs");
const path = require("path");
const assert = require("assert");
const ROOT = path.join(__dirname, "..");
const ts = require(path.join(ROOT, "node_modules", "typescript"));

const load = (file, stubs) => {
  const js = ts.transpileModule(fs.readFileSync(path.join(ROOT, file), "utf8"), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020, esModuleInterop: true },
  }).outputText;
  const mod = { exports: {} };
  new Function("require", "module", "exports", js)((n) => stubs[n] ?? require(n), mod, mod.exports);
  return mod.exports;
};

global.FormData = class { constructor() { this.parts = []; } append(k, v) { this.parts.push([k, v]); } };

// ---- fakes ----
const posts = [];
const fakeApi = {
  post: async (url, body, opts) => { posts.push([url, body, opts]); return { data: { _id: "d1" } }; },
  get: async () => ({ data: [] }),
  patch: async () => ({ data: {} }),
  delete: async () => ({ data: {} }),
};
const downloads = [];
const fsOps = [];
let nextDownloads = [];
let token = "old-token";
let refreshed = "new-token";
let savedText = "";
const FileSystem = {
  cacheDirectory: "file:///cache/",
  makeDirectoryAsync: async (p) => fsOps.push(["mkdir", p]),
  downloadAsync: async (url, target, opts) => {
    downloads.push({ url, target, opts });
    return nextDownloads.shift();
  },
  deleteAsync: async (p) => fsOps.push(["delete", p]),
  moveAsync: async ({ from, to }) => fsOps.push(["move", from, to]),
  readAsStringAsync: async () => savedText,
  getContentUriAsync: async (p) => `content://${p}`,
};
const intents = [];
const D = load("lib/api/documents.ts", { "../api": { __esModule: true, default: fakeApi } });
const F = load("lib/assignments/files.ts", {
  "react-native": { Linking: { openURL: async () => {} }, Platform: { OS: "android" } },
  "expo-file-system/legacy": FileSystem,
  "expo-sharing": { isAvailableAsync: async () => true, shareAsync: async () => {} },
  "@/lib/app-config/gate-store": { isMaintenanceError: (e) => e.response.data?.code === "MAINTENANCE", reportMaintenance: (d) => (globalThis.reported = d) },
  "expo-intent-launcher": { startActivityAsync: async (action, p) => intents.push([action, p]) },
  "@/lib/api": {
    __esModule: true,
    API_BASE_URL: "https://api.example",
    getAccessToken: async () => token,
    refreshAccessTokenForDownload: async () => refreshed,
    default: fakeApi,
  },
});

let passed = 0;
const test = async (name, fn) => {
  try { await fn(); passed++; console.log("ok  ", name); }
  catch (e) { console.log("FAIL", name, "\n   ", e.message); process.exitCode = 1; }
};
const ID = "0123456789abcdef01234567";
const reset = () => { downloads.length = 0; fsOps.length = 0; intents.length = 0; };

(async () => {
  await test("uploaded file → private API path; http(s) → browser link; others refused", () => {
    assert.deepEqual(
      D.documentTarget({ _id: ID, fileUrl: "/uploads/documents/doc-1.pdf", originalFileName: "Đề cương.pdf", title: "Đề" }),
      { kind: "private", path: `/documents/${ID}/file`, key: ID, nameHint: "Đề cương.pdf" },
    );
    assert.equal(D.documentTarget({ _id: ID, fileUrl: "/uploads/documents/x", title: "Bài giảng" }).nameHint, "Bài giảng");
    assert.deepEqual(D.documentTarget({ _id: ID, fileUrl: "https://drive.example/abc", title: "t" }), { kind: "link", url: "https://drive.example/abc" });
    assert.equal(D.documentTarget({ _id: ID, fileUrl: "javascript:alert(1)", title: "t" }), null);
    assert.equal(D.documentTarget({ _id: ID, fileUrl: "", title: "t" }), null);
    assert.equal(D.documentTarget({ _id: "../x", fileUrl: "/uploads/documents/a.pdf", title: "t" }), null);
  });

  await test("refused during maintenance: said so, and the app is covered; another 503 is not maintenance", async () => {
    const open = () => F.openPrivateFile(`/documents/${ID}/file`, { cacheFolder: "x", key: ID });
    for (const [text, says, covered] of [['{"code":"MAINTENANCE","message":"m"}', /đang bảo trì/, "m"], ["<html>", /Vui lòng thử lại/, undefined]]) {
      reset();
      globalThis.reported = undefined;
      savedText = text;
      nextDownloads = [{ status: 503, headers: {} }];
      await assert.rejects(open(), says);
      assert.equal(globalThis.reported?.message, covered);
      assert.equal(fsOps.at(-1)[0], "delete");
    }
  });

  await test("upload goes to /documents/upload with classIds as repeated fields", async () => {
    await D.default.uploadDocument({
      file: { uri: "file:///a.pdf", name: "a.pdf", mimeType: "application/pdf" },
      title: "Đề cương",
      visibility: "class",
      classIds: ["c1", "c2"],
    });
    const [url, form, opts] = posts[0];
    assert.equal(url, "/documents/upload");
    assert.deepEqual(form.parts.filter((p) => p[0] === "classIds").map((p) => p[1]), ["c1", "c2"]);
    assert.deepEqual(form.parts.find((p) => p[0] === "file")[1], { uri: "file:///a.pdf", type: "application/pdf", name: "a.pdf" });
    assert.equal(opts.headers["Content-Type"], "multipart/form-data");
  });

  await test("upload errors → Vietnamese messages", () => {
    const err = (status, code) => ({ response: { status, data: code ? { code } : {} } });
    assert.match(D.documentErrorMessage(err(400, "DOCUMENT_INVALID_CLASS_IDS")), /Danh sách lớp không hợp lệ/);
    assert.match(D.documentErrorMessage(err(400, "DOCUMENT_URL_REQUIRED")), /chọn file hoặc nhập link/);
    // BE SEC-05 (191cef3): upload file checks
    assert.equal(D.documentErrorMessage(err(400, "DOCUMENT_FILE_REQUIRED")), "Vui lòng chọn file.");
    assert.equal(D.documentErrorMessage(err(400, "DOCUMENT_FILE_TYPE_UNSUPPORTED")), "Loại file không được hỗ trợ.");
    assert.match(D.documentErrorMessage(err(400, "DOCUMENT_FILE_CONTENT_MISMATCH")), /không khớp với loại file/);
    assert.match(D.documentErrorMessage(err(404)), /lớp bạn không dạy/);
    assert.match(D.documentErrorMessage(err(403)), /chi nhánh/);
    assert.match(D.documentErrorMessage(err(413)), /50 MB/);
    assert.equal(D.documentErrorMessage(err(400)), null);
    assert.equal(D.documentErrorMessage(new Error("Network Error")), null);
  });

  await test("download sends the Bearer header, never a token in the URL; name from Content-Disposition", async () => {
    reset();
    token = "old-token";
    nextDownloads = [{ status: 200, headers: { "Content-Disposition": `attachment; filename="de.pdf"; filename*=UTF-8''%C4%90%E1%BB%81%20c%C6%B0%C6%A1ng.pdf` }, mimeType: "application/pdf" }];
    const r = await F.openPrivateFile(`/documents/${ID}/file`, { cacheFolder: "documents", key: ID, nameHint: "x.pdf" });
    assert.equal(downloads.length, 1);
    assert.equal(downloads[0].url, `https://api.example/documents/${ID}/file`);
    assert.ok(!/token=/i.test(downloads[0].url));
    assert.deepEqual(downloads[0].opts.headers, { Authorization: "Bearer old-token" });
    assert.equal(r.kind, "opened");
    assert.equal(r.name, "Đề cương.pdf");
    assert.deepEqual(fsOps.find((o) => o[0] === "move"), ["move", `file:///cache/documents/${ID}.download`, `file:///cache/documents/${ID}/Đề cương.pdf`]);
    assert.equal(intents[0][1].type, "application/pdf");
  });

  await test("no Content-Disposition → original file name; photos open with an app (no viewer here)", async () => {
    reset();
    nextDownloads = [{ status: 200, headers: {}, mimeType: "image/png" }];
    const r = await F.openPrivateFile(`/documents/${ID}/file`, { cacheFolder: "documents", key: ID, nameHint: "so-do.png" });
    assert.deepEqual(r, { kind: "opened", name: "so-do.png" });
    assert.equal(intents.length, 1);
  });

  await test("expired token: refresh once and retry; no new token → ask to log in again", async () => {
    reset();
    nextDownloads = [{ status: 401, headers: {} }, { status: 200, headers: {}, mimeType: "application/pdf" }];
    await F.openPrivateFile(`/documents/${ID}/file`, { cacheFolder: "documents", key: ID, nameHint: "a.pdf" });
    assert.deepEqual(downloads.map((d) => d.opts.headers.Authorization), ["Bearer old-token", "Bearer new-token"]);

    reset();
    refreshed = null;
    nextDownloads = [{ status: 401, headers: {} }];
    await assert.rejects(
      F.openPrivateFile(`/documents/${ID}/file`, { cacheFolder: "documents", key: ID }),
      /Phiên đăng nhập đã hết hạn/,
    );
    refreshed = "new-token";
  });

  await test("404 (no right / file gone) → Vietnamese message, temp file removed", async () => {
    reset();
    nextDownloads = [{ status: 404, headers: {} }];
    await assert.rejects(
      F.openPrivateFile(`/documents/${ID}/file`, { cacheFolder: "documents", key: ID }),
      /Không tìm thấy tệp, hoặc bạn không có quyền xem tệp này/,
    );
    assert.ok(fsOps.some((o) => o[0] === "delete" && o[1] === `file:///cache/documents/${ID}.download`));
  });

  await test("submission files still show photos in the app (unchanged behaviour)", async () => {
    reset();
    nextDownloads = [{ status: 200, headers: {}, mimeType: "image/jpeg" }];
    const r = await F.openSubmissionFile(`/submissions/files/${ID}`, "bai.jpg");
    assert.equal(r.kind, "image");
    assert.equal(r.uri, `file:///cache/submission-files/${ID}/bai.jpg`);
    assert.equal(intents.length, 0);
  });

  console.log(`${passed} passed`);
  if (process.exitCode) console.log("Some tests FAILED");
})();
