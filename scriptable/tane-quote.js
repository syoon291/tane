// tane quote: a home screen widget for Scriptable (iPhone) showing Today's
// quote from tane. tane keeps widget/today.json in your private tane-data repo
// up to date (the next few days, planned ahead), and this script reads it.
//
// Set up (once):
// 1. In Scriptable, tap +, paste this whole script, name it "tane quote".
// 2. Run it (the play button). It asks for a GitHub token and keeps it in
//    Scriptable's Keychain on this phone. Use a fine-grained token that can
//    only read tane-data (Contents: Read-only).
// 3. Long-press the home screen, tap Edit › Add Widget, pick Scriptable, a
//    size, then tap the widget and choose Script: tane quote. It also works on
//    the Lock Screen (the rectangular size).
// Run it again in Scriptable to see a preview, change the token or remove it.
//
// No token or quote is ever written in this file.

const REPO = "syoon291/tane-data";
const FILE = "widget/today.json";
const APP = "https://syoon291.github.io/"; // a tap only ever opens tane itself
const KEY = "tane-widget-token";
const fm = FileManager.local();
const CACHE = fm.joinPath(fm.cacheDirectory(), "tane-widget-today.json");

const INK = Color.dynamic(new Color("#111113"), new Color("#f5f5f7"));
const SOFT = Color.dynamic(new Color("#6c6c70"), new Color("#a1a1a6"));
const BG = Color.dynamic(new Color("#fbfaf7"), new Color("#1c1c1e"));
const ACCENT = Color.dynamic(new Color("#3b6633"), new Color("#93c486"));
const serif = (size) => new Font("Georgia-Italic", size);
const pad2 = (n) => String(n).padStart(2, "0");
const todayKey = (d = new Date()) => `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;

function token() { return Keychain.contains(KEY) ? Keychain.get(KEY) : ""; }

async function askToken() {
  const a = new Alert();
  a.title = "tane-data token";
  a.message = "A fine-grained GitHub token that can read tane-data (starts with github_pat_). It stays in Scriptable's Keychain on this phone.";
  a.addSecureTextField("github_pat_…", "");
  a.addAction("Save");
  a.addCancelAction("Cancel");
  if ((await a.present()) === -1) return "";
  const t = a.textFieldValue(0).trim();
  if (!/^github_pat_[A-Za-z0-9_]{20,}$/.test(t)) {
    const bad = new Alert();
    bad.title = "That is not a fine-grained token";
    bad.message = "It should start with github_pat_.";
    bad.addAction("OK");
    await bad.present();
    return "";
  }
  Keychain.set(KEY, t);
  return t;
}

// The file from tane-data, or the last copy when GitHub cannot be reached.
// { data, error }: error is a short reason to show when there is no data.
async function load(t) {
  const cached = () => { try { return fm.fileExists(CACHE) ? JSON.parse(fm.readString(CACHE)) : null; } catch { return null; } };
  if (!t) return { data: cached(), error: "Run tane quote in Scriptable to add the token." };
  const req = new Request(`https://api.github.com/repos/${REPO}/contents/${FILE}`);
  req.headers = { Accept: "application/vnd.github.raw+json", Authorization: `Bearer ${t}`, "X-GitHub-Api-Version": "2022-11-28" };
  req.timeoutInterval = 20;
  req.onRedirect = () => null; // never follow a redirect with the token
  try {
    const text = await req.loadString();
    const code = req.response?.statusCode;
    if (code === 200) {
      let data = null;
      try { data = JSON.parse(text); } catch { /* reported below */ }
      if (data?.schema !== "tane-widget" || data.v !== 1 || !Array.isArray(data.days)) return { data: cached(), error: "tane-data's widget file is not one this script reads. Update the script from tane." };
      try { fm.writeString(CACHE, text); } catch { /* shown now, just not kept for offline */ }
      return { data, error: "" };
    }
    const why = code === 401 ? "GitHub did not accept the token. Run tane quote to change it."
      : code === 404 ? "No quotes yet. Open tane (linked to tane-data) to make them."
      : `GitHub answered ${code}.`;
    return { data: cached(), error: why };
  } catch {
    return { data: cached(), error: "Offline." };
  }
}

// Today's entry, or the latest earlier one (stale: tane has not been opened for a while).
function pick(data) {
  const key = todayKey();
  const days = (data?.days || []).filter((d) => d && typeof d.day === "string").sort((a, b) => a.day.localeCompare(b.day));
  const today = days.find((d) => d.day === key);
  if (today) return { entry: today, stale: false };
  const before = days.filter((d) => d.day < key);
  return { entry: before.at(-1) || days[0] || null, stale: true };
}

function nextRefresh(stale) {
  const d = new Date();
  if (stale) return new Date(d.getTime() + 60 * 60 * 1000);
  return new Date(d.getFullYear(), d.getMonth(), d.getDate() + 1, 0, 5);
}

function build(data, error) {
  const family = config.widgetFamily || "medium";
  const w = new ListWidget();
  const { entry, stale } = pick(data);
  const link = typeof data?.open === "string" && data.open.startsWith(APP) ? data.open : "";
  if (link) w.url = link;
  w.refreshAfterDate = nextRefresh(stale || !entry);

  const str = (v) => (typeof v === "string" ? v : "");
  const words = entry ? (str(entry.quote?.text) || str(entry.take) || str(entry.claim)) : "";
  const by = entry ? (entry.quote ? str(entry.quote.creator) || str(entry.quote.video) : str(entry.take) ? "Claude's take" : "") : "";

  if (family === "accessoryInline") {
    w.addText(words ? `“${words}”` : "tane");
    return w;
  }
  if (family === "accessoryRectangular") {
    const q = w.addText(words ? `“${words}”` : error || "tane");
    q.font = serif(13);
    q.minimumScaleFactor = 0.7;
    if (by) { const b = w.addText(by); b.font = Font.systemFont(11); b.lineLimit = 1; }
    return w;
  }
  if (family === "accessoryCircular") {
    const t = w.addText("tane");
    t.font = Font.semiboldSystemFont(12);
    t.centerAlignText();
    return w;
  }

  w.backgroundColor = BG;
  const small = family === "small";
  w.setPadding(small ? 14 : 16, 16, small ? 14 : 16, 16);

  const head = w.addText(stale && entry ? "tane · open to refresh" : "tane · Today");
  head.font = Font.semiboldSystemFont(11);
  head.textColor = ACCENT;
  head.lineLimit = 1;
  w.addSpacer(6);

  if (!entry) {
    const e = w.addText(error || "No quotes yet. Open tane to make them.");
    e.font = Font.systemFont(13);
    e.textColor = SOFT;
    return w;
  }

  const q = w.addText(entry.quote ? `“${words}”` : words);
  q.font = entry.quote ? serif(small ? 14 : family === "large" ? 20 : 16) : Font.systemFont(small ? 13 : 15);
  q.textColor = INK;
  q.minimumScaleFactor = 0.6;
  w.addSpacer();

  if (by) {
    const b = w.addText(entry.quote ? `— ${by}` : by);
    b.font = Font.mediumSystemFont(11);
    b.textColor = SOFT;
    b.lineLimit = 1;
  }
  if (!small && entry.claim && entry.quote) {
    const c = w.addText(entry.claim);
    c.font = Font.systemFont(11);
    c.textColor = SOFT;
    c.lineLimit = family === "large" ? 3 : 1;
  }
  return w;
}

async function menu() {
  const a = new Alert();
  a.title = "tane quote";
  a.message = token() ? "The token is saved on this phone." : "No token yet.";
  a.addAction("Preview the widget");
  a.addAction(token() ? "Change the token" : "Add the token");
  if (token()) a.addDestructiveAction("Remove the token");
  a.addCancelAction("Done");
  return a.present();
}

if (config.runsInWidget) {
  const { data, error } = await load(token());
  Script.setWidget(build(data, error));
} else {
  if (!token()) await askToken();
  const choice = await menu();
  if (choice === 1) await askToken();
  else if (choice === 2) { Keychain.remove(KEY); fm.fileExists(CACHE) && fm.remove(CACHE); }
  else if (choice === 0) {
    const { data, error } = await load(token());
    await build(data, error).presentMedium();
  }
}
Script.complete();
