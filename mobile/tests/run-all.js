// Runs every tests/*.test.js in its own node process and prints a total.
// Usage (from mobile/): npm run test:unit
const fs = require("fs");
const path = require("path");
const { spawnSync } = require("child_process");

const dir = __dirname;
const files = fs.readdirSync(dir).filter((f) => f.endsWith(".test.js")).sort();
let passed = 0;
let failed = 0;
const broken = [];

for (const file of files) {
  console.log(`\n=== ${file}`);
  const res = spawnSync(process.execPath, [path.join(dir, file)], { encoding: "utf8" });
  const out = `${res.stdout ?? ""}${res.stderr ?? ""}`;
  process.stdout.write(out);
  const lines = out.split(/\r?\n/);
  passed += lines.filter((l) => /^(ok|PASS)\s/.test(l)).length;
  failed += lines.filter((l) => /^FAIL\s/.test(l)).length;
  if (res.status !== 0) broken.push(file);
}

console.log(`\n${files.length} files · ${passed} passed · ${failed} failed`);
if (broken.length) {
  console.log(`Failed files: ${broken.join(", ")}`);
  process.exit(1);
}
