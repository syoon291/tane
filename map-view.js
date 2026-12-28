// The Explore map, drawn as hand-written SVG from map-model.js: bubbles for
// areas, then themes, then dots for ideas, lines for the links between them,
// and the owner's own ideas in the --mine style. Each bubble is a real link,
// so it works with the keyboard and a screen reader; the Map | List toggle
// above it switches to the plain list of the same level. Returns HTML strings
// only (no DOM), so it renders under `node --test`.
import { esc } from "./ui.js";
import { SHOW, MAP_WIDTH, foldersOf, mapModel, layout, wrapLines } from "./map-model.js";
import { marksLabel } from "./progress-view.js";
import { NOT_COLLECTED } from "./collections.js";

const KIND_TITLE = { supports: "Supports", contradicts: "Contradicts", extends: "Builds on" };

// The Map | List toggle (an iOS segmented control) above every map level.
// The back control lives in the navigation bar (nav.js). prioFirst: the
// "Priority first" toggle's state, or null to leave it out (no owner content).
export function mapBar(view, prioFirst = null) {
  const btn = (v, label) => `<button class="seg-btn" type="button" data-act="map-view" data-id="${v}" aria-pressed="${view === v}">${label}</button>`;
  const prio = prioFirst == null ? "" : `<button class="chip chip-mine prio-first" type="button" data-act="priority-first" aria-pressed="${!!prioFirst}">Priority first</button>`;
  return `<div class="map-bar">
    <div class="seg" role="group" aria-label="Show as">${btn("map", "Map")}${btn("list", "List")}</div>${prio}
  </div>`;
}

// The owner's marks on a node: a "P1" tag above it, a check for covered,
// and a ring around a visited idea (shapes and words, never color alone).
function marksSvg(m, node, x, y) {
  if (!m) return "";
  let out = "";
  if (m.visited) out += `<circle class="visited-ring" cx="${x}" cy="${y}" r="${(node.r + 4).toFixed(1)}"/>`;
  if (m.priority) {
    const bx = x - node.r * 0.72 - 20, by = y - node.r * 0.72 - 15;
    out += `<g class="prio-tag"><rect x="${bx.toFixed(1)}" y="${by.toFixed(1)}" width="24" height="16" rx="8"/><text x="${(bx + 12).toFixed(1)}" y="${(by + 12).toFixed(1)}" text-anchor="middle">P${m.priority}</text></g>`;
  }
  if (m.covered) {
    const cx = x + node.r * 0.72, cy = y + node.r * 0.72;
    out += `<g class="covered-tag"><circle cx="${cx.toFixed(1)}" cy="${cy.toFixed(1)}" r="7.5"/><path d="M${(cx - 3.5).toFixed(1)} ${cy.toFixed(1)}l2.4 2.6 4.6-5.2"/></g>`;
  }
  return out;
}

// The filters: what to show, which saved-video folder, and (beside it) which
// of the owner's collections, or what is in none yet. mine: the owner's content.
export function mapFilters(ix, { show = "all", folder = "", collection = "" } = {}, mine = null) {
  const chips = Object.entries(SHOW).map(([k, label]) => `<button class="chip${k === "mine" ? " chip-mine" : ""}" type="button" data-act="map-show" data-id="${k}" aria-pressed="${show === k}">${esc(label)}</button>`).join("");
  const folders = foldersOf(ix);
  const pick = folders.length > 1 ? `<label class="folder-pick"><span>Folder</span>
      <select id="map-folder"><option value="">All folders</option>${folders.map((f) => `<option value="${esc(f)}"${f === folder ? " selected" : ""}>${esc(f)}</option>`).join("")}</select>
    </label>` : "";
  const cols = mine?.collections ?? [];
  const known = collection === NOT_COLLECTED || cols.some((c) => c.id === collection);
  const colPick = cols.length ? `<label class="folder-pick col-pick-map"><span>Collection</span>
      <select id="map-collection"><option value="">All collections</option>${cols.map((c) => `<option value="${esc(c.id)}"${known && c.id === collection ? " selected" : ""}>${esc(c.name)}</option>`).join("")}<option value="${NOT_COLLECTED}"${collection === NOT_COLLECTED ? " selected" : ""}>Not in a collection yet</option></select>
    </label>` : "";
  const active = [show !== "all", folder, known && collection].filter(Boolean).length;
  return `<details class="map-options" data-keep-open="map-filters">
    <summary><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 7h4m4 0h10M3 17h10m4 0h4"/><circle cx="9" cy="7" r="2"/><circle cx="15" cy="17" r="2"/></svg>
      Map filters${active ? ` <strong>${active} active</strong>` : ""}
    </summary>
    <div class="map-filters" role="group" aria-label="Filter the map">${chips}${pick}${colPick}</div>
  </details>`;
}

const tspans = (lines, x, y0, lh) => lines.map((l, k) => `<tspan x="${x}" y="${(y0 + k * lh).toFixed(1)}">${esc(l)}</tspan>`).join(" ");

function nodeSvg(node, p, mine, dimOthers) {
  const { x, y } = p;
  const kind = node.kind === "ghost" ? "idea" : node.kind;
  const m = mine?.mark && ["area", "theme", "idea"].includes(kind) ? { ...(mine.mark(kind, node.id) ?? {}), visited: kind === "idea" && !!mine.visit?.(kind, node.id) } : null;
  const marks = m ? marksLabel(mine, kind, node.id) : "";
  const wroteMark = node.wrote ? `<circle class="wrote-mark" cx="${(x + node.r * 0.72).toFixed(1)}" cy="${(y - node.r * 0.72).toFixed(1)}" r="5.5"/>` : "";
  const aria = [node.kind === "mine" ? `Your idea: ${node.label}` : node.label, node.sub, node.extra, node.wrote ? `you wrote ${node.wrote === 1 ? "once" : `${node.wrote} times`} about it` : "", node.kind === "ghost" ? "from another theme" : "", marks].filter(Boolean).join(", ");
  let shape, text;
  if (node.kind === "area" || node.kind === "theme") {
    const per = Math.max(8, Math.floor((node.r * 1.7) / 7.6));
    const lines = wrapLines(node.label, per, node.r > 44 ? 3 : 2);
    const lh = 15, total = lines.length * lh + 14;
    const y0 = y - total / 2 + 12;
    shape = `<circle class="bubble" cx="${x}" cy="${y}" r="${node.r.toFixed(1)}"/>`;
    text = `<text class="bubble-label" text-anchor="middle">${tspans(lines, x, y0, lh)}</text> <text class="bubble-sub" text-anchor="middle" x="${x}" y="${(y0 + lines.length * lh + 1).toFixed(1)}">${esc(node.sub)}</text>`;
  } else if (node.kind === "mine") {
    const s = node.r;
    shape = `<rect class="mine-node" x="${(x - s).toFixed(1)}" y="${(y - s).toFixed(1)}" width="${2 * s}" height="${2 * s}" rx="5" transform="rotate(45 ${x} ${y})"/>`;
    text = `<text class="dot-label mine-label" text-anchor="middle">${tspans(wrapLines(node.label, 16, 2), x, y + s + 15, 13)}</text>`;
  } else {
    shape = `<circle class="${node.kind === "ghost" ? "ghost" : "dot"}" cx="${x}" cy="${y}" r="${node.r.toFixed(1)}"/>`;
    text = `<text class="dot-label${node.kind === "ghost" ? " ghost-label" : ""}" text-anchor="middle">${tspans(wrapLines(node.label, node.kind === "ghost" ? 14 : 16, 2), x, y + node.r + 14, 13)}</text>`;
  }
  const zoom = node.kind === "area" || node.kind === "theme" ? " data-zoom" : "";
  const dim = dimOthers && !m?.priority ? " dim" : m?.priority ? " prio" : "";
  return `<a class="node node-${node.kind}${dim}" href="${esc(node.href)}"${zoom} aria-label="${esc(aria)}"><circle class="hit" cx="${x}" cy="${y}" r="${Math.max(node.r, 22).toFixed(1)}"/>${shape}${wroteMark}${marksSvg(m, node, x, y)}${text}</a>`;
}

function edgesSvg(edges, pos) {
  // Lines between the same pair are spread side by side, one per kind.
  const per = new Map();
  for (const e of edges) { const k = `${e.from}|${e.to}`; per.set(k, (per.get(k) ?? 0) + 1); }
  const seen = new Map();
  return edges.map((e) => {
    const a = pos.get(e.from), b = pos.get(e.to);
    if (!a || !b) return "";
    const k = `${e.from}|${e.to}`, total = per.get(k), nth = seen.get(k) ?? 0;
    seen.set(k, nth + 1);
    const off = (nth - (total - 1) / 2) * 5;
    const d = Math.hypot(b.x - a.x, b.y - a.y) || 1;
    const ox = (-(b.y - a.y) / d) * off, oy = ((b.x - a.x) / d) * off;
    const w = e.kind === "mine" ? 1.8 : 1.6 + Math.min(e.count, 4) * 0.7;
    return `<line class="edge edge-${e.kind}" x1="${(a.x + ox).toFixed(1)}" y1="${(a.y + oy).toFixed(1)}" x2="${(b.x + ox).toFixed(1)}" y2="${(b.y + oy).toFixed(1)}" stroke-width="${w.toFixed(1)}"/>`;
  }).join("");
}

function legend(model, mine) {
  const kinds = new Set(model.edges.map((e) => e.kind));
  const items = Object.entries(KIND_TITLE).filter(([k]) => kinds.has(k)).map(([k, t]) => `<li><span class="key key-${k}" aria-hidden="true"></span>${t}</li>`);
  if (model.nodes.some((x) => x.kind === "mine")) items.push(`<li><span class="key key-mine" aria-hidden="true"></span>Your idea</li>`);
  if (model.nodes.some((x) => x.wrote)) items.push(`<li><span class="key key-wrote" aria-hidden="true"></span>You wrote about it</li>`);
  if (model.nodes.some((x) => x.kind === "ghost")) items.push(`<li><span class="key key-ghost" aria-hidden="true"></span>From another theme</li>`);
  const kindOf = (x) => (x.kind === "ghost" ? "idea" : x.kind);
  const marked = (x) => mine?.mark?.(kindOf(x), x.id);
  if (model.nodes.some((x) => marked(x)?.priority)) items.push(`<li><span class="key key-prio" aria-hidden="true">P1</span>Your priority</li>`);
  if (model.nodes.some((x) => marked(x)?.covered)) items.push(`<li><span class="key key-covered" aria-hidden="true">✓</span>Covered</li>`);
  if (model.nodes.some((x) => kindOf(x) === "idea" && mine?.visit?.("idea", x.id))) items.push(`<li><span class="key key-visited" aria-hidden="true"></span>Visited</li>`);
  return items.length ? `<ul role="list" class="map-legend" aria-label="Key">${items.join("")}</ul>` : "";
}

// The map for one level (with its filters, the SVG and the key).
// level: "areas" | "area" | "theme"; name: what the map is of, for screen readers.
export function mapSection(level, id, ix, mine, filter = {}, name = "areas") {
  const model = mapModel(level, id, ix, mine, filter);
  const filters = mapFilters(ix, filter, mine);
  const filtered = (filter.show && filter.show !== "all") || filter.folder || (filter.collection && (filter.collection === NOT_COLLECTED || mine?.collections?.some((c) => c.id === filter.collection)));
  if (!model.nodes.length) {
    return `${filters}<div class="card empty map-empty"><p>${filtered ? "Nothing here matches these filters." : "Nothing to show here yet."}</p>${filtered ? `<button class="btn ghost" type="button" data-act="map-reset">Show everything</button>` : ""}</div>`;
  }
  const L = layout(model.nodes, model.edges);
  // Priority first: the prioritized nodes stay bright and the rest fade
  // (only when something on this level has a priority).
  const kindOf = (x) => (x.kind === "ghost" ? "idea" : x.kind);
  const dimOthers = !!filter.priorityFirst && model.nodes.some((x) => mine?.mark?.(kindOf(x), x.id)?.priority);
  const tap = level === "theme" ? "Tap an idea to open it." : level === "area" ? "Tap a theme to zoom in." : "Tap an area to zoom in.";
  return `${filters}
    <div class="map" data-level="${level}">
      <svg class="map-svg" viewBox="0 0 ${MAP_WIDTH} ${L.height}" role="group" aria-label="Map of ${esc(name)}. ${tap}">
        <g class="edges" aria-hidden="true">${edgesSvg(model.edges, L.pos)}</g>
        <g class="nodes">${model.nodes.map((node) => nodeSvg(node, L.pos.get(node.id), mine, dimOthers)).join("")}</g>
      </svg>
    </div>
    ${legend(model, mine)}`;
}
