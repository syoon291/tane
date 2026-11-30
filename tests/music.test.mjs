import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { parseLibrary, buildIndex } from "../library.js";
import { parseHash } from "../router.js";
import { renderExplore } from "../explore-view.js";
import { renderMine } from "../mine-view.js";
import { todayPage } from "../today-view.js";
import { mineAbout } from "../notes.js";
import { buildBackup, parseBackup, SCHEMA, OWNER_STORES } from "../backup.js";
import { mergeStores } from "../merge.js";
import { KEY_PATHS, DB_VERSION, UPGRADES } from "../db.js";
import { RESOLVERS } from "../progress.js";
import { buildExport, toMarkdown } from "../export.js";
import { createMine } from "../mine-store.js";
import { parseSpotify, embedUrl, openUrl, searchUrl, readsAs, ambianceRecord, ambianceFor, soundsFor, songsFor, newSong, playedSong, combineSongs, musicTargets, SHORT_LINK_ERROR } from "../music.js";
import { musicSection, todayAmbiance, mineMusicSection } from "../music-view.js";

const demoText = readFileSync(new URL("../demo/library.json", import.meta.url), "utf8");
const ix = buildIndex(parseLibrary(demoText).library);
const SID = "0123456789abcdefABCDEF";
const SID2 = "A1b2C3d4E5f6G7h8I9j0Kk";
const THEME = "theme-1a2b3c", AREA = "area-a1c3e5";
const IDEA = ix.ideasOf(THEME)[0].id;
const at = new Date("2026-11-30T10:00:00Z");

// The owner's content as app.js hands it to the views (mine-store.js api).
const mineOf = ({ ambiances = [], songs = [] } = {}) => ({
  notes: [], ideas: [], note: () => null, idea: () => null, marks: [], visits: [], days: [],
  about: (t, id) => mineAbout(t, id, [], [], ix), mark: () => null, visit: () => null,
  collections: [], members: [], collectionsOf: () => [], membersOf: () => [],
  verseData: { myVerses: [], ties: [], cards: [] }, cards: [], versesOn: false,
  ambiances, songs,
});
const amb = (type, id, sid = SID, label = "") => ambianceRecord(type, id, `https://open.spotify.com/playlist/${sid}`, label, at).record;

test("Spotify links of every kind are read, with or without https, intl paths and ?si", () => {
  for (const kind of ["track", "album", "playlist", "artist", "episode", "show"]) {
    assert.deepEqual(parseSpotify(`https://open.spotify.com/${kind}/${SID}`), { kind, id: SID });
  }
  assert.deepEqual(parseSpotify(`  open.spotify.com/intl-ja/album/${SID}?si=abc123  `), { kind: "album", id: SID });
  assert.deepEqual(parseSpotify(`https://open.spotify.com/intl-pt-BR/track/${SID}`), { kind: "track", id: SID });
  assert.deepEqual(parseSpotify(`https://open.spotify.com/playlist/${SID}?si=x&pt=y`), { kind: "playlist", id: SID });
  assert.deepEqual(parseSpotify(`spotify:artist:${SID}`), { kind: "artist", id: SID });
  assert.deepEqual(parseSpotify(`http://open.spotify.com/track/${SID}/`), { kind: "track", id: SID });
});

test("short links and anything else are refused with a reason", () => {
  assert.equal(parseSpotify("https://spotify.link/AbCdEf").error, SHORT_LINK_ERROR);
  assert.equal(parseSpotify("spoti.fi/xyz").error, SHORT_LINK_ERROR);
  assert.match(SHORT_LINK_ERROR, /Share › Copy link/);
  assert.match(parseSpotify("").error, /Paste/);
  assert.match(parseSpotify("https://example.com/playlist/" + SID).error, /not a Spotify link/);
  assert.match(parseSpotify("https://open.spotify.com/user/someone").error, /none of them/);
  assert.match(parseSpotify("https://open.spotify.com/track/tooShort").error, /none of them/);
  assert.match(parseSpotify(`spotify:track:${SID}x`).error, /none of them/);
  assert.match(parseSpotify("javascript:alert(1)").error, /not a Spotify link/);
});

test("embed, open and search links; the live line", () => {
  assert.equal(embedUrl({ kind: "playlist", id: SID }), `https://open.spotify.com/embed/playlist/${SID}`);
  assert.equal(embedUrl({ kind: "album", spotifyId: SID }), `https://open.spotify.com/embed/album/${SID}`);
  assert.equal(embedUrl({ kind: "user", id: SID }), "");
  assert.equal(openUrl({ kind: "track", id: SID }), `https://open.spotify.com/track/${SID}`);
  assert.equal(searchUrl(" Paper Lanterns ", "The Quiet Demos"), "https://open.spotify.com/search/Paper%20Lanterns%20The%20Quiet%20Demos");
  assert.equal(searchUrl("Window Seat", ""), "https://open.spotify.com/search/Window%20Seat");
  assert.deepEqual(readsAs(`https://open.spotify.com/playlist/${SID}`), { text: "Reads as a Spotify playlist", ok: true });
  assert.equal(readsAs("spotify.link/x").ok, false);
  assert.equal(readsAs("").text, "");
});

test("the library's sounds are normalized and indexed by area or theme", () => {
  assert.deepEqual(ix.soundsOf(THEME)[0], { track: "Paper Lanterns", artist: "The Quiet Demos", count: 3 });
  assert.equal(ix.soundsOf("theme-3c4d5e").length, 0);
  const raw = JSON.parse(demoText);
  const lib = parseLibrary({ ...raw, sounds: [
    { target: THEME, tracks: [{ track: " A ", artist: 3, count: 2 }, { track: "", count: 1 }, { track: "B", count: 0 }, "junk", ...Array.from({ length: 6 }, (_, i) => ({ track: `T${i}`, artist: "", count: 1 }))] },
    { target: "", tracks: [{ track: "x", count: 1 }] },
    { target: AREA, tracks: [] },
    { target: IDEA, tracks: [{ track: "on an idea", count: 1 }] },
    { target: THEME, tracks: [{ track: "second list", count: 9 }] },
  ] });
  assert.ok(lib.ok);
  const x = buildIndex(lib.library);
  assert.deepEqual(x.soundsOf(THEME).map((t) => t.track), ["A", "T0", "T1", "T2", "T3"]);
  assert.equal(x.soundsOf(THEME)[0].artist, "");
  assert.equal(x.soundsOf(IDEA).length, 0);
  assert.equal(x.soundsOf(AREA).length, 0);
  // Optional: a library without sounds loads; a non-list is refused like other optional lists.
  const { sounds, ...none } = raw;
  assert.ok(parseLibrary(none).ok);
  assert.match(parseLibrary({ ...raw, sounds: {} }).error, /"sounds" is not a list/);
});

test("an ambiance is the item's own, else its theme's, else its area's", () => {
  const areaAmb = amb("area", AREA, SID2, "Area mood");
  assert.equal(ambianceFor(ix, mineOf(), "idea", IDEA), null);
  let r = ambianceFor(ix, mineOf({ ambiances: [areaAmb] }), "idea", IDEA);
  assert.deepEqual(r.from, { type: "area", id: AREA, name: ix.area(AREA).name });
  r = ambianceFor(ix, mineOf({ ambiances: [areaAmb, amb("theme", THEME)] }), "idea", IDEA);
  assert.equal(r.from.type, "theme");
  r = ambianceFor(ix, mineOf({ ambiances: [areaAmb, amb("theme", THEME), amb("idea", IDEA)] }), "idea", IDEA);
  assert.equal(r.from, null);
  assert.equal(ambianceFor(ix, mineOf({ ambiances: [areaAmb] }), "theme", THEME).from.id, AREA);
  assert.equal(ambianceFor(ix, mineOf({ ambiances: [amb("theme", THEME)] }), "area", AREA), null);
  assert.equal(ambianceRecord("idea", IDEA, "spotify.link/x").error, SHORT_LINK_ERROR);
});

test("sounds: an area's and a theme's own; an idea uses its theme's", () => {
  assert.equal(soundsFor(ix, "theme", THEME).from, null);
  const s = soundsFor(ix, "idea", IDEA);
  assert.equal(s.from.id, THEME);
  assert.equal(s.tracks.length, 4);
  assert.equal(soundsFor(ix, "theme", "theme-3c4d5e"), null);
});

test("songs: a link or plain text, ranked by plays then newest, plays never go down in a sync", () => {
  const a = newSong("theme", THEME, `https://open.spotify.com/track/${SID}?si=q`, "Paper Lanterns — The Quiet Demos", "my kind of indie", new Date("2026-11-01T00:00:00Z")).record;
  assert.equal(a.id, `theme:${THEME}|track:${SID}`);
  assert.deepEqual([a.kind, a.spotifyId, a.text, a.note, a.plays], ["track", SID, "Paper Lanterns — The Quiet Demos", "my kind of indie", 0]);
  const b = newSong("theme", THEME, "  Slow   Clock — Mira Fieldnote ", "", "", new Date("2026-11-02T00:00:00Z")).record;
  assert.equal(b.id, `theme:${THEME}|slow clock — mira fieldnote`);
  assert.equal(b.kind, undefined);
  assert.equal(newSong("theme", THEME, `https://open.spotify.com/track/${SID2}`).record.text, "Spotify track");
  assert.match(newSong("theme", THEME, "https://spotify.link/zz").error, /short link/);
  assert.match(newSong("theme", THEME, " ").error, /Paste/);
  const c = newSong("theme", THEME, "Third", "", "", new Date("2026-11-03T00:00:00Z")).record;
  const other = newSong("idea", IDEA, "Elsewhere").record;
  const played = playedSong(playedSong(a, at), at);
  assert.deepEqual([played.plays, played.lastPlayedAt], [2, at.toISOString()]);
  assert.deepEqual(songsFor(mineOf({ songs: [a, b, c, other] }), "theme", THEME).map((s) => s.text), ["Third", "Slow Clock — Mira Fieldnote", "Paper Lanterns — The Quiet Demos"]);
  assert.deepEqual(songsFor(mineOf({ songs: [a, b, played, c] }), "theme", THEME)[0].plays, 2);
  // Sync: the newer edit wins its words, the larger play count stays.
  const phone = { ...played, editedAt: "2026-11-30T10:00:00Z" };
  const laptop = { ...a, note: "renamed", editedAt: "2026-11-30T11:00:00Z" };
  const m = mergeStores({ songs: [phone] }, { songs: [laptop] }, KEY_PATHS, RESOLVERS).songs[0];
  assert.deepEqual([m.note, m.plays, m.lastPlayedAt], ["renamed", 2, at.toISOString()]);
  assert.equal(combineSongs(phone, phone), phone);
});

test("ambiances and songs merge one record per item, removals travel as tombstones", () => {
  const x = { ...amb("idea", IDEA), editedAt: "2026-11-30T10:00:00Z" };
  const y = { ...amb("theme", THEME), editedAt: "2026-11-30T10:01:00Z" };
  const both = mergeStores({ ambiances: [x] }, { ambiances: [y] }, KEY_PATHS, RESOLVERS);
  assert.equal(both.ambiances.length, 2);
  const newer = { ...amb("idea", IDEA, SID2), editedAt: "2026-11-30T10:05:00Z" };
  assert.equal(mergeStores({ ambiances: [x] }, { ambiances: [newer] }, KEY_PATHS, RESOLVERS).ambiances[0].spotifyId, SID2);
  const tomb = (store, key, when) => ({ id: `${store}:${JSON.stringify(key)}`, store, key, at: when });
  assert.equal(mergeStores({ ambiances: [x] }, { deleted: [tomb("ambiances", x.id, "2026-11-30T10:02:00Z")] }, KEY_PATHS, RESOLVERS).ambiances.length, 0);
  const s = { ...newSong("idea", IDEA, "A song").record, editedAt: "2026-11-30T10:00:00Z" };
  assert.equal(mergeStores({ songs: [s] }, { deleted: [tomb("songs", s.id, "2026-11-30T10:02:00Z")] }, KEY_PATHS, RESOLVERS).songs.length, 0);
});

test("the database gets music in its own upgrade step; backups carry it and check it", () => {
  assert.equal(DB_VERSION, 6);
  assert.equal(SCHEMA, 6);
  assert.equal(UPGRADES.length, DB_VERSION);
  const made = [];
  UPGRADES[5]({ createObjectStore: (name, o) => made.push([name, o.keyPath]) });
  assert.deepEqual(made, [["ambiances", "id"], ["songs", "id"]]);
  assert.ok(OWNER_STORES.includes("ambiances") && OWNER_STORES.includes("songs"));
  const a = amb("idea", IDEA, SID, "Rainy indie");
  const s = playedSong(newSong("idea", IDEA, `spotify:track:${SID}`, "Mine", "a note").record, at);
  const r = parseBackup(JSON.stringify(buildBackup({ ambiances: [a], songs: [s] })));
  assert.ok(r.ok, r.error);
  assert.deepEqual(r.backup.stores.ambiances, [a]);
  assert.deepEqual(r.backup.stores.songs, [s]);
  const bad = (stores) => parseBackup(JSON.stringify({ app: "tane", schema: 6, stores }));
  assert.match(bad({ ambiances: [{ ...a, kind: "user" }] }).error, /ambiance/);
  assert.match(bad({ ambiances: [{ ...a, spotifyId: "short" }] }).error, /ambiance/);
  assert.match(bad({ ambiances: [{ ...a, type: "video" }] }).error, /ambiance/);
  assert.match(bad({ songs: [{ ...s, plays: -1 }] }).error, /song/);
  assert.match(bad({ songs: [{ ...s, text: " " }] }).error, /song/);
  assert.match(bad({ songs: [{ ...s, spotifyId: "nope" }] }).error, /song/);
  assert.ok(bad({ songs: [newSong("idea", IDEA, "Plain").record] }).ok);
  // Older files still import.
  assert.ok(parseBackup(JSON.stringify({ app: "tane", schema: 5, stores: { notes: [] } })).ok);
});

test("the store's music writes: set, change, remove an ambiance; add, play, remove a song (demo, in memory)", async () => {
  const mine = createMine({ demo: true });
  assert.ok((await mine.setAmbiance("theme", THEME, "https://spotify.link/x")).error);
  await mine.setAmbiance("theme", THEME, `https://open.spotify.com/album/${SID}`, "Rainy");
  assert.equal(mine.api(ix).ambiances[0].label, "Rainy");
  await mine.setAmbiance("theme", THEME, `https://open.spotify.com/playlist/${SID2}`);
  assert.deepEqual(mine.api(ix).ambiances.map((a) => a.spotifyId), [SID2]);
  await mine.removeAmbiance("theme", THEME);
  assert.equal(mine.api(ix).ambiances.length, 0);
  const { record } = await mine.addSong("theme", THEME, `https://open.spotify.com/track/${SID}`, "Song — Artist");
  await mine.playSong(record.id);
  await mine.playSong(record.id);
  const again = await mine.addSong("theme", THEME, `https://open.spotify.com/track/${SID}`, "", "new note");
  assert.equal(again.again, true);
  const s = mine.api(ix).songs[0];
  assert.deepEqual([s.text, s.note, s.plays], ["Song — Artist", "new note", 2]);
  await mine.removeSong(record.id);
  assert.equal(mine.api(ix).songs.length, 0);
});

test("the Mine export lists ambiances and songs per item, by name, songs ranked", () => {
  const a = amb("theme", THEME, SID, "Rainy indie");
  const s1 = { ...newSong("theme", THEME, "Quiet one", "", "for evenings").record, plays: 1 };
  const s2 = { ...newSong("theme", THEME, `spotify:track:${SID2}`, "Loud one").record, plays: 4 };
  const gone = newSong("idea", "idea-gone", "Lost").record;
  const e = buildExport({ notes: [], myIdeas: [], ambiances: [a], songs: [s1, s2, gone] }, ix, at);
  assert.equal(e.music.length, 2);
  const t = e.music.find((m) => m.id === THEME);
  assert.equal(t.text, ix.theme(THEME).name);
  assert.deepEqual(t.ambiance, { label: "Rainy indie", kind: "playlist", url: `https://open.spotify.com/playlist/${SID}`, setAt: at.toISOString() });
  assert.deepEqual(t.songs.map((x) => [x.text, x.plays, x.url]), [["Loud one", 4, `https://open.spotify.com/track/${SID2}`], ["Quiet one", 1, null]]);
  assert.equal(e.music.find((m) => m.id === "idea-gone").text, null);
  const md = toMarkdown(e);
  assert.match(md, /## My music/);
  assert.match(md, /Ambiance: Rainy indie \(Spotify playlist\)/);
  assert.match(md, /1\. Loud one https:\/\/open\.spotify\.com\/track\/\S+ · played 4 times/);
  assert.match(md, /2\. Quiet one · played 1 time · "for evenings"/);
  assert.match(md, /idea `idea-gone` \(no longer there\)/);
  assert.equal(buildExport({ notes: [], myIdeas: [] }, ix, at).music.length, 0);
  assert.doesNotMatch(toMarkdown(buildExport({ notes: [], myIdeas: [] }, ix, at)), /My music/);
});

test("the Music section: none set, own ambiance, inherited; sounds shown or left out; songs ranked", () => {
  const none = musicSection(ix, mineOf(), "theme", THEME, "Doing less");
  assert.match(none, /<details class="music-take" data-keep-open="music-theme-1a2b3c">/);
  assert.match(none, /Set an ambiance/);
  assert.match(none, /data-act="music-set" data-type="theme" data-id="theme-1a2b3c"/);
  assert.match(none, /Sounds from your videos/);
  assert.match(none, /Paper Lanterns — The Quiet Demos/);
  assert.match(none, /in 3 videos/);
  assert.match(none, /href="https:\/\/open\.spotify\.com\/search\/Paper%20Lanterns%20The%20Quiet%20Demos" target="_blank" rel="noopener noreferrer"/);
  assert.match(none, /\+ Add a song/);
  assert.doesNotMatch(none, /<iframe/);
  // No sounds: that part is left out.
  assert.doesNotMatch(musicSection(ix, mineOf(), "theme", "theme-3c4d5e", "Habits"), /Sounds from your videos/);
  // An idea: its theme's sounds, said so.
  assert.match(musicSection(ix, mineOf(), "idea", IDEA, "An idea"), /Sounds from your videos <span class="row-meta">from Doing less, deliberately/);

  const own = musicSection(ix, mineOf({ ambiances: [amb("theme", THEME, SID, "Rainy indie")] }), "theme", THEME, "Doing less");
  assert.match(own, /Your ambiance/);
  assert.match(own, /mine-amb/);
  assert.match(own, /data-act="music-play" data-kind="playlist" data-sid="0123456789abcdefABCDEF" data-label="Ambiance · Doing less"/);
  assert.match(own, /Open in Spotify/);
  assert.match(own, />Change</);
  assert.match(own, /data-act="ambiance-remove"/);
  assert.match(own, /ambiance set/);

  const inh = musicSection(ix, mineOf({ ambiances: [amb("theme", THEME)] }), "idea", IDEA, "An idea");
  assert.match(inh, /From <a href="#explore\/theme\/theme-1a2b3c">Doing less, deliberately<\/a>/);
  assert.match(inh, /Set one for this idea/);
  assert.match(inh, /data-label="Ambiance · Doing less, deliberately"/);
  assert.doesNotMatch(inh, /Your ambiance/);

  const songs = [
    { ...newSong("theme", THEME, "Low", "", "", new Date("2026-11-01T00:00:00Z")).record, plays: 1 },
    { ...newSong("theme", THEME, `spotify:track:${SID}`, "High", "my kind of indie").record, plays: 5 },
  ];
  const ranked = musicSection(ix, mineOf({ songs }), "theme", THEME, "Doing less");
  assert.ok(ranked.indexOf('<p class="song-name">High') < ranked.indexOf('<p class="song-name">Low'));
  assert.match(ranked, /played 5 times/);
  assert.match(ranked, /played once/);
  assert.match(ranked, /my kind of indie/);
  assert.match(ranked, /data-song="theme:theme-1a2b3c\|track:0123456789abcdefABCDEF"/);
  assert.match(ranked, /Find on Spotify/);
  assert.match(ranked, /Your own picks for this theme/);
  assert.match(ranked, /2 songs/);
  // Without the owner's content, no section.
  assert.equal(musicSection(ix, null, "theme", THEME, "x"), "");
});

test("the pages carry the Music section after Verses; Today plays the ambiance; Mine lists music", () => {
  const theme = renderExplore(parseHash(`#explore/theme/${THEME}`), ix, "", mineOf(), { view: "list", show: "all" });
  assert.match(theme, /music-take/);
  const area = renderExplore(parseHash(`#explore/area/${AREA}`), ix, "", mineOf(), { view: "list", show: "all" });
  assert.match(area, /data-keep-open="music-area-a1c3e5"/);
  const idea = renderExplore(parseHash(`#explore/idea/${IDEA}`), ix, "", mineOf(), { view: "list", show: "all" });
  assert.match(idea, /data-keep-open="music-idea-/);

  assert.equal(todayAmbiance(ix, mineOf(), IDEA), "");
  const btn = todayAmbiance(ix, mineOf({ ambiances: [amb("area", AREA)] }), IDEA);
  assert.match(btn, /Play ambiance/);
  assert.match(btn, /data-label="Ambiance · Attention and time"/);
  const day = { id: "2026-11-30", ideaId: IDEA, reason: "any", shown: [IDEA] };
  assert.match(todayPage(ix, mineOf({ ambiances: [amb("theme", THEME)] }), day, [day], "2026-11-30"), /Play ambiance/);
  assert.doesNotMatch(todayPage(ix, mineOf(), day, [day], "2026-11-30"), /Play ambiance/);

  assert.equal(mineMusicSection(ix, mineOf()), "");
  const m = mineOf({ ambiances: [amb("theme", THEME, SID, "Rainy indie")], songs: [newSong("idea", IDEA, "One").record] });
  const list = mineMusicSection(ix, m);
  assert.match(list, /Music <span class="count">\(2\)<\/span>/);
  assert.match(list, /href="#explore\/theme\/theme-1a2b3c"/);
  assert.match(list, /Ambiance: Rainy indie/);
  assert.match(list, /1 song/);
  assert.deepEqual(musicTargets(ix, m).map((t) => t.type), ["theme", "idea"]);
  assert.match(renderMine(parseHash("#mine"), ix, { ...m, folds: new Set() }, { syncLine: "" }), /music-mine/);
});
