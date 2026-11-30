// Hash routes. Each screen has its own URL hash, so the browser's back
// button (and the iOS back swipe) moves up a level through history on its own.
//   #today                   the day's idea (also the empty hash)
//   #explore                 the areas
//   #explore/area/<id>       an area's themes
//   #explore/theme/<id>      a theme's ideas
//   #explore/idea/<id>       an idea
//   #explore/discussions     Claude's discussions (tensions between ideas)
//   #explore/discussion/<id> one discussion
//   #mine                    everything the owner wrote
//   #mine/idea/<id>          one of the owner's own ideas
//   #mine/collection/<id>    one of the owner's collections
//   #verses                  the verses: memorizing, shared, yours, all
//   #verses/verse/<key>      one verse (its key is its normalized reference)
//   #verses/review           the memorization review
// Pure functions, unit-tested under `node --test`.

// The tabs this version shows, in tab bar order. An empty hash opens Today;
// an unknown tab opens Explore.
export const TABS = ["today", "explore", "verses", "mine"];
export const LEVELS = ["area", "theme", "idea", "discussion"];
const TAB_LEVELS = { today: [], explore: LEVELS, mine: ["idea", "collection"], verses: ["verse"] };
// Levels that are a list with no id.
const TAB_LISTS = { today: [], explore: ["discussions"], mine: [], verses: ["review"] };
const TAB_HOME = { today: "home", explore: "areas", mine: "home", verses: "home" };
const HOME = { tab: "explore", level: "areas", id: null };
const TODAY = { tab: "today", level: "home", id: null };

export function parseHash(hash = "") {
  const parts = String(hash).replace(/^#\/?/, "").split("/").filter(Boolean);
  if (!parts.length) return { ...TODAY };
  if (!TABS.includes(parts[0])) return { ...HOME };
  const [tab, level, ...rest] = parts;
  const home = { tab, level: TAB_HOME[tab], id: null };
  if (TAB_LISTS[tab].includes(level)) return { tab, level, id: null };
  if (!TAB_LEVELS[tab].includes(level) || !rest.length) return home;
  let id;
  try { id = decodeURIComponent(rest.join("/")); } catch { return home; }
  return { tab, level, id };
}

export function hrefFor(level = "areas", id = null) {
  if (level === "discussions") return "#explore/discussions";
  if (level === "areas" || !LEVELS.includes(level) || id == null) return "#explore";
  return `#explore/${level}/${encodeURIComponent(id)}`;
}
