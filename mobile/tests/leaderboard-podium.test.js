// Podium of both leaderboard screens: number, cup and colours come from the
// server's rank (equal results share one: 1, 2, 2, 4), not from the place.
// Run from mobile/: npm run test:unit
const path = require("path");
const fs = require("fs");
const assert = require("assert");
const ROOT = path.join(__dirname, "..");
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), "utf8").replace(/\r\n/g, "\n");

let passed = 0;
const test = (name, fn) => {
  try { fn(); passed++; console.log("ok  ", name); }
  catch (e) { console.log("FAIL", name, "\n   ", e.message); process.exitCode = 1; }
};

test("student / teacher board: the badge shows the rank, never the place", () => {
  const src = read("app/leaderboard.tsx");
  assert.equal(src.split("const { rank } = item;").length - 1, 2, "score and attendance");
  assert.equal(src.split("                {rank}\n").length - 1, 2);
  assert.equal(src.split("{rank === 1 ? (").length - 1, 2, "cup for every first rank");
  assert.ok(!/place === [23]|\{place\}/.test(src), "place only decides the size");
});

test("admin board: no number written in the code", () => {
  const src = read("app/(tabs)/admin/leaderboard.tsx");
  assert.ok(src.includes("<Text style={styles.podiumRankText}>{item.rank}</Text>"));
  assert.ok(!/podiumRankText\}>\d</.test(src));
  assert.ok(src.includes("{item.rank === 1 && ("), "crown for every first rank");
});

console.log(`${passed} passed`);
