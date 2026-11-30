// Collections on the pages that show an item (wave 4; the logic is in
// collections.js): the "Collections" line under an idea's or own idea's
// title, and the small "+ Collect" button on a video, a quote or a note. Both
// open the collect sheet (collect-sheet.js). Collections are the owner's own,
// so they wear --mine. HTML strings only, so it renders under `node --test`.
import { esc } from "./ui.js";

export const collectionHref = (id) => `#mine/collection/${encodeURIComponent(id)}`;

const has = (mine) => !!mine?.collectionsOf;

// data-* that tell the collect sheet which item it is for. label: its name, for the sheet.
const itemData = (type, id, label) => `data-act="collect" data-type="${esc(type)}" data-id="${esc(id)}" data-label="${esc(label)}"`;

// The small button beside "+ Note" (a video, a quote, a note card).
export function collectBtn(mine, type, id, label, what = label) {
  if (!has(mine)) return "";
  const n = mine.collectionsOf(type, id).length;
  return `<button class="link-btn collect-on" type="button" ${itemData(type, id, label)} aria-haspopup="dialog">${n ? `Collected <span aria-hidden="true">✓</span>` : "+ Collect"}<span class="visually-hidden">: ${esc(what)}${n ? `, in ${n === 1 ? "1 collection" : `${n} collections`}` : ""}</span></button>`;
}

// The line under an idea's (or own idea's) title: the collections it is in,
// each a link to its page, and "Add to collection".
export function collectLine(mine, type, id, label) {
  if (!has(mine)) return "";
  const cols = mine.collectionsOf(type, id);
  const chips = cols.map((c) => `<li><a class="col-chip" href="${esc(collectionHref(c.id))}">${esc(c.name)}</a></li>`).join("");
  return `<div class="collect-line">
    ${cols.length ? `<span class="collect-label" id="in-cols-${esc(id)}">In</span><ul role="list" class="col-chips" aria-labelledby="in-cols-${esc(id)}">${chips}</ul>` : ""}
    <button class="mark-btn collect-btn" type="button" id="collect-btn" ${itemData(type, id, label)} aria-haspopup="dialog">${cols.length ? "Collections" : "+ Add to collection"}<span class="visually-hidden">: ${esc(label)}</span></button>
  </div>`;
}
