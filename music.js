// Music (wave 6): an ambiance per area, theme or idea (a Spotify playlist,
// album, track or artist the owner picks, played in the dock while reading),
// the owner's own songs for each one, ranked by how often they play them
// from tane, and the sounds from the videos (the library's `sounds`, the songs
// most used in the TikToks behind an area or theme). There is no Spotify
// login and no Spotify API: a link the owner pastes is read here, offline,
// and played through Spotify's embed only when the owner taps Play.
// Pure functions (no DOM, no IndexedDB), so they run under `node --test`.
//
// Records (owner stores, DB v6):
//   ambiances { id: "<type>:<targetId>", type, targetId, kind, spotifyId, label?, setAt }
//   songs     { id: "<type>:<targetId>|<key>", type, targetId, kind?, spotifyId?, text, note?, plays, addedAt, lastPlayedAt? }
// key: "<kind>:<spotifyId>" for a Spotify link, else the lowercased text.

import { hrefFor } from "./router.js";

export const KINDS = ["track", "album", "playlist", "artist", "episode", "show"];
export const KIND_WORD = { track: "track", album: "album", playlist: "playlist", artist: "artist", episode: "podcast episode", show: "podcast" };
export const TARGET_TYPES = ["area", "theme", "idea"];
export const TEXT_MAX = 200;

const ID = /^[A-Za-z0-9]{22}$/;
const KIND_RE = KINDS.join("|");
const URI = new RegExp(`^spotify:(${KIND_RE}):([A-Za-z0-9]{22})$`, "i");
// open.spotify.com/[intl-xx/][embed/]<kind>/<id>[/][?si=…][#…]
const URL_RE = new RegExp(`^open\\.spotify\\.com/(?:intl-[a-z]{2}(?:-[a-z]{2,4})?/)?(?:embed/)?(${KIND_RE})/([A-Za-z0-9]{22})/?(?:[?#].*)?$`, "i");
const SHORT = /^(?:https?:\/\/)?(?:spotify\.link|spoti\.fi)(?:\/|$)/i;

export const SHORT_LINK_ERROR = "That is a Spotify short link, which tane cannot open offline. In Spotify, tap Share › Copy link and paste the full link (open.spotify.com/…).";

// A Spotify link or URI as the owner pastes it: { kind, id } or { error }.
export function parseSpotify(input) {
  const s = String(input ?? "").trim();
  if (!s) return { error: "Paste a Spotify link." };
  const uri = s.match(URI);
  if (uri) return { kind: uri[1].toLowerCase(), id: uri[2] };
  if (SHORT.test(s)) return { error: SHORT_LINK_ERROR };
  const bare = s.replace(/^https?:\/\//i, "").replace(/^www\./i, "");
  const m = bare.match(URL_RE);
  if (m) return { kind: m[1].toLowerCase(), id: m[2] };
  if (/^open\.spotify\.com(\/|$)/i.test(bare) || /^spotify:/i.test(s)) return { error: "tane can play a Spotify playlist, album, track, artist or podcast; that link is none of them." };
  return { error: "That is not a Spotify link. In Spotify, tap Share › Copy link and paste it here." };
}

// Looks like a link (so a failed parse is an error, not a song's name).
export const looksLikeLink = (s) => /^\s*(?:https?:\/\/|spotify:|open\.spotify\.com|spotify\.link|spoti\.fi)/i.test(String(s ?? ""));

// "Reads as a Spotify playlist", or why it cannot be used.
export function readsAs(input) {
  if (!String(input ?? "").trim()) return { text: "", ok: false };
  const p = parseSpotify(input);
  return p.error ? { text: p.error, ok: false } : { text: `Reads as a Spotify ${KIND_WORD[p.kind]}`, ok: true };
}

// r: { kind, id } (parseSpotify) or a record { kind, spotifyId }.
const sidOf = (r) => r?.spotifyId ?? r?.id ?? "";
const validRef = (r) => !!r && KINDS.includes(r.kind) && ID.test(sidOf(r));
const refOf = (r) => ({ kind: r.kind, id: sidOf(r) });

export const embedUrl = (r) => (validRef(r) ? `https://open.spotify.com/embed/${refOf(r).kind}/${refOf(r).id}` : "");
export const openUrl = (r) => (validRef(r) ? `https://open.spotify.com/${refOf(r).kind}/${refOf(r).id}` : "");
export function searchUrl(track, artist = "") {
  const q = `${String(track ?? "").trim()} ${String(artist ?? "").trim()}`.trim();
  return `https://open.spotify.com/search/${encodeURIComponent(q)}`;
}

const clean = (s, max = TEXT_MAX) => String(s ?? "").replace(/\s+/g, " ").trim().slice(0, max);

// ---------- records ----------

export const ambianceId = (type, targetId) => `${type}:${targetId}`;

// The owner's ambiance for an area, theme or idea: { record } or { error }.
export function ambianceRecord(type, targetId, input, label = "", now = new Date()) {
  if (!TARGET_TYPES.includes(type) || !targetId) return { error: "An ambiance goes on an area, a theme or an idea." };
  const p = parseSpotify(input);
  if (p.error) return { error: p.error };
  const l = clean(label, 80);
  return { record: { id: ambianceId(type, targetId), type, targetId, kind: p.kind, spotifyId: p.id, ...(l ? { label: l } : {}), setAt: now.toISOString() } };
}

export function songKey({ kind, spotifyId, text }) {
  return kind && spotifyId ? `${kind}:${spotifyId}` : clean(text).toLowerCase();
}
export const songId = (type, targetId, key) => `${type}:${targetId}|${key}`;

// A song the owner adds: a Spotify link (name optional, "Spotify track" when
// none) or plain text ("Song — Artist"). { record } or { error }.
export function newSong(type, targetId, input, name = "", note = "", now = new Date()) {
  if (!TARGET_TYPES.includes(type) || !targetId) return { error: "A song goes on an area, a theme or an idea." };
  const raw = String(input ?? "").trim();
  if (!raw) return { error: "Paste a Spotify link or write the song's name." };
  const n = clean(note, 280);
  let base;
  if (looksLikeLink(raw)) {
    const p = parseSpotify(raw);
    if (p.error) return { error: p.error };
    base = { kind: p.kind, spotifyId: p.id, text: clean(name) || `Spotify ${KIND_WORD[p.kind]}` };
  } else {
    base = { text: clean(raw) };
  }
  const key = songKey(base);
  return { record: { id: songId(type, targetId, key), type, targetId, ...base, ...(n ? { note: n } : {}), plays: 0, addedAt: now.toISOString() } };
}

// One more play from tane.
export const playedSong = (s, now = new Date()) => ({ ...s, plays: (Number.isInteger(s.plays) ? s.plays : 0) + 1, lastPlayedAt: now.toISOString() });

// Sync: the newer edit wins, but plays never go down (a play on each of two
// phones both count as far as the larger count goes) and the last play is the latest.
export function combineSongs(mine, theirs) {
  const ms = (r) => Date.parse(r?.editedAt || r?.addedAt || "") || 0;
  const base = ms(theirs) > ms(mine) ? theirs : mine;
  const plays = Math.max(Number.isInteger(mine.plays) ? mine.plays : 0, Number.isInteger(theirs.plays) ? theirs.plays : 0);
  const last = [mine.lastPlayedAt, theirs.lastPlayedAt].filter((x) => typeof x === "string").sort().pop();
  const out = { ...base, plays, ...(last ? { lastPlayedAt: last } : {}) };
  return JSON.stringify(out) === JSON.stringify(mine) ? mine : out;
}

// ---------- reading ----------

// The name and page of an area, theme or idea (null when not in the library).
export function targetOf(ix, type, id) {
  if (!ix) return null;
  if (type === "area") { const a = ix.area(id); return a ? { type, id, name: a.name, href: hrefFor(type, id) } : null; }
  if (type === "theme") { const t = ix.theme(id); return t ? { type, id, name: t.name, href: hrefFor(type, id) } : null; }
  if (type === "idea") { const i = ix.idea(id); return i ? { type, id, name: i.claim, href: hrefFor(type, id) } : null; }
  return null;
}

// Where an item inherits from, nearest first: an idea's theme then area; a theme's area.
function parentsOf(ix, type, id) {
  if (!ix) return [];
  if (type === "idea") {
    const { theme, area } = ix.parentsOf(id);
    return [theme && { type: "theme", id: theme.id, name: theme.name }, area && { type: "area", id: area.id, name: area.name }].filter(Boolean);
  }
  if (type === "theme") {
    const a = ix.area(ix.theme(id)?.areaId);
    return a ? [{ type: "area", id: a.id, name: a.name }] : [];
  }
  return [];
}

// mine: { ambiances, songs } (mine-store api). The owner's ambiance here, or
// the nearest one above it: { record, from: { type, id, name } | null } or null.
export function ambianceFor(ix, mine, type, id) {
  const list = mine?.ambiances ?? [];
  const find = (t, i) => list.find((a) => a.id === ambianceId(t, i)) ?? null;
  const own = find(type, id);
  if (own) return { record: own, from: null };
  for (const p of parentsOf(ix, type, id)) {
    const r = find(p.type, p.id);
    if (r) return { record: r, from: p };
  }
  return null;
}

// The sounds from the videos: an area's or theme's own; an idea uses its
// theme's. { tracks, from: { type, id, name } | null } or null when none.
export function soundsFor(ix, type, id) {
  if (!ix?.soundsOf) return null;
  if (type === "area" || type === "theme") {
    const tracks = ix.soundsOf(id);
    return tracks.length ? { tracks, from: null } : null;
  }
  if (type === "idea") {
    const t = ix.parentsOf(id).theme;
    const tracks = t ? ix.soundsOf(t.id) : [];
    return tracks.length ? { tracks, from: { type: "theme", id: t.id, name: t.name } } : null;
  }
  return null;
}

// The owner's songs for an item, most played first, then the newest.
export function songsFor(mine, type, id) {
  return (mine?.songs ?? []).filter((s) => s.type === type && s.targetId === id)
    .sort((a, b) => (b.plays ?? 0) - (a.plays ?? 0) || String(b.addedAt ?? "").localeCompare(String(a.addedAt ?? "")));
}

// Every item with an ambiance or songs (Mine's Music section, the export),
// areas first, then themes, then ideas; each with its name when in the library.
export function musicTargets(ix, mine) {
  const keys = new Map();
  for (const a of mine?.ambiances ?? []) keys.set(`${a.type}:${a.targetId}`, { type: a.type, id: a.targetId });
  for (const s of mine?.songs ?? []) keys.set(`${s.type}:${s.targetId}`, { type: s.type, id: s.targetId });
  const order = { area: 0, theme: 1, idea: 2 };
  return [...keys.values()].map((k) => {
    const t = targetOf(ix, k.type, k.id);
    return { ...k, name: t?.name ?? null, href: t?.href ?? null, missing: !t, ambiance: (mine?.ambiances ?? []).find((a) => a.id === ambianceId(k.type, k.id)) ?? null, songs: songsFor(mine, k.type, k.id) };
  }).sort((a, b) => (order[a.type] ?? 3) - (order[b.type] ?? 3) || String(a.name ?? "").localeCompare(String(b.name ?? "")));
}

// What an ambiance is called: the owner's label, else "Spotify playlist".
export const ambianceLabel = (r) => r?.label || `Spotify ${KIND_WORD[r?.kind] ?? "link"}`;

// Backup checks (backup.js): the shape the views read.
export const validAmbiance = (r) => TARGET_TYPES.includes(r.type) && typeof r.targetId === "string" && !!r.targetId && KINDS.includes(r.kind) && typeof r.spotifyId === "string" && ID.test(r.spotifyId) && (!("label" in r) || typeof r.label === "string");
export const validSong = (r) => TARGET_TYPES.includes(r.type) && typeof r.targetId === "string" && !!r.targetId && typeof r.text === "string" && !!r.text.trim()
  && Number.isInteger(r.plays) && r.plays >= 0
  && (!("kind" in r || "spotifyId" in r) || (KINDS.includes(r.kind) && typeof r.spotifyId === "string" && ID.test(r.spotifyId)))
  && (!("note" in r) || typeof r.note === "string");
