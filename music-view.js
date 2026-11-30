// Music as HTML (wave 6; the logic is in music.js): the collapsed "Music"
// section on area, theme and idea pages (the ambiance, the sounds from the
// videos, the owner's songs), Today's "Play ambiance" button and Mine's
// Music list. The ambiance and songs are the owner's (--mine); the sounds
// come from the videos (plain, source style). Play buttons only name what to
// play: the dock (app.js) loads Spotify's player when one is tapped, never
// before. No DOM, so it renders under `node --test`.
import { esc } from "./ui.js";
import { plural } from "./library.js";
import { ambianceFor, soundsFor, songsFor, musicTargets, openUrl, searchUrl, ambianceLabel, KIND_WORD, targetOf } from "./music.js";

const TYPE_WORD = { area: "area", theme: "theme", idea: "idea" };
const noteMark = `<svg class="music-mark" viewBox="0 0 24 24" aria-hidden="true"><path d="M9 18V5l11-2v13"/><circle cx="6" cy="18" r="3"/><circle cx="17" cy="16" r="3"/></svg>`;
const short = (s, max = 48) => { const t = String(s ?? "").trim(); if (t.length <= max) return t; const c = t.slice(0, max); return `${c.slice(0, c.lastIndexOf(" ") > max / 2 ? c.lastIndexOf(" ") : max).trimEnd()}…`; };
const newTab = `<span class="visually-hidden"> (opens a new tab)</span>`;

// A Play button: what the dock loads (kind, id), the dock's label and, for
// one of the owner's songs, the song to count a play for.
export function playBtn({ kind, spotifyId }, label, what, { song = "", cls = "mark-btn music-play", text = "Play" } = {}) {
  const bid = song ? `play-song-${song}` : `play-${kind}-${spotifyId}`;
  return `<button class="${cls}" type="button" id="${esc(bid)}" data-act="music-play" data-kind="${esc(kind)}" data-sid="${esc(spotifyId)}" data-label="${esc(label)}"${song ? ` data-song="${esc(song)}"` : ""}><span aria-hidden="true">▶ </span>${text}<span class="visually-hidden">: ${esc(what)}</span></button>`;
}

const spotifyLink = (href, text, what, cls = "music-link") => `<a class="${cls}" href="${esc(href)}" target="_blank" rel="noopener noreferrer">${text}<span aria-hidden="true"> ↗</span><span class="visually-hidden">: ${esc(what)}</span>${newTab}</a>`;

const setBtn = (type, id, name, text, cls = "btn ghost music-set") => `<button class="${cls}" type="button" data-act="music-set" data-type="${esc(type)}" data-id="${esc(id)}" data-label="${esc(name)}" aria-haspopup="dialog">${text}<span class="visually-hidden"> for ${esc(name)}</span></button>`;

function ambiancePart(ix, mine, type, id, name) {
  const a = ambianceFor(ix, mine, type, id);
  if (a && !a.from) {
    const r = a.record, label = ambianceLabel(r);
    return `<div class="amb-card mine-amb">
      <p class="you"><span class="mine-badge">Your ambiance</span></p>
      <p class="amb-name">${esc(label)}${r.label ? ` <span class="row-meta">Spotify ${esc(KIND_WORD[r.kind] ?? "")}</span>` : ""}</p>
      <div class="music-acts">
        ${playBtn(r, `Ambiance · ${name}`, `${label}, the ambiance for ${name}`)}
        ${spotifyLink(openUrl(r), "Open in Spotify", label)}
        ${setBtn(type, id, name, "Change", "mark-btn")}
        <button class="mark-btn" type="button" data-act="ambiance-remove" data-type="${esc(type)}" data-id="${esc(id)}">Remove<span class="visually-hidden"> the ambiance for ${esc(name)}</span></button>
      </div>
    </div>`;
  }
  if (a) {
    const r = a.record, label = ambianceLabel(r), from = targetOf(ix, a.from.type, a.from.id);
    return `<div class="amb-card amb-inherited">
      <p class="amb-from">From <a href="${esc(from?.href ?? "#explore")}">${esc(short(a.from.name))}</a> <span class="row-meta">(the ${esc(a.from.type)}'s ambiance)</span></p>
      <p class="amb-name">${esc(label)}</p>
      <div class="music-acts">
        ${playBtn(r, `Ambiance · ${a.from.name}`, `${label}, the ambiance of ${a.from.name}`)}
        ${setBtn(type, id, name, `Set one for this ${TYPE_WORD[type]}`, "mark-btn")}
      </div>
    </div>`;
  }
  return `<p class="hint">No ambiance yet: a playlist or album that fits how this feels, playing while you read.</p>
    ${setBtn(type, id, name, "Set an ambiance", "btn ghost music-set mine-ghost")}`;
}

function soundsPart(ix, type, id) {
  const s = soundsFor(ix, type, id);
  if (!s) return "";
  const items = s.tracks.map((t) => {
    const name = t.artist ? `${t.track} — ${t.artist}` : t.track;
    return `<li class="sound-row"><span class="sound-name">${esc(name)}</span><span class="row-meta">in ${esc(plural(t.count, "video"))}</span>${spotifyLink(searchUrl(t.track, t.artist), "Spotify", `search for ${name}`, "music-link sound-link")}</li>`;
  }).join("");
  return `<h4>Sounds from your videos${s.from ? ` <span class="row-meta">from ${esc(short(s.from.name, 40))}</span>` : ""}</h4>
    <p class="hint">The songs most used in the TikToks behind this ${s.from ? "theme" : TYPE_WORD[type]}. Find one you like on Spotify, then set it as the ambiance or add it to your songs.</p>
    <ul role="list" class="sound-list">${items}</ul>`;
}

function songItem(s, name) {
  const what = `${s.text}, your song for ${name}`;
  const act = s.kind && s.spotifyId ? playBtn(s, `Song · ${s.text}`, what, { song: s.id }) : spotifyLink(searchUrl(s.text), "Find on Spotify", s.text, "mark-btn music-link");
  return `<li class="song-card">
    <p class="song-name">${esc(s.text)}</p>
    ${s.note ? `<p class="song-note">${esc(s.note)}</p>` : ""}
    <p class="row-meta">${s.plays ? `played ${s.plays === 1 ? "once" : `${s.plays} times`}` : "not played from tane yet"}</p>
    <div class="music-acts">${act}<button class="mark-btn" type="button" data-act="song-remove" data-id="${esc(s.id)}">Remove<span class="visually-hidden">: ${esc(what)}</span></button></div>
  </li>`;
}

function songsPart(mine, type, id, name) {
  const list = songsFor(mine, type, id);
  return `<div class="songs-part">
    <h4>Your songs${list.length ? ` <span class="count">(${list.length})</span>` : ""}</h4>
    <p class="hint">${list.length ? `Your own picks for this ${TYPE_WORD[type]}, most played first: playing one from here counts it.` : `Your own picks for this ${TYPE_WORD[type]}: the songs that fit it for you. The ones you play most rise to the top.`}</p>
    ${list.length ? `<ol role="list" class="song-list">${list.map((s) => songItem(s, name)).join("")}</ol>` : ""}
    <button class="btn ghost music-set mine-ghost" type="button" data-act="song-add" data-type="${esc(type)}" data-id="${esc(id)}" data-label="${esc(name)}" aria-haspopup="dialog">+ Add a song<span class="visually-hidden"> to ${esc(name)}</span></button>
  </div>`;
}

// The collapsed "Music" section on an area, theme or idea page (only with
// the owner's content).
export function musicSection(ix, mine, type, id, name) {
  if (!mine?.ambiances) return "";
  const a = ambianceFor(ix, mine, type, id);
  const n = songsFor(mine, type, id).length;
  const meta = [a && !a.from ? "ambiance set" : "", n ? plural(n, "song") : ""].filter(Boolean).join(" · ");
  return `<details class="music-take" data-keep-open="music-${esc(id)}">
    <summary>${noteMark}<span class="music-title">Music</span>${meta ? `<span class="music-meta">${esc(meta)}</span>` : ""}</summary>
    <div class="music-body">
      <h4>Ambiance</h4>
      ${ambiancePart(ix, mine, type, id, name)}
      ${soundsPart(ix, type, id)}
      ${songsPart(mine, type, id, name)}
    </div>
  </details>`;
}

// Today: "Play ambiance" when the day's idea has one (its own or inherited).
export function todayAmbiance(ix, mine, ideaId) {
  if (!mine?.ambiances) return "";
  const a = ambianceFor(ix, mine, "idea", ideaId);
  if (!a) return "";
  const where = a.from ? a.from.name : ix.idea(ideaId)?.claim ?? "";
  return playBtn(a.record, `Ambiance · ${where}`, `${ambianceLabel(a.record)}, the ambiance${a.from ? ` of ${where}` : ""}`, { cls: "btn ghost music-play today-amb", text: "Play ambiance" });
}

// Mine: every area, theme and idea with an ambiance or songs (only when any).
export function mineMusicSection(ix, mine) {
  const list = musicTargets(ix, mine);
  if (!list.length) return "";
  const rows = list.map((t) => {
    const meta = [t.ambiance ? `Ambiance: ${ambianceLabel(t.ambiance)}` : "", t.songs.length ? plural(t.songs.length, "song") : ""].filter(Boolean).join(" · ");
    const title = `<span class="row-title">${esc(t.missing ? `A ${t.type} no longer in the library` : short(t.name, 70))}</span><span class="row-meta">${esc(t.type[0].toUpperCase() + t.type.slice(1))} · ${esc(meta)}</span>`;
    return `<li>${t.href ? `<a class="row" href="${esc(t.href)}">${title}</a>` : `<span class="row">${title}</span>`}</li>`;
  }).join("");
  return `<section class="block music-mine" aria-labelledby="music-h">
    <h3 id="music-h">Music <span class="count">(${list.length})</span></h3>
    <ul role="list" class="rows" aria-labelledby="music-h">${rows}</ul>
  </section>`;
}
