import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { parseLibrary, buildIndex } from "../library.js";
import { planAhead, dayContent } from "../today.js";
import { appLink, widgetDay, widgetBody, widgetText, bodyKey, WIDGET_SCHEMA } from "../widget.js";

const raw = JSON.parse(readFileSync(new URL("../demo/library.json", import.meta.url), "utf8"));
const ix = buildIndex(parseLibrary(JSON.stringify(raw)).library);
const mine = { about: () => ({ notes: [], ideas: [] }), mark: () => null, visit: () => null };
const KEY = "2026-12-01";

test("appLink opens Today on the published app, never on an http page", () => {
  assert.equal(appLink({ protocol: "https:", origin: "https://example.github.io", pathname: "/tane/" }), "https://example.github.io/tane/#today");
  assert.equal(appLink({ protocol: "http:", origin: "http://localhost:8000", pathname: "/" }), "");
  assert.equal(appLink(null), "");
});

test("each planned day carries the quote Today shows that day", () => {
  const { plan } = planAhead(ix, mine, [], KEY);
  const body = widgetBody(ix, plan, "https://example.github.io/tane/#today");
  assert.equal(body.schema, WIDGET_SCHEMA);
  assert.equal(body.days.length, plan.length);
  for (const [k, d] of body.days.entries()) {
    const c = dayContent(ix, plan[k].ideaId, plan[k].id);
    assert.equal(d.day, plan[k].id);
    assert.equal(d.claim, c.idea.claim);
    assert.equal(d.quote?.text ?? null, c.quote?.text ?? null);
    if (d.quote) { assert.equal(d.take, null); assert.equal(d.quote.creator, c.video.creator); }
    else assert.equal(d.take, c.take?.take ?? null);
  }
  assert.ok(body.days.some((d) => d.quote));
});

test("an idea without quotes carries Claude's take; a missing idea is left out", () => {
  const noQuote = ix.activeIdeas().find((i) => !ix.videosOf(i.id).some((v) => v?.quotes.length) && ix.perspectiveOf(i.id));
  if (noQuote) {
    const d = widgetDay(ix, { id: KEY, ideaId: noQuote.id });
    assert.equal(d.quote, null);
    assert.equal(d.take, ix.perspectiveOf(noQuote.id).take);
  }
  assert.equal(widgetDay(ix, { id: KEY, ideaId: "idea-nope" }), null);
  assert.equal(widgetBody(ix, [{ id: KEY, ideaId: "idea-nope" }], "").days.length, 0);
});

test("the fingerprint ignores the time; the text carries it", () => {
  const { plan } = planAhead(ix, mine, [], KEY);
  const a = widgetBody(ix, plan, ""), b = widgetBody(ix, plan, "");
  assert.equal(bodyKey(a), bodyKey(b));
  assert.notEqual(bodyKey(a), bodyKey(widgetBody(ix, plan.slice(1), "")));
  const file = JSON.parse(widgetText(a, new Date("2026-12-01T06:00:00Z")));
  assert.equal(file.generatedAt, "2026-12-01T06:00:00.000Z");
  assert.deepEqual(file.days, a.days);
});

test("the Scriptable script reads only the widget file and holds no token", () => {
  const src = readFileSync(new URL("../scriptable/tane-quote.js", import.meta.url), "utf8");
  assert.match(src, /const FILE = "widget\/today\.json"/);
  assert.match(src, /schema !== "tane-widget"/);
  assert.doesNotMatch(src, /github_pat_[A-Za-z0-9_]{20,}/);
  assert.match(src, /Keychain\.set\(KEY/);
  assert.match(src, /req\.onRedirect = \(\) => null/, "the token never follows a redirect");
  assert.match(src, /data\.open\.startsWith\(APP\)/, "a tap only opens tane itself");
});
