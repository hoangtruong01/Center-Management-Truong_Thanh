/**
 * Kiểm nội dung hướng dẫn: `npm run check:guide`.
 * Mỗi bài phải trỏ tới một mục có trong menu của quyền đó, id không trùng, đủ chữ, `**` đi theo cặp.
 */
import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import * as lucide from "lucide-react";
import ts from "typescript";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const loaded = new Map();

/** Chạy một tệp .ts của web; `@/` là thư mục fe. */
function load(path) {
  if (loaded.has(path)) return loaded.get(path);
  const { outputText } = ts.transpileModule(readFileSync(resolve(root, `${path}.ts`), "utf8"), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  });
  const exported = {};
  new Function("exports", "require", outputText)(exported, (name) => {
    if (name === "lucide-react") return lucide;
    if (name.startsWith("@/")) return load(name.slice(2));
    throw new Error(`${path} không được import "${name}"`);
  });
  loaded.set(path, exported);
  return exported;
}

const { NAV, itemsOf } = load("lib/navigation");
const problems = [];

for (const role of Object.keys(NAV)) {
  const topics = load(`lib/guide/content/${role}`).default;
  const sections = new Set(itemsOf(role).map((item) => item.section));
  const ids = new Set();
  const report = (guide, text) => problems.push(`${role}/${guide.id || guide.title}: ${text}`);

  for (const topic of topics) {
    if (!topic.title || !topic.icon) problems.push(`${role}: nhóm "${topic.title}" thiếu tên hoặc icon`);
    if (topic.guides.length === 0) problems.push(`${role}: nhóm "${topic.title}" không có bài`);
  }
  if (new Set(topics.map((topic) => topic.title)).size < topics.length) problems.push(`${role}: trùng tên nhóm`);

  for (const guide of topics.flatMap((topic) => topic.guides)) {
    if (!/^[a-z0-9-]+$/.test(guide.id)) report(guide, "id chỉ gồm chữ thường không dấu, số và dấu gạch ngang");
    if (ids.has(guide.id)) report(guide, "trùng id");
    ids.add(guide.id);
    if (!sections.has(guide.section)) report(guide, `không có mục "${guide.section}" trong menu`);
    if (guide.steps.length === 0) report(guide, "chưa có bước nào");
    for (const text of [guide.title, guide.when, ...guide.steps, ...(guide.notes ?? [])]) {
      if (!text.trim()) report(guide, "có dòng trống");
      if (text.split("**").length % 2 === 0) report(guide, `dấu ** lẻ ở "${text}"`);
    }
  }
  process.stdout.write(`${role}: ${ids.size} bài\n`);
}

if (problems.length > 0) {
  console.error(problems.join("\n"));
  process.exit(1);
}
