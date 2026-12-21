// Checks that the course has no steps, and that trails stay inside the track.
import * as g from "./terrain.js";
import assert from "node:assert/strict";
let worst = { grade: 0, road: 0, edge: 0, path: 0, bank: 0 },
  slopeMin = 0;
for (let o = 0; o < 7; o++) {
  g.select(o);
  for (let s = 0; s < g.span * 7; s += 0.25) {
    for (const k of ["grade", "road", "edge", "path"])
      worst[k] = Math.max(worst[k], Math.abs(g[k](s + 0.25) - g[k](s)));
    for (const x of [-4, 0, 4])
      worst.bank = Math.max(
        worst.bank,
        Math.abs(g.bank(s + 0.25, x) - g.bank(s, x)),
      );
    slopeMin = Math.min(slopeMin, g.slope(s));
    const e = g.edge(s);
    for (const side of [-1, 1])
      assert.ok(
        Math.abs(g.path(s, side)) < e - 0.3,
        `path leaves track: zone ${g.zone(s)} s=${s}`,
      );
    if (g.wide(s) > 0.7) {
      assert.ok(Math.abs(g.alt(s)) < e - 0.3, "alt leaves track");
      assert.ok(
        Math.abs(g.alt(s) - g.path(s)) > 2.6,
        `trails touch: zone ${g.zone(s)} d=${g.local(s)} gap ${g.alt(s) - g.path(s)}`,
      );
    }
  }
}
console.log(
  "largest change per 0.25 m",
  worst,
  "steepest",
  (slopeMin * 57.3).toFixed(1) + " deg",
);
