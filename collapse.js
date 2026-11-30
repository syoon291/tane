// Which of the owner's entries are collapsed, remembered on this device.
// Keys: NOTES_FOLD for the "Your notes" section (one choice for every page),
// and a note's or own idea's id for that entry (everywhere it shows). A set of
// collapsed keys lives in localStorage under FOLD_KEY; every read and write
// is in a try, so blocked storage just means everything starts expanded.
// Pure apart from the storage handed in, unit-tested under `node --test`.

export const FOLD_KEY = "tane.folds";
export const NOTES_FOLD = "your-notes";
// Mine's "My queue" section (collapsed when the key is in the set, like the rest).
export const QUEUE_FOLD = "queue";
// The Collections section in Mine (collapsed when the key is in the folds).
export const COLLECTIONS_FOLD = "collections";
// Areas' "Recent and most visited" starts collapsed: this key in the set means
// the owner opened it (app.js "unfold").
export const JUMP_OPEN = "jump-back-open";
// Enough for years of notes; the oldest choices drop off first.
export const MAX_FOLDS = 500;

// getStorage: () => a Storage (called inside the try, since touching
// localStorage itself can throw). Returns a Set of collapsed keys.
export function readFolds(getStorage) {
  try {
    const list = JSON.parse(getStorage()?.getItem(FOLD_KEY) ?? "[]");
    return new Set(Array.isArray(list) ? list.filter((k) => typeof k === "string" && k) : []);
  } catch { return new Set(); }
}

export function writeFolds(getStorage, folds) {
  try {
    getStorage()?.setItem(FOLD_KEY, JSON.stringify([...folds].slice(-MAX_FOLDS)));
    return true;
  } catch { return false; }
}

// Collapse (folded true) or expand keys; a re-collapsed key moves to the end,
// so the cap drops the oldest choices. Returns the same set.
export function setFolds(folds, keys, folded) {
  for (const k of keys) {
    folds.delete(k);
    if (folded) folds.add(k);
  }
  return folds;
}

// The one-line summary of a collapsed entry: its first non-empty line, cut
// at a word.
export function firstLine(text, max = 90) {
  const line = String(text ?? "").split("\n").map((l) => l.trim()).find(Boolean) ?? "";
  if (line.length <= max) return line;
  const cut = line.slice(0, max);
  const sp = cut.lastIndexOf(" ");
  return `${(sp > max / 2 ? cut.slice(0, sp) : cut).trimEnd()}…`;
}
