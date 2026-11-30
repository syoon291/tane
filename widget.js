// The home screen widget (wave 7). A web app cannot put a widget on the iPhone
// home screen, so the widget is a Scriptable script (scriptable/tane-quote.js)
// that reads a small file tane keeps in tane-data, widget/today.json: Today's
// idea and its quote for the next few days (today.js planAhead), so the widget
// shows the day's quote even before tane is opened that day, and Today shows
// the same one. Pure functions (no DOM, no IndexedDB), unit-tested.
//
// The file (schema "tane-widget", v 1):
//   { schema, v, generatedAt, open: "<app url>#today",
//     days: [{ day: "YYYY-MM-DD", ideaId, claim, area, theme,
//              quote: { text, creator, video } | null,
//              take: "<Claude's take>" | null }] }
// One entry per planned day, in order. `quote` is the one Today shows that day
// (today.js dayContent); an idea without a quote carries Claude's take instead.
import { dayContent } from "./today.js";

export const WIDGET_SCHEMA = "tane-widget";
export const WIDGET_V = 1;
export const SCRIPT_PATH = "scriptable/tane-quote.js";

// The app's address for the widget's tap: this page without query or hash.
export function appLink(loc) {
  if (!loc || !/^https:$/.test(loc.protocol || "")) return "";
  return `${loc.origin}${loc.pathname}#today`;
}

// One planned day as the widget shows it, or null when its idea is gone.
export function widgetDay(ix, rec) {
  const c = dayContent(ix, rec?.ideaId, rec?.id);
  if (!c) return null;
  const v = c.video;
  return {
    day: rec.id,
    ideaId: c.idea.id,
    claim: c.idea.claim,
    area: c.area?.name ?? "",
    theme: c.theme?.name ?? "",
    quote: c.quote ? { text: c.quote.text, creator: v?.creator ?? "", video: v?.title ?? "" } : null,
    take: c.quote ? null : c.take?.take ?? null,
  };
}

// The file's content without its time, so an unchanged plan is not written again.
export function widgetBody(ix, plan, open) {
  return { schema: WIDGET_SCHEMA, v: WIDGET_V, open: open || "", days: (plan || []).map((r) => widgetDay(ix, r)).filter(Boolean) };
}

// The file's text: the body, stamped with the time it was made.
export function widgetText(body, now = new Date()) {
  return JSON.stringify({ schema: body.schema, v: body.v, generatedAt: now.toISOString(), open: body.open, days: body.days }, null, 2);
}

// A short stable fingerprint of a body (FNV-1a over its JSON), kept on the
// device to skip writing a file that would not change.
export function bodyKey(body) {
  let h = 0x811c9dc5;
  for (const c of JSON.stringify(body)) { h ^= c.codePointAt(0); h = Math.imul(h, 0x01000193) >>> 0; }
  return h.toString(16);
}
