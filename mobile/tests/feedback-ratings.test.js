// lib/feedback/ratings.ts: GET /feedback/my-ratings after BE ec2b7d8 (totals per
// class + period, hidden below 3 ratings) and student submit errors.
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
const E = load("lib/errors.ts", {});
const R = load("lib/feedback/ratings.ts", { "@/lib/errors": E, "@/lib/format/numbers": load("lib/format/numbers.ts", { "./date": load("lib/format/date.ts", {}) }) });

let passed = 0;
const test = async (name, fn) => {
  try { await fn(); passed++; console.log("ok  ", name); }
  catch (e) { console.log("FAIL", name, "\n   ", e.message); process.exitCode = 1; }
};

const CRIT = { teachingQuality: 4.5, communication: 4, punctuality: 5, materialPreparation: 3.8, studentInteraction: 4.2 };

(async () => {
  await test("enough ratings: averages, goodRatings, groups with comments", () => {
    const r = R.parseMyRatings({
      stats: { averageRating: 4.3, averageCriteria: CRIT },
      statsHidden: false,
      totalFeedbacks: 7,
      goodRatings: 5,
      minFeedbacksForComments: 3,
      classes: [
        { className: "Toán 9A", periodName: "HK1", totalFeedbacks: 5, averageRating: 4.4, averageCriteria: CRIT, comments: ["Cô dạy dễ hiểu", "Hay"], commentsHidden: false, statsHidden: false },
        { className: "Toán 8B", periodName: "HK1", totalFeedbacks: 2, averageRating: null, averageCriteria: null, comments: [], commentsHidden: true, statsHidden: true },
      ],
      feedbacks: [{ comment: "Cô dạy dễ hiểu", className: "Toán 9A", periodName: "HK1" }],
    });
    assert.equal(r.averageRating, 4.3);
    assert.equal(r.stats.averageRating, 4.3, "home screen still reads stats.averageRating");
    assert.equal(r.goodRatings, 5);
    assert.equal(r.totalFeedbacks, 7);
    assert.equal(r.commentCount, 2);
    assert.equal(R.highestCriteria(r.averageCriteria), 5);
    assert.equal(R.groupTitle(r.groups[0]), "Toán 9A · HK1");
    assert.equal(r.groups[1].statsHidden, true);
    assert.equal(r.groups[1].averageRating, null);
    assert.deepEqual(r.groups[1].comments, []);
  });

  await test("under 3 ratings: everything hidden shows —", () => {
    const r = R.parseMyRatings({
      stats: { averageRating: null, averageCriteria: null },
      statsHidden: true,
      totalFeedbacks: 2,
      goodRatings: null,
      minFeedbacksForComments: 3,
      classes: [{ className: "Lý 9C", totalFeedbacks: 2, averageRating: null, averageCriteria: null, comments: [], commentsHidden: true, statsHidden: true }],
      feedbacks: [],
    });
    assert.equal(r.averageRating, null);
    assert.equal(r.goodRatings, null);
    assert.equal(R.ratingText(r.averageRating), "—");
    assert.equal(R.countText(r.goodRatings), "—");
    assert.equal(R.ratingText(R.highestCriteria(r.averageCriteria)), "—");
    assert.equal(R.hiddenText(r.minFeedbacks), "Cần ít nhất 3 đánh giá để xem nhận xét/số liệu");
    assert.equal(R.groupTitle(r.groups[0]), "Lý 9C");
  });

  await test("no rating at all / unexpected body: no crash, no Invalid Date", () => {
    const r = R.parseMyRatings(undefined);
    assert.equal(r.totalFeedbacks, 0);
    assert.deepEqual(r.groups, []);
    assert.equal(r.minFeedbacks, 3);
    const s = JSON.stringify(R.parseMyRatings({ classes: [{ comments: ["a", 5, "  "] }] }));
    assert.ok(!s.includes("Invalid Date"));
    assert.deepEqual(R.parseMyRatings({ classes: [{ comments: ["a", 5, "  "] }] }).groups[0].comments, ["a"]);
  });

  await test("student submit errors → Vietnamese, list reloaded when out of date", () => {
    const err = (status, code) => ({ response: { status, data: code ? { code, message: "x" } : { message: "Not Found" } } });
    assert.deepEqual(R.feedbackErrorMessage(err(400, "FEEDBACK_PERIOD_REQUIRED")), { message: "Vui lòng chọn đợt đánh giá.", reload: false });
    assert.deepEqual(R.feedbackErrorMessage(err(400, "FEEDBACK_PERIOD_NOT_OPEN")), { message: "Đợt đánh giá chưa mở hoặc đã kết thúc.", reload: true });
    assert.deepEqual(R.feedbackErrorMessage(err(400, "FEEDBACK_CLASS_REQUIRED")), { message: "Vui lòng chọn lớp để đánh giá.", reload: false });
    assert.deepEqual(R.feedbackErrorMessage(err(400, "FEEDBACK_CLASS_NOT_IN_PERIOD")), { message: "Lớp này không thuộc đợt đánh giá đang mở.", reload: true });
    assert.deepEqual(R.feedbackErrorMessage(err(409, "FEEDBACK_ALREADY_SUBMITTED")), { message: "Bạn đã đánh giá giáo viên này trong đợt này rồi.", reload: true });
    const nf = R.feedbackErrorMessage(err(404));
    assert.match(nf.message, /Không tìm thấy giáo viên hoặc lớp/);
    assert.equal(nf.reload, true);
    assert.equal(R.feedbackErrorMessage({ isAxiosError: true, message: "Network Error" }).message, E.MSG_OFFLINE);
  });

  console.log(`${passed} passed`);
  if (process.exitCode) console.log("Some tests FAILED");
})();
