// Memorizing verses (wave 5): a card per verse, spaced repetition, and the
// first-letter hint. Pure functions (no DOM, no IndexedDB), so they run
// under `node --test`.
//
// verseCards (owner store, synced and backed up):
//   { id: <ref key>, reference, step, due: "YYYY-MM-DD", reviews, lapses, addedAt, lastAt? }
// step counts the reviews got right in a row (capped): "Got it" waits
// INTERVALS[step] days and moves up a step, "Not yet" starts over and comes
// back tomorrow. Days are the phone's local days (today.js dayKey).
import { dayKey } from "./today.js";

export const INTERVALS = [1, 3, 7, 14, 30, 60, 120];
// How the review hides the words: the first letter of each word, or nothing.
export const MODES = { letters: "First letters", blank: "From memory" };

export function addDays(key, n) {
  const [y, m, d] = String(key).split("-").map(Number);
  return dayKey(new Date(y, m - 1, d + n));
}

export function newCard(key, reference, now = new Date()) {
  return { id: key, reference, step: 0, due: dayKey(now), reviews: 0, lapses: 0, addedAt: now.toISOString() };
}

// The card after one review. got: the owner said it right.
export function grade(card, got, now = new Date()) {
  const today = dayKey(now);
  const step = Number.isInteger(card.step) && card.step >= 0 ? card.step : 0;
  const base = { ...card, reviews: (card.reviews || 0) + 1, lastAt: now.toISOString() };
  if (!got) return { ...base, step: 0, lapses: (card.lapses || 0) + 1, due: addDays(today, 1) };
  return { ...base, step: Math.min(step + 1, INTERVALS.length), due: addDays(today, INTERVALS[Math.min(step, INTERVALS.length - 1)]) };
}

// The cards due today (or overdue), the longest waiting first.
export function dueCards(cards = [], now = new Date()) {
  const today = dayKey(now);
  return cards.filter((c) => typeof c.due === "string" && c.due <= today).sort((a, b) => a.due.localeCompare(b.due) || String(a.reference).localeCompare(String(b.reference), undefined, { numeric: true }));
}

// "In 3 days", "Tomorrow", "Today", for a card's next review.
export function dueLabel(card, now = new Date()) {
  const today = dayKey(now);
  if (!card?.due || card.due <= today) return "Due today";
  const [y, m, d] = card.due.split("-").map(Number);
  const [ty, tm, td] = today.split("-").map(Number);
  const days = Math.round((new Date(y, m - 1, d) - new Date(ty, tm - 1, td)) / 86400000);
  return days === 1 ? "Next: tomorrow" : `Next: in ${days} days`;
}

// How well a card is known, in words (never a number alone).
export function strength(card) {
  const s = card?.step || 0;
  return s === 0 ? "Learning" : s < 3 ? "Getting there" : s < 5 ? "Knows it" : "Knows it well";
}

// Each word cut to its first letter or digit, punctuation kept:
// "For God so loved the world," -> "F G s l t w,". "don't" -> "d".
export function firstLetters(text) {
  return String(text ?? "").replace(/[\p{L}\p{N}]+(?:['’][\p{L}]+)*/gu, (w) => w[0]);
}

// A review session: the cards to go through, in order. practice: no
// schedule changes (going through every card early, just to practise).
export function startSession(cards, { practice = false, now = new Date() } = {}) {
  const list = practice ? [...cards].sort((a, b) => String(a.reference).localeCompare(String(b.reference), undefined, { numeric: true })) : dueCards(cards, now);
  return { ids: list.map((c) => c.id), at: 0, shown: false, practice, got: 0, missed: 0, again: [] };
}

// The session after an answer: a missed card comes back once at the end of
// this session (for practice; its schedule already says tomorrow).
export function answer(session, got) {
  const id = session.ids[session.at];
  const retry = !got && !session.again.includes(id);
  return {
    ...session,
    ids: retry ? [...session.ids, id] : session.ids,
    again: retry ? [...session.again, id] : session.again,
    at: session.at + 1, shown: false,
    got: session.got + (got ? 1 : 0), missed: session.missed + (got ? 0 : 1),
  };
}

// Is this step of the session a second try (not recorded again)?
export const isRetry = (session) => session.again.includes(session.ids[session.at]) && session.ids.indexOf(session.ids[session.at]) < session.at;
