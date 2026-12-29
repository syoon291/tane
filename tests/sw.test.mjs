import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";

const script = readFileSync(new URL("../sw.js", import.meta.url), "utf8");
const scope = "https://pages.example/projects/tane/";
const urlOf = (req) => new URL(req.url ?? req, scope).href;

// Run the real classic worker with a shared origin, no network and a manual clock.
function worker(network = async () => { throw new Error("offline"); }) {
  const handlers = {};
  const self = {
    registration: { scope },
    skipWaiting: async () => { self.ready = true; },
    addEventListener: (type, fn) => { handlers[type] = fn; },
    clients: { claim: async () => { self.claimed = true; } },
  };
  const stores = new Map();
  const caches = {
    keys: async () => [...stores.keys()],
    delete: async (key) => stores.delete(key),
    async open(key) {
      if (!stores.has(key)) stores.set(key, new Map());
      const files = stores.get(key);
      return {
        async addAll(requests) {
          for (const req of requests) {
            assert.equal(req.cache, "reload");
            assert.ok(req.url.startsWith(scope));
            files.set(req.url, new Response("installed"));
          }
        },
        async match(req, { ignoreSearch } = {}) {
          const url = urlOf(req);
          if (!ignoreSearch) return files.get(url)?.clone();
          for (const [key, res] of files) {
            if (key.split("?")[0] === url.split("?")[0]) return res.clone();
          }
        },
        async put(req, res) { files.set(urlOf(req), res); },
      };
    },
    // An unscoped lookup can pick up a sibling's response for the very same URL.
    async match(req, options) {
      for (const key of stores.keys()) {
        const hit = await (await caches.open(key)).match(req, options);
        if (hit) return hit;
      }
    },
  };
  let alarm;
  const calls = [];
  const current = runInNewContext(script + "\nCACHE", {
    self, caches, URL, Response, location: new URL("sw.js", scope),
    Request: class extends Request { constructor(path, opts) { super(urlOf(path), opts); } },
    fetch(req, options) { calls.push([req.url, options.cache]); return network(); },
    setTimeout(fn, ms) { alarm = { fn, ms }; return alarm; },
    clearTimeout(id) { if (id === alarm) alarm = null; },
  }, { filename: "sw.js" });
  const pending = [];
  const waitUntil = (job) => pending.push(job);
  return {
    current, caches, calls, self,
    async seed(key, path, body) { await (await caches.open(key)).put(path, new Response(body)); },
    async cached(key, path) {
      const cache = await caches.open(key);
      return (await cache.match(path))?.text();
    },
    install() { handlers.install({ waitUntil }); return Promise.all(pending); },
    activate() { handlers.activate({ waitUntil }); return Promise.all(pending); },
    request(path, { method = "GET", mode = "same-origin" } = {}) {
      const request = { url: urlOf(path), method, mode };
      let result;
      handlers.fetch({ request, waitUntil, respondWith(promise) { result = promise; } });
      return result;
    },
    timeout() { assert.equal(alarm.ms, 2500); alarm.fn(); },
    async done() {
      // A late network response can extend the event again to cache its copy.
      for (const job of pending) await job;
      assert.ok(!alarm);
    },
  };
}

test("installation reloads the app, demo and account modules within Tane's scope", async () => {
  const sw = worker();
  await sw.install();
  assert.equal(sw.self.ready, true);
  for (const path of ["./", "index.html", "app.js", "account-view.js", "styles.css", "demo/library.json"]) {
    assert.equal(await sw.cached(sw.current, path), "installed");
  }
});

test("activation retires only older numbered Tane caches on the shared origin", async () => {
  const sw = worker();
  const version = Number(/^tane-v(\d+)$/.exec(sw.current)?.[1]);
  const keep = [
    sw.current, `tane-v${version + 1}`, "tane-v1000", "other-v1", "other-tane-v1",
    "tane", "tane-v", "tane-images", "tane-v1-extra", "tane-v1.5", "tane-v01", "Tane-v1",
  ];
  for (const key of [...keep, "tane-v0", "tane-v1", "tane-v9", `tane-v${version - 1}`]) await sw.caches.open(key);
  await sw.activate();
  assert.deepEqual(await sw.caches.keys(), keep);
  assert.ok(version > 15);
  assert.equal(sw.self.claimed, true);
});

test("out-of-scope paths, other origins and non-GETs bypass the worker", async () => {
  const sw = worker();
  for (const path of ["/", "../sibling/app.js", "../tane-extra/app.js", "/tane/app.js", "https://other.example/projects/tane/app.js"]) {
    assert.equal(sw.request(path), undefined, path);
  }
  assert.equal(sw.request("../sibling/", { mode: "navigate" }), undefined);
  assert.equal(sw.request("index.html", { method: "POST" }), undefined);
  assert.deepEqual(sw.calls, []);
  assert.deepEqual(await sw.caches.keys(), []);
});

test("offline hits and navigation fallback read only the current cache, ignoring query strings", async () => {
  const sw = worker();
  for (const key of ["sibling", "tane-v1", sw.current]) {
    await sw.seed(key, "app.js", key + " script");
    await sw.seed(key, "index.html", key + " shell");
  }
  assert.equal(await (await sw.request("app.js?v=2")).text(), sw.current + " script");
  await sw.seed(sw.current, "styles.css?v=1", "runtime copy");
  assert.equal(await (await sw.request("styles.css?v=2")).text(), "runtime copy");
  await sw.seed(sw.current, "./", "cached start page");
  assert.equal(await (await sw.request("./?demo=1", { mode: "navigate" })).text(), "cached start page");
  const page = await sw.request("deep/link?demo=1", { mode: "navigate" });
  assert.equal(await page.text(), sw.current + " shell");
  await sw.done();
});

test("an offline miss returns a network error, never a sibling file or HTML for an asset", async () => {
  const sw = worker();
  await sw.seed("sibling", "index.html", "another shell");
  await sw.seed("sibling", "app.js", "another script");
  assert.equal((await sw.request("missing", { mode: "navigate" })).type, "error");
  await sw.seed(sw.current, "index.html", "own shell");
  assert.equal((await sw.request("app.js")).type, "error");
  await sw.done();
});

test("the network wins and refreshes only Tane's cache on 200", async () => {
  const sw = worker(async () => new Response("fresh"));
  await sw.seed("sibling", "app.js", "unchanged");
  await sw.seed(sw.current, "app.js", "old");
  assert.equal(await (await sw.request("app.js")).text(), "fresh");
  await sw.done();
  assert.deepEqual(sw.calls, [[urlOf("app.js"), "no-cache"]]);
  assert.deepEqual(await sw.caches.keys(), ["sibling", sw.current]);
  assert.equal(await sw.cached(sw.current, "app.js"), "fresh");
  assert.equal(await sw.cached("sibling", "app.js"), "unchanged");
});

test("a stalled request serves the cached copy at 2.5 seconds and still saves a late response", async () => {
  const net = Promise.withResolvers();
  const sw = worker(() => net.promise);
  await sw.seed(sw.current, "styles.css", "cached");
  const result = sw.request("styles.css");
  sw.timeout();
  assert.equal(await (await result).text(), "cached");
  net.resolve(new Response("updated"));
  await sw.done();
  assert.equal(await sw.cached(sw.current, "styles.css"), "updated");
});

test("a stalled navigation uses Tane's own shell even when another cache has the exact URL", async () => {
  const net = Promise.withResolvers();
  const sw = worker(() => net.promise);
  await sw.seed("sibling", "deep/link", "wrong page");
  await sw.seed("sibling", "index.html", "wrong shell");
  await sw.seed(sw.current, "index.html", "own shell");
  const result = sw.request("deep/link", { mode: "navigate" });
  sw.timeout();
  assert.equal(await (await result).text(), "own shell");
  net.reject(new Error("offline"));
  await sw.done();
});

test("a timeout without a hit waits for the network and does not cache an HTTP error", async () => {
  const net = Promise.withResolvers();
  const sw = worker(() => net.promise);
  const result = sw.request("missing", { mode: "navigate" });
  sw.timeout();
  await new Promise(setImmediate);
  net.resolve(new Response("unavailable", { status: 503 }));
  assert.equal((await result).status, 503);
  await sw.done();
  assert.equal(await sw.cached(sw.current, "missing"), undefined);
});
