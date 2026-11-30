// The navigation bar's back control: where "back" goes from each screen (the
// parent level, as a real link, so it works without browser history) and the
// short label it shows. Pure functions, unit-tested under `node --test`.
//   area                  -> Areas
//   theme                 -> its area (Areas when the area is gone)
//   idea                  -> its theme (Areas for a retired idea whose theme is gone)
//   discussions           -> Areas
//   discussion            -> Discussions
//   an own idea (Mine)    -> Mine
//   a collection (Mine)   -> Mine
//   a verse, the review   -> Verses
// The top of a tab (Today, Areas, Verses, Mine) and the welcome screen have no back.
import { hrefFor } from "./router.js";

const AREAS = { href: hrefFor(), label: "Areas" };

// route: router.js parseHash output; ix: the library index, or null.
// Returns { href, label } or null.
export function parentOf(route, ix) {
  if (route.tab === "today") return null;
  if (route.tab === "verses") return route.level === "verse" || route.level === "review" ? { href: "#verses", label: "Verses" } : null;
  if (route.tab === "mine") return route.level === "idea" || route.level === "collection" ? { href: "#mine", label: "Mine" } : null;
  if (!ix || route.level === "areas") return null;
  if (route.level === "area" || route.level === "discussions") return AREAS;
  if (route.level === "discussion") return { href: hrefFor("discussions"), label: "Discussions" };
  if (route.level === "theme") {
    const t = ix.theme(route.id), a = t && ix.area(t.areaId);
    return a ? { href: hrefFor("area", a.id), label: a.name } : AREAS;
  }
  if (route.level === "idea") {
    const t = ix.idea(route.id) ? ix.parentsOf(route.id).theme : null;
    return t ? { href: hrefFor("theme", t.id), label: t.name } : AREAS;
  }
  return AREAS;
}

// A label that fits the bar: the first words, cut at a word ("Conflict and…").
export function barLabel(text, max = 24) {
  const s = String(text ?? "").trim().replace(/\s+/g, " ");
  if (s.length <= max) return s;
  const cut = s.slice(0, max);
  const sp = cut.lastIndexOf(" ");
  return `${(sp > max / 3 ? cut.slice(0, sp) : cut.slice(0, max - 1)).replace(/[\s,.;:–-]+$/, "")}…`;
}
