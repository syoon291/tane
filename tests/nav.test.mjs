import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { parseLibrary, buildIndex } from "../library.js";
import { parseHash } from "../router.js";
import { parentOf, barLabel } from "../nav.js";

const ix = buildIndex(parseLibrary(readFileSync(new URL("../demo/library.json", import.meta.url), "utf8")).library);
const back = (hash, x = ix) => parentOf(parseHash(hash), x);

test("the top of each tab has no back control", () => {
  assert.equal(back("#explore"), null);
  assert.equal(back(""), null);
  assert.equal(back("#mine"), null);
  // No library yet (the welcome screen): nothing to go back to.
  assert.equal(back("#explore/idea/idea-0a1b01", null), null);
});

test("every level below the top goes back to its parent", () => {
  assert.deepEqual(back("#explore/area/area-a1c3e5"), { href: "#explore", label: "Areas" });
  assert.deepEqual(back("#explore/theme/theme-1a2b3c"), { href: "#explore/area/area-a1c3e5", label: "Attention and time" });
  assert.deepEqual(back("#explore/idea/idea-0a1b01"), { href: "#explore/theme/theme-1a2b3c", label: "Doing less, deliberately" });
  assert.deepEqual(back("#explore/discussions"), { href: "#explore", label: "Areas" });
  assert.deepEqual(back("#explore/discussion/disc-01a2b3"), { href: "#explore/discussions", label: "Discussions" });
  assert.deepEqual(back("#mine/idea/mine-1"), { href: "#mine", label: "Mine" });
});

test("a retired idea whose theme is gone, and unknown ids, go back to Areas", () => {
  assert.deepEqual(back("#explore/idea/idea-0a1b10"), { href: "#explore", label: "Areas" });
  assert.deepEqual(back("#explore/idea/nope"), { href: "#explore", label: "Areas" });
  assert.deepEqual(back("#explore/theme/nope"), { href: "#explore", label: "Areas" });
});

test("barLabel keeps short names and cuts long ones at a word", () => {
  assert.equal(barLabel("Areas"), "Areas");
  assert.equal(barLabel("Conflict and repair"), "Conflict and repair");
  assert.equal(barLabel("Doing less, deliberately"), "Doing less, deliberately");
  assert.equal(barLabel("Doing less, deliberately", 18), "Doing less…");
  assert.equal(barLabel("Small habits that compound over the years"), "Small habits that…");
  assert.equal(barLabel("Supercalifragilisticexpialidociously"), "Supercalifragilisticexp…");
  assert.equal(barLabel("  spaced   out  "), "spaced out");
  assert.equal(barLabel(undefined), "");
});
