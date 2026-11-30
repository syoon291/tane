// The export for analysis (Mine tab): every note and own idea the owner wrote,
// with the ids and text of what each one links to, as JSON and as Markdown.
// A later computer-side review reads it to see what the owner came up with
// over time; the app itself never analyzes anything. Pure functions.
//
// What the owner wrote and what the videos say stay apart here too: the
// owner's words are `text`; everything from the library sits under `links`
// as `source` (and is quoted in the Markdown). A reply to Claude's take
// carries that take under `replyTo`, Claude's words kept apart from the owner's.
import { resolveLink, sortNewest, KIND_LABEL, replyLink } from "./notes.js";
import { sortCollections, membersOf, resolveMember } from "./collections.js";
import { allVerses, resolveTarget } from "./verses.js";
import { musicTargets, openUrl, ambianceLabel } from "./music.js";

export const EXPORT_ID = "tane-export";
export const EXPORT_VERSION = 1;

function linksOut(rec, ix, mine) {
  return (rec.links || []).map((l) => {
    const r = resolveLink(l, ix, mine);
    return { to: l.to, type: l.type, kind: l.kind, source: r.source, claude: r.claude, text: r.missing ? null : r.label, missing: r.missing };
  });
}

// The take a reply answers, with Claude's words, or null (not a reply).
// missing: the take is no longer in the library (or no library is loaded).
function replyOut(rec, ix) {
  const l = replyLink(rec);
  if (!l) return null;
  const t = !ix ? null : l.type === "perspective" ? ix.perspective(l.to) : ix.discussion(l.to);
  if (!t) return { type: l.type, id: l.to, missing: true };
  const on = l.type === "perspective" ? { type: t.type, id: t.target, text: resolveLink({ type: t.type, to: t.target }, ix).label } : null;
  return {
    type: l.type, id: l.to, missing: false, on,
    title: l.type === "discussion" ? t.title : null,
    sides: l.type === "discussion" ? t.sides.map((s) => ({ id: s, text: ix.idea(s)?.claim ?? null })) : null,
    verdict: t.verdict || null, take: t.take, better: t.better || null, question: t.question || null,
  };
}

// The verses the owner kept, added or memorizes: the reference, their own
// words (never the suggested ones), where they tied it and the memorizing.
function versesOut(stores, ix) {
  const list = allVerses(ix, { myVerses: stores?.myVerses ?? [], ties: stores?.verseTies ?? [], cards: stores?.verseCards ?? [] }).filter((v) => v.kept);
  return list.map((v) => ({
    reference: v.reference, words: v.own?.text || null,
    ties: v.ties.filter((t) => t.choice).map((t) => { const r = resolveTarget(ix, t.type, t.id); return { type: t.type, id: t.id, choice: t.choice, text: r.missing ? null : r.title }; }),
    memorizing: v.card ? { step: v.card.step, due: v.card.due, reviews: v.card.reviews ?? 0 } : null,
  }));
}

// The owner's music: each area, theme or idea with an ambiance or songs, by
// name, the songs in their ranked order (most played first).
function musicOut(stores, ix) {
  return musicTargets(ix, { ambiances: stores?.ambiances ?? [], songs: stores?.songs ?? [] }).map((t) => ({
    type: t.type, id: t.id, text: t.missing ? null : t.name,
    ambiance: t.ambiance ? { label: ambianceLabel(t.ambiance), kind: t.ambiance.kind, url: openUrl(t.ambiance), setAt: t.ambiance.setAt ?? null } : null,
    songs: t.songs.map((s) => ({ text: s.text, note: s.note || null, plays: s.plays ?? 0, url: s.kind ? openUrl(s) : null, addedAt: s.addedAt ?? null, lastPlayedAt: s.lastPlayedAt ?? null })),
  }));
}

// stores: { notes, myIdeas, collections?, collectionItems?, myVerses?, verseTies?, verseCards?, ambiances?, songs? } from the owner's
// store. ix: the library index or null. Each collection lists what is in it
// (with the current text of each item); each note and own idea names the
// collections it is in.
export function buildExport(stores, ix, now = new Date()) {
  const myIdeas = stores?.myIdeas ?? [];
  const byId = new Map(myIdeas.map((m) => [m.id, m]));
  const notesById = new Map((stores?.notes ?? []).map((n) => [n.id, n]));
  const mine = { idea: (id) => byId.get(id) ?? null, note: (id) => notesById.get(id) ?? null };
  const cols = sortCollections(stores?.collections ?? []);
  const members = stores?.collectionItems ?? [];
  const colNames = new Map(cols.map((c) => [c.id, c.name]));
  const inCols = (type, id) => members.filter((m) => m.type === type && m.itemId === id && colNames.has(m.collectionId)).map((m) => colNames.get(m.collectionId)).sort();
  const promptText = (id) => {
    if (!ix || !id) return null;
    for (const i of ix.activeIdeas()) { const p = i.prompts.find((x) => x.id === id); if (p) return p.text; }
    return null;
  };
  return {
    app: EXPORT_ID,
    v: EXPORT_VERSION,
    exportedAt: now.toISOString(),
    library: ix ? { generatedAt: ix.generatedAt || null } : null,
    collections: cols.map((c) => ({
      id: c.id, name: c.name, createdAt: c.createdAt ?? null,
      items: membersOf(members, c.id).map((m) => { const r = resolveMember(m, ix, mine); return { type: m.type, id: m.itemId, source: ["idea", "video", "quote"].includes(m.type), text: r.missing ? null : r.title, missing: r.missing }; }),
    })),
    verses: versesOut(stores, ix),
    music: musicOut(stores, ix),
    myIdeas: sortNewest(myIdeas).map((m) => ({ id: m.id, text: m.text, createdAt: m.createdAt, editedAt: m.editedAt ?? null, fromNote: m.fromNote ?? null, links: linksOut(m, ix, mine), replyTo: replyOut(m, ix), collections: inCols("myIdea", m.id) })),
    notes: sortNewest(stores?.notes ?? []).map((n) => ({
      id: n.id, text: n.text, createdAt: n.createdAt, editedAt: n.editedAt ?? null,
      context: n.context ?? null, prompt: n.promptId ? { id: n.promptId, text: promptText(n.promptId) } : null,
      ideaId: n.ideaId ?? null, links: linksOut(n, ix, mine), replyTo: replyOut(n, ix), collections: inCols("note", n.id),
    })),
  };
}

export const exportFileName = (ext, now = new Date()) => `tane-mine-${now.toISOString().slice(0, 10)}.${ext}`;

const md = (s) => String(s ?? "").replace(/\r?\n/g, "\n> ");
const oneLine = (s) => String(s ?? "").replace(/\s+/g, " ").trim();
const linkLine = (l) => `- ${KIND_LABEL[l.kind] || l.kind} ${l.claude ? "(Claude's)" : l.source ? "(from the videos)" : "(yours)"} ${l.type} \`${l.to}\`${l.text ? `: ${l.source ? `"${oneLine(l.text)}"` : oneLine(l.text)}` : " (no longer there)"}`;

// The same export as Markdown: the owner's words as quotes under "You ·
// <time>", the linked items under each.
export function toMarkdown(exp) {
  const out = [`# tane: what I wrote`, "", `Exported ${exp.exportedAt}. ${exp.myIdeas.length} own ideas, ${exp.notes.length} notes.`, ""];
  const entry = (r, title) => {
    out.push(`### ${title}`, "", `You · ${r.createdAt}${r.editedAt && r.editedAt !== r.createdAt ? ` (edited ${r.editedAt})` : ""} · \`${r.id}\``, "", `> ${md(r.text)}`, "");
    if (r.prompt?.text) out.push(`Prompt (from the videos): "${r.prompt.text}"`, "");
    const t = r.replyTo;
    if (t?.missing) out.push(`Replying to Claude's ${t.type === "discussion" ? "discussion" : "take"} \`${t.id}\` (no longer in the library)`, "");
    else if (t) {
      out.push(t.type === "discussion" ? `Replying to Claude's discussion "${oneLine(t.title)}" \`${t.id}\`` : `Replying to Claude's take on ${t.on.type} "${oneLine(t.on.text)}" \`${t.id}\``, "");
      if (t.sides) out.push(...t.sides.map((s) => `- Side (from the videos): "${oneLine(s.text)}" \`${s.id}\``), "");
      out.push(`Claude${t.verdict ? ` (${t.verdict})` : ""}: "${oneLine(t.take)}"`);
      if (t.better) out.push(`Claude's better version: "${oneLine(t.better)}"`);
      if (t.question) out.push(`Claude asked: "${oneLine(t.question)}"`);
      out.push("");
    }
    if (r.collections?.length) out.push(`In your collections: ${r.collections.join(", ")}`, "");
    if (r.fromNote) out.push(`From note \`${r.fromNote}\``, "");
    if (r.ideaId) out.push(`Made into own idea \`${r.ideaId}\``, "");
    if (r.links.length) out.push("Links:", ...r.links.map(linkLine), "");
    else out.push("Links: none (a free-standing thought)", "");
  };
  const cols = exp.collections ?? [];
  if (cols.length) {
    out.push("## My collections", "");
    for (const c of cols) {
      out.push(`### ${oneLine(c.name)}`, "");
      if (!c.items.length) out.push("Empty.", "");
      else out.push(...c.items.map((it) => `- ${it.type}${it.source ? " (from the videos)" : " (yours)"} \`${it.id}\`${it.missing ? " (no longer there)" : `: ${it.source ? `"${oneLine(it.text)}"` : oneLine(it.text)}`}`), "");
    }
  }
  const verses = exp.verses ?? [];
  if (verses.length) {
    out.push("## My verses", "");
    for (const v of verses) {
      out.push(`### ${v.reference}`, "");
      if (v.words) out.push(`> ${md(v.words)}`, "");
      if (v.ties.length) out.push(...v.ties.map((t) => `- ${t.choice === "rejected" ? "Set aside for" : t.choice === "added" ? "Added to" : "Kept for"} ${t.type} \`${t.id}\`${t.text ? `: "${oneLine(t.text)}"` : " (no longer there)"}`), "");
      if (v.memorizing) out.push(`Memorizing: ${v.memorizing.reviews} reviews, next ${v.memorizing.due}`, "");
    }
  }
  const music = exp.music ?? [];
  if (music.length) {
    out.push("## My music", "");
    for (const m of music) {
      out.push(`### ${m.type} \`${m.id}\`${m.text ? `: "${oneLine(m.text)}"` : " (no longer there)"}`, "");
      if (m.ambiance) out.push(`Ambiance: ${oneLine(m.ambiance.label)} (Spotify ${m.ambiance.kind}) ${m.ambiance.url}`, "");
      if (m.songs.length) out.push("Your songs, most played first:", ...m.songs.map((s, i) => `${i + 1}. ${oneLine(s.text)}${s.url ? ` ${s.url}` : ""} · played ${s.plays} ${s.plays === 1 ? "time" : "times"}${s.note ? ` · "${oneLine(s.note)}"` : ""}`), "");
    }
  }
  out.push("## My own ideas", "");
  if (!exp.myIdeas.length) out.push("None yet.", "");
  exp.myIdeas.forEach((m, i) => entry(m, `Idea ${i + 1}`));
  out.push("## Notes", "");
  if (!exp.notes.length) out.push("None yet.", "");
  exp.notes.forEach((n, i) => entry(n, `Note ${i + 1}`));
  return out.join("\n");
}
