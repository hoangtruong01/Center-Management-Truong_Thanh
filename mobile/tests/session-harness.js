// Shared by the session tests: the real lib/api.ts, auth-store.ts, push.ts and
// auth-storage.ts on top of a fake server and fake phone storages.
// (Not a test: run-all.js only runs *.test.js.)
const path = require("path");
const fs = require("fs");
const ROOT = path.join(__dirname, "..");
const ts = require(path.join(ROOT, "node_modules", "typescript"));

const wait = (ms = 0) => new Promise((r) => setTimeout(r, ms));
/** Waits for `check` to be true (2 s at most). */
const until = async (check) => {
  for (let i = 0; i < 400 && !(await check()); i++) await wait(5);
};

/** server: async (method, path, body, headers) => [status, data] | "offline" */
function createPhone(server) {
  delete require.cache[require.resolve("axios")];
  const axios = require("axios");
  const log = [];
  axios.defaults.adapter = async (config) => {
    const url = config.url.replace(/^https?:\/\/[^/]+/, "");
    const body = typeof config.data === "string" ? JSON.parse(config.data) : config.data;
    const headers = { authorization: config.headers?.Authorization };
    log.push({ method: config.method, url, body, ...headers });
    const answer = await server(config.method, url, body, headers);
    const fail = (message, response) =>
      Promise.reject(new axios.AxiosError(message, response ? "ERR" : "ERR_NETWORK", config, {}, response));
    if (config.signal?.aborted) return Promise.reject(new axios.CanceledError("canceled", undefined, config));
    if (answer === "offline") return fail("Network Error");
    const [status, data] = answer;
    const response = { status, data, headers: {}, config, statusText: "" };
    return status < 400 ? response : fail(`Request failed with status code ${status}`, response);
  };

  const secure = new Map();
  const local = new Map();
  const storage = { delay: 0 };
  const disk = (map) => ({
    get: async (k) => { await wait(storage.delay); return map.get(k) ?? null; },
    set: async (k, v) => { await wait(storage.delay); map.set(k, v); },
    remove: async (k) => { map.delete(k); },
  });
  const s = disk(secure), l = disk(local);
  const AsyncStorage = { getItem: l.get, setItem: l.set, removeItem: l.remove, getAllKeys: async () => [...local.keys()] };
  const replaced = [];
  const stubs = {
    "axios": axios,
    "expo-secure-store": { getItemAsync: s.get, setItemAsync: s.set, deleteItemAsync: s.remove },
    "@react-native-async-storage/async-storage": { __esModule: true, default: AsyncStorage },
    "react-native": { Platform: { OS: "android" } },
    "expo-constants": { __esModule: true, default: { expoConfig: { extra: { eas: { projectId: "p1" } } } } },
    "expo-device": { isDevice: true },
    "expo-notifications": {
      AndroidImportance: { HIGH: 4 },
      setNotificationChannelAsync: async () => {},
      getExpoPushTokenAsync: async () => ({ data: "ExponentPushToken[phone1]" }),
    },
    "expo-router": { router: { replace: (to) => replaced.push(to) } },
    "@/lib/socket": { __esModule: true, default: { updateToken() {} } },
    "lib/config": { API_BASE_URL: "http://server" },
    "lib/network-status": { reportNetworkFailure() {}, reportNetworkSuccess() {} },
    "lib/offline/saved-copies": { copyRoute: () => null },
    "lib/offline/saved-copy-status": { savedCopies: { save() {}, remove() {}, read: async () => null }, setCopyState() {} },
  };
  const cache = {};
  const load = (rel) => {
    if (cache[rel]) return cache[rel].exports;
    const mod = (cache[rel] = { exports: {} });
    const js = ts.transpileModule(fs.readFileSync(path.join(ROOT, `${rel}.ts`), "utf8"), {
      compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020, esModuleInterop: true },
    }).outputText;
    const req = (name) => {
      if (name in stubs) return stubs[name];
      const file = name.startsWith("@/")
        ? name.slice(2)
        : name.startsWith(".") ? path.posix.join(path.posix.dirname(rel), name) : null;
      if (!file) return require(name);
      return stubs[file] ?? load(file);
    };
    new Function("require", "module", "exports", js)(req, mod, mod.exports);
    return mod.exports;
  };
  const api = load("lib/api");
  // The stores of the screens are not needed here, only the end of the requests
  stubs["lib/stores/session-reset"] = { resetSessionStores: api.abortSessionRequests };
  const { useAuthStore } = load("lib/stores/auth-store");
  const push = load("lib/push/push");
  return {
    gate: load("lib/app-config/gate-store"),
    api, push, log, storage, secure, local, replaced,
    auth: () => useAuthStore.getState(),
    /** What the phone would find after a restart. */
    saved: async () => (await api.getAuthData())?.state ?? null,
    urls: () => log.map((r) => `${r.method} ${r.url}`),
  };
}

module.exports = { createPhone, until, wait };
