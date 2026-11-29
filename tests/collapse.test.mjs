import { test } from "node:test";
import assert from "node:assert/strict";
import { FOLD_KEY, MAX_FOLDS, NOTES_FOLD, readFolds, writeFolds, setFolds, firstLine } from "../collapse.js";

const memory = (init = {}) => {
  const m = new Map(Object.entries(init));
  return { getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)), raw: m };
};

test("folds round-trip through storage", () => {
  const s = memory();
  const folds = setFolds(readFolds(() => s), [NOTES_FOLD, "note-1"], true);
  assert.equal(writeFolds(() => s, folds), true);
  assert.deepEqual([...readFolds(() => s)], [NOTES_FOLD, "note-1"]);
  setFolds(folds, ["note-1"], false);
  writeFolds(() => s, folds);
  assert.deepEqual(JSON.parse(s.raw.get(FOLD_KEY)), [NOTES_FOLD]);
});

test("blocked or broken storage means everything starts expanded, and writes never throw", () => {
  const blocked = () => { throw new Error("SecurityError"); };
  assert.deepEqual([...readFolds(blocked)], []);
  assert.equal(writeFolds(blocked, new Set(["a"])), false);
  assert.deepEqual([...readFolds(() => memory({ [FOLD_KEY]: "{not json" }))], []);
  assert.deepEqual([...readFolds(() => memory({ [FOLD_KEY]: '{"a":1}' }))], []);
  assert.deepEqual([...readFolds(() => memory({ [FOLD_KEY]: '["a", 3, "", null, "b"]' }))], ["a", "b"]);
  assert.deepEqual([...readFolds(() => null)], []);
  const full = { getItem: () => null, setItem: () => { throw new Error("QuotaExceededError"); } };
  assert.equal(writeFolds(() => full, new Set(["a"])), false);
});

test("the stored list is capped, dropping the oldest choices", () => {
  const s = memory();
  const folds = setFolds(new Set(), Array.from({ length: MAX_FOLDS + 5 }, (_, i) => `k${i}`), true);
  setFolds(folds, ["k0"], true); // collapsed again: now the newest
  writeFolds(() => s, folds);
  const kept = JSON.parse(s.raw.get(FOLD_KEY));
  assert.equal(kept.length, MAX_FOLDS);
  assert.equal(kept.at(-1), "k0");
  assert.ok(!kept.includes("k1"));
});

test("firstLine: the first non-empty line, cut at a word", () => {
  assert.equal(firstLine("\n  Hello there \nsecond line"), "Hello there");
  assert.equal(firstLine(""), "");
  assert.equal(firstLine(null), "");
  assert.equal(firstLine("one two three four five", 12), "one two…");
  assert.equal(firstLine("abcdefghijklmnop", 10), "abcdefghij…");
});
