// UXM-12.MOB: shared colours, one icon and one colour per subject, and the
// bottom bar: every tab has its words, the background sits under the open tab.
// Run from mobile/: npm run test:unit
const path = require("path");
const fs = require("fs");
const assert = require("assert");
const React = require("react");
const ROOT = path.join(__dirname, "..");
const ts = require(path.join(ROOT, "node_modules", "typescript"));
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), "utf8").replace(/\r\n/g, "\n");
const load = (rel, stubs = {}) => {
  const js = ts.transpileModule(read(rel), {
    fileName: rel,
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2019, jsx: ts.JsxEmit.ReactJSX, esModuleInterop: true },
  }).outputText;
  const mod = { exports: {} };
  new Function("require", "module", "exports", js)((id) => stubs[id] || require(id), mod, mod.exports);
  return mod.exports;
};
const glyphs = (font) => require(path.join(ROOT, `node_modules/@expo/vector-icons/build/vendor/react-native-vector-icons/glyphmaps/${font}.json`));

const theme = load("lib/theme/colors.ts");
const { colors, tones } = theme;
const S = load("lib/constants/subjects.ts");

const luminance = (hex) => {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
const contrast = (a, b) => {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
};

let passed = 0;
const test = (name, fn) => {
  try { fn(); passed++; console.log("ok  ", name); }
  catch (e) { console.log("FAIL", name, "\n   ", e.message); process.exitCode = 1; }
};

test("subjects: a colour and an icon each, none shared; the rest is gray", () => {
  const own = ["Toán", "Tiếng Anh", "Vật lý", "Hóa học", "Sinh học", "Ngữ văn", "Lịch sử", "Địa lý"].map(S.getSubjectStyle);
  assert.equal(new Set(own.map((s) => s.color)).size, 8);
  assert.equal(new Set(own.map((s) => s.icon)).size, 8);
  assert.deepEqual(S.getSubjectStyle("Toán"), { color: "#1D4ED8", soft: "#E4ECFF", icon: "sigma" });
  const other = S.getSubjectStyle("Âm nhạc");
  assert.equal(other.color, colors.gray);
  assert.equal(other.soft, colors.graySoft);
  const font = glyphs("MaterialCommunityIcons");
  for (const { icon } of [...own, other]) assert.ok(icon in font, icon);
});

test("words stay readable: 4.5 on the pale tile and for white on the colour", () => {
  const pairs = [...S.SUBJECTS.map(S.getSubjectStyle), ...Object.entries(tones).filter(([t]) => t !== "sun").map(([, v]) => v)];
  for (const { color, soft } of pairs) {
    assert.ok(contrast(color, soft) >= 4.5, `${color} on ${soft}: ${contrast(color, soft).toFixed(2)}`);
    assert.ok(contrast("#FFFFFF", color) >= 4.5, `white on ${color}: ${contrast("#FFFFFF", color).toFixed(2)}`);
  }
  assert.ok(contrast(colors.muted, colors.white) >= 4.5);
  assert.ok(contrast(colors.brandDark, colors.brandSoft) >= 4.5);
  assert.ok(contrast(colors.white, colors.brand) >= 4.5);
  for (const soft of [colors.page, colors.graySoft]) assert.ok(contrast(colors.muted, soft) >= 4.5, `muted on ${soft}`);
  for (const text of [theme.dark.text, theme.dark.muted, colors.sun]) assert.ok(contrast(text, theme.dark.card) >= 4.5, `${text} on dark`);
});

// ---- the bottom bar, as the layout describes it for each role ----
const Tabs = (props) => props.children;
Tabs.Screen = () => null;
const TabPill = () => null;
const bar = (role, { overdue = 0, unread = 0, bottom = 0 } = {}) => {
  const none = () => {};
  const requests = Array.from({ length: overdue }, () => ({ status: "overdue" }));
  const Layout = load("app/(tabs)/_layout.tsx", {
    "expo-router": { Tabs, Redirect: () => null },
    "react-native": { View: "View", Text: "Text", TouchableOpacity: "Touch", ActivityIndicator: "Wait", Appearance: { getColorScheme: () => "light" }, StyleSheet: { create: (s) => s } },
    "react-native-safe-area-context": { useSafeAreaInsets: () => ({ top: 0, bottom, left: 0, right: 0 }) },
    "@expo/vector-icons": { Ionicons: "Ionicons" },
    "@/lib/stores": {
      useAuthStore: () => ({ isAuthenticated: true, isLoading: false, mustChangePassword: false, user: { role } }),
      useNotificationsStore: () => ({ unreadCount: unread }),
      usePaymentRequestsStore: () => ({ myRequests: [], childrenRequests: [{ requests }] }),
    },
    "@/lib/stores/ui-store": { useUiStore: () => ({ theme: "light" }) },
    "@/lib/navigation/go-back": { goBack: none },
    "@/lib/offline/use-attendance-sync": { useAttendanceSync: none },
    "@/lib/children/use-child-access": { useChildAccess: none },
    "@/lib/offline/use-prefetch-schedule": { usePrefetchSchedule: none },
    "@/lib/payments/use-pending-payments-check": { usePendingPaymentsCheck: none },
    "@/lib/notifications/use-notifications-realtime": { useNotificationsRealtime: none },
    "@/lib/push/use-push": { usePushSetup: none },
    "@/components/ui/icons": { DuoIcon: "DuoIcon" },
    "@/components/navigation/TabPill": { TabPill },
    "@/lib/theme/colors": theme,
  }).default;
  const tabs = Layout();
  const screens = React.Children.toArray(tabs.props.children).map((s) => s.props);
  const shown = screens.filter((s) => s.options.href !== null);
  const common = (name) => tabs.props.screenOptions({ route: { name } });
  return { screens, shown, common, pill: (name) => common(name).tabBarBackground().props };
};
const ROLES = {
  student: ["Trang chủ", "Lịch học", "Chat", "Thông báo", "Tài khoản"],
  parent: ["Trang chủ", "Lịch học", "Học phí", "Chat", "Thông báo", "Tài khoản"],
  teacher: ["Trang chủ", "Lịch dạy", "Chat", "Thông báo", "Tài khoản"],
  admin: ["Quản lý", "Lịch học", "Thông báo", "Tài khoản"],
};

test("every tab of every role has words and an icon with two drawings", () => {
  const font = glyphs("Ionicons");
  for (const [role, labels] of Object.entries(ROLES)) {
    const { shown, common } = bar(role);
    assert.deepEqual(shown.map((s) => s.options.title), labels, role);
    assert.notEqual(common("profile").tabBarShowLabel, false);
    assert.equal(common("profile").tabBarLabelStyle.fontSize, 12);
    for (const s of shown) {
      const { name } = s.options.tabBarIcon({ color: "#000" }).props.children[0].props;
      assert.ok(name in font && `${name}-outline` in font, name);
    }
  }
});

test("the background is under the open tab, and nowhere on a screen without a tab", () => {
  for (const role of Object.keys(ROLES)) {
    const { shown, screens, pill } = bar(role);
    shown.forEach((s, i) => {
      assert.equal(pill(s.name).index, i, `${role} ${s.name}`);
      assert.equal(pill(s.name).count, shown.length, role);
    });
    for (const s of screens.filter((x) => !shown.includes(x))) assert.equal(pill(s.name).index, -1, `${role} ${s.name}`);
  }
});

test("each tab keeps its own item style (lost in screenOptions once a screen has href)", () => {
  for (const s of bar("parent").shown) assert.deepEqual(s.options.tabBarItemStyle, { marginHorizontal: -5 }, s.name);
});

test("numbers on tabs: overdue fees and unread news, 9+ from ten", () => {
  const badge = (b, name) => {
    const icon = b.shown.find((s) => s.name === name).options.tabBarIcon({ color: "#000" }).props.children[1];
    return icon ? icon.props.children.props.children : null;
  };
  const b = bar("parent", { overdue: 3, unread: 12 });
  assert.equal(badge(b, "payments"), 3);
  assert.equal(badge(b, "notifications"), "9+");
  assert.ok(!badge(bar("parent"), "payments"));
});

test("the bar stays above the phone's own buttons", () => {
  const height = (bottom) => bar("student", { bottom }).common("index").tabBarStyle;
  assert.equal(height(48).paddingBottom, 48);
  assert.equal(height(48).height - height(48).paddingBottom - height(48).paddingTop, 52);
  assert.equal(height(0).height - height(0).paddingBottom - height(0).paddingTop, 52);
});

test("moving parts ask the phone whether less motion is wanted", () => {
  for (const f of ["components/navigation/TabPill.tsx", "components/ui/PressScale.tsx", "components/home/TodayStrip.tsx"]) assert.match(read(f), /useReducedMotion\(\)/, f);
});

test("no emoji left in the app: every icon is drawn", () => {
  const walk = (dir) =>
    fs.readdirSync(path.join(ROOT, dir), { withFileTypes: true }).flatMap((d) =>
      d.isDirectory() ? walk(`${dir}/${d.name}`) : /\.tsx?$/.test(d.name) ? [`${dir}/${d.name}`] : [],
    );
  const emoji = /(?![©®])[\p{Extended_Pictographic}\u{1F1E6}-\u{1F1FF}]/u;
  const left = ["app", "components", "lib"].flatMap(walk).flatMap((f) =>
    read(f).split("\n").flatMap((line, i) => (emoji.test(line) ? [`${f}:${i + 1}`] : [])),
  );
  assert.deepEqual(left, []);
});

// Screens already moved to lib/theme/colors.ts; add the next ones here. Black is for shadows.
const MOVED = [
  "app/(tabs)/payments.tsx", "components/PaymentModal.tsx", "components/SavedCopyNote.tsx",
  "app/(tabs)/classes.tsx", "components/SearchBar.tsx",
  "components/assignments/ui.tsx", "components/assignments/files.tsx", "lib/assignments/api.ts",
  "app/assignments/index.tsx", "app/assignments/form.tsx", "app/assignments/[id].tsx",
  "app/assignments/submissions/[id].tsx", "app/assignments/grade/[submissionId].tsx",
  "lib/makeup/requests.ts", "components/approvals/TypePill.tsx",
  "app/attendance/index.tsx", "app/attendance/alerts.tsx",
  "app/grades/index.tsx", "app/grades/[id].tsx", "app/grades/teacher-grading.tsx",
  "app/(tabs)/materials.tsx", "app/(tabs)/index.tsx",
  ...fs.readdirSync(path.join(ROOT, "components/home")).map((f) => `components/home/${f}`),
  "app/(tabs)/schedule.tsx", "components/ChildSelector.tsx", "components/PendingAttendanceBanner.tsx",
  "app/payment-result.tsx", "components/ui/DoneLayer.tsx", "components/ui/DoneScreen.tsx", "components/ui/Leaving.tsx",
  "app/(tabs)/profile.tsx", "components/push/PushSettingsRow.tsx", "components/push/PushPromptCard.tsx",
  "app/(tabs)/notifications.tsx", "components/LoadMoreFooter.tsx", "lib/notifications/type-config.ts",
  ...fs.readdirSync(path.join(ROOT, "components/schedule")).map((f) => `components/schedule/${f}`),
  ...fs.readdirSync(path.join(ROOT, "lib/schedule")).map((f) => `lib/schedule/${f}`),
];
test("moved screens write no colour codes of their own", () => {
  const left = MOVED.flatMap((f) =>
    read(f).split("\n").flatMap((line, i) => (/#[0-9a-f]{3,8}\b/i.test(line) && !/shadowColor: "#000"/.test(line) ? [`${f}:${i + 1} ${line.trim()}`] : [])),
  );
  assert.deepEqual(left, []);
});

test("IconText: the text's margins move to the row, the icon takes the text's colour", () => {
  const { IconText } = load("components/ui/IconText.tsx", {
    "react-native": { View: "View", Text: "Text", StyleSheet: { create: (x) => x, flatten: (x) => Object.assign({}, ...[x].flat(9).filter(Boolean)) } },
    "@/lib/theme/colors": { colors },
    "./icons": { DuoIcon: "DuoIcon", IconTile: "IconTile" },
  });
  const look = (props) => {
    const row = IconText({ children: "Cơ sở Một", ...props });
    const [icon, text] = row.props.children;
    const flat = (x) => Object.assign({}, ...[x].flat(9).filter(Boolean));
    return { row: flat(row.props.style), icon, text: flat(text.props.style), words: text.props.children };
  };
  const chosen = look({ icon: "business", style: [{ color: "#374151", marginBottom: 12, fontSize: 14 }, true && { color: "#059669" }] });
  assert.equal(chosen.icon.props.color, "#059669");
  assert.equal(chosen.row.marginBottom, 12);
  assert.ok(!("marginBottom" in chosen.text));
  assert.equal(chosen.text.fontSize, 14);
  assert.equal(chosen.words, "Cơ sở Một");
  const title = look({ icon: "wallet", tone: "green", style: { color: "#1F2937" } });
  assert.equal(title.icon.type, "IconTile");
  assert.equal(title.icon.props.tone, "green");
});

console.log(`\n${passed} passed`);
