// lib/photos.ts — run from mobile/: npm run test:unit
const fs = require("fs");
const path = require("path");
const assert = require("assert");
const ts = require("typescript");
const js = ts.transpileModule(fs.readFileSync(path.join(__dirname, "..", "lib/photos.ts"), "utf8"), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020, esModuleInterop: true },
}).outputText;

let asked;
let answer;
const open = async (options) => { asked = options; return answer; };
const picker = {
  UIImagePickerPreferredAssetRepresentationMode: { Compatible: "compatible" },
  launchImageLibraryAsync: open,
  launchCameraAsync: open,
};
const mod = { exports: {} };
new Function("require", "module", "exports", js)(() => picker, mod, mod.exports);
const { pickLibraryPhotos, takeCameraPhoto } = mod.exports;

let passed = 0;
const test = async (name, fn) => {
  try { await fn(); passed++; console.log("ok  ", name); }
  catch (e) { console.log("FAIL", name, "\n   ", e.message); process.exitCode = 1; }
};

(async () => {
  await test("library: asks iOS for JPG, compressed, up to the room left", async () => {
    answer = { canceled: false, assets: [{ uri: "file:///a.jpg", fileName: "IMG_1.jpg", mimeType: "image/jpeg", fileSize: 9, width: 1 }] };
    assert.deepEqual(await pickLibraryPhotos(3), [{ uri: "file:///a.jpg", name: "IMG_1.jpg", mimeType: "image/jpeg", size: 9 }]);
    assert.equal(asked.preferredAssetRepresentationMode, "compatible");
    assert.equal(asked.selectionLimit, 3);
    assert.ok(asked.quality < 1);
  });
  await test("a photo iOS still gives as HEIC is passed on, not dropped", async () => {
    answer = { canceled: false, assets: [{ uri: "file:///b.heic", fileName: "IMG_2.heic", mimeType: "image/heic", fileSize: 9 }] };
    assert.equal((await pickLibraryPhotos(1))[0].mimeType, "image/heic");
  });
  await test("cancelled: null", async () => {
    answer = { canceled: true, assets: null };
    assert.equal(await pickLibraryPhotos(1), null);
    assert.equal(await takeCameraPhoto(), null);
  });
  console.log(`\n${passed} passed`);
})();
