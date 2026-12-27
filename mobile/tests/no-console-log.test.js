// DAT-09.MOB: no console.log in app code (app/, lib/, components/).
// Run from mobile/: npm run test:unit
const path = require("path");
const fs = require("fs");
const assert = require("assert");
const ROOT = path.join(__dirname, "..");

let passed = 0;
const test = (name, fn) => {
  try { fn(); passed++; console.log("ok  ", name); }
  catch (e) { console.log("FAIL", name, "\n   ", e.message); process.exitCode = 1; }
};

const walk = (dir, out = []) => {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) { if (e.name !== "node_modules") walk(p, out); }
    else if (/\.(ts|tsx|js|jsx)$/.test(e.name)) out.push(p);
  }
  return out;
};

test("no console.log in app/, lib/, components/", () => {
  const hits = [];
  for (const d of ["app", "lib", "components"]) {
    for (const f of walk(path.join(ROOT, d))) {
      fs.readFileSync(f, "utf8").split(/\r?\n/).forEach((line, i) => {
        if (/\bconsole\.log\s*\(/.test(line)) hits.push(`${path.relative(ROOT, f)}:${i + 1}`);
      });
    }
  }
  assert.deepStrictEqual(hits, [], `console.log found: ${hits.join(", ")}`);
});
