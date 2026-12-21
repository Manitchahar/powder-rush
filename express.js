import * as T from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import { grade, road, span, zone } from "./terrain.js";

// The Crown Express: a crimson and gold steam train that crosses the Pine
// Valley run on a tall stone viaduct. Everything is in metres. Inside a site,
// x runs along the rails, y is height above the trail, +z faces the player.
const { sin, cos, PI, abs, exp, floor, hypot, sqrt } = Math;
const smooth = T.MathUtils.smoothstep;

// at: distance along the world. meet: distance at which the engine is centred
// over the trail. pace: rail metres per trail metre. dir: direction of travel.
export const crossings = [
  { at: 98, meet: 49, pace: 0.95, dir: 1 },
  { at: 490, meet: 442, pace: 0.9, dir: -1 },
];
const DECK = 10.4, // top of the rails
  END = 81, // the train is only drawn between the tunnel mouths
  SIGHT = 232, // ground tiles exist at least this far ahead
  CARS = 4,
  DRIVER = 1.2,
  THROW = 0.56;

const RED = 0xb80d19,
  DEEP = 0x7d0d1c,
  GOLD = 0xffb72e,
  CREAM = 0xffe9c4,
  COAL = 0x1b2333,
  STEEL = 0xaebdd0,
  SNOW = 0xf7fbff,
  GLOW = 0xffc25a,
  STONE = 0xa9b2c6,
  TRIM = 0xd9d6d3;
// Surface kinds understood by the shared material.
const MATTE = 0,
  ENAMEL = 1,
  METAL = 2,
  LAMP = 3,
  MASONRY = 4;

/* ---------- geometry ---------- */

function kit() {
  const parts = [],
    tint = new T.Color();
  function add(g, color, kind, x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0) {
    if (g.index) g = g.toNonIndexed();
    g.rotateX(rx).rotateZ(rz).rotateY(ry).translate(x, y, z);
    const n = g.attributes.position.count;
    if (!g.attributes.color) {
      const c = new Float32Array(n * 3);
      tint.set(color);
      for (let i = 0; i < c.length; i += 3) tint.toArray(c, i);
      g.setAttribute("color", new T.BufferAttribute(c, 3));
    }
    g.setAttribute(
      "kind",
      new T.BufferAttribute(new Float32Array(n).fill(kind), 1),
    );
    g.deleteAttribute("uv");
    parts.push(g);
  }
  const box = (c, k, w, h, d, ...p) =>
    add(new T.BoxGeometry(w, h, d), c, k, ...p);
  // A cylinder lying along the rails.
  const barrel = (c, k, r, len, x, y, z, seg = 8, r2 = r) =>
    add(
      new T.CylinderGeometry(r2, r, len, Math.min(seg, 8)).rotateZ(-PI / 2),
      c,
      k,
      x,
      y,
      z,
    );
  const gem = (c, k, w, h, d, x, y, z, detail = 0, rz = 0) =>
    add(
      new T.IcosahedronGeometry(1, 0).scale(w, h, d),
      c,
      k,
      x,
      y,
      z,
      0,
      0,
      rz,
    );
  const ring = (c, k, r, w, x, y, z, ry = 0, seg = 8, arc = PI * 2) =>
    add(new T.TorusGeometry(r, w, 3, Math.min(seg, 8), arc), c, k, x, y, z, 0, ry);
  const turned = (c, k, points, x, y, z, seg = 7) =>
    add(
      new T.LatheGeometry(
        points.map((p) => new T.Vector2(...p)),
        Math.min(seg, 7),
      ),
      c,
      k,
      x,
      y,
      z,
    );
  const slab = (c, k, shape, depth, x, y, z, curve = 2) =>
    add(
      new T.ExtrudeGeometry(shape, {
        depth,
        bevelEnabled: false,
        curveSegments: Math.min(curve, 2),
      }),
      c,
      k,
      x,
      y,
      z,
    );
  function star(c, k, r, x, y, z, points = 8) {
    const s = new T.Shape();
    for (let i = 0; i < points * 2; i++) {
      const a = (i * PI) / points,
        q = i % 2 ? r * 0.45 : r;
      s[i ? "lineTo" : "moveTo"](q * sin(a), q * cos(a));
    }
    slab(c, k, s, 0.07, x, y, z);
  }
  // Gold filigree. An Euler spiral curls at both ends by itself.
  // surface(y) can wrap the ornament round a boiler.
  function scroll(x, y, z, len, flip = 1, curl = 8.6, bend = false, surface) {
    const half = [[0, 0]],
      n = 6;
    let px = 0,
      py = 0;
    for (let i = 0; i < n; i++) {
      const u = (i + 0.5) / n,
        a = curl * u * u;
      px += cos(a) / n;
      py += sin(a) / n;
      half.push([px, py]);
    }
    const line = [
      ...half
        .slice(1)
        .reverse()
        .map(([a, b]) => [-a, bend ? b : -b]),
      ...half,
    ].map(([a, b]) => {
      const h = y + b * len * flip;
      return new T.Vector3(x + a * len, h, surface ? surface(h) : z);
    });
    add(
      new T.TubeGeometry(
        new T.CatmullRomCurve3(line),
        7,
        0.045 + len * 0.012,
        3,
      ),
      GOLD,
      METAL,
    );
    gem(GOLD, METAL, 0.12, 0.12, 0.07, x, y, surface ? surface(y) : z, 0);
  }
  // Rock with snow on every face that looks up.
  function crag(w, h, d, x, y, z, seed) {
    const g = new T.IcosahedronGeometry(1, 1),
      p = g.attributes.position;
    for (let i = 0; i < p.count; i++) {
      const a = p.getX(i),
        b = p.getY(i),
        c = p.getZ(i),
        q =
          1 +
          0.13 * sin(a * 5.1 + seed) * cos(c * 4.3 - seed) +
          0.1 * sin(b * 7.7 + seed * 2);
      p.setXYZ(i, a * q * w, b * q * h, c * q * d);
    }
    g.computeVertexNormals();
    const c = new Float32Array(p.count * 3),
      up = g.attributes.normal;
    for (let i = 0; i < p.count; i++) {
      tint.set(
        up.getY(i) > 0.42 ? SNOW : floor(i / 3) % 3 ? 0x7488a8 : 0x647796,
      );
      tint.toArray(c, i * 3);
    }
    g.setAttribute("color", new T.BufferAttribute(c, 3));
    add(g, 0, MATTE, x, y, z);
  }
  return {
    add,
    box,
    barrel,
    gem,
    ring,
    turned,
    slab,
    star,
    scroll,
    crag,
    done: () => {
      const g = mergeGeometries(parts);
      for (const p of parts) p.dispose();
      return g;
    },
  };
}

function arched(w, h) {
  // A window with a round head, centred on its base.
  const s = new T.Shape(),
    r = w / 2;
  s.moveTo(-r, 0);
  s.lineTo(r, 0);
  s.lineTo(r, h - r);
  s.absarc(0, h - r, r, 0, PI, false);
  s.lineTo(-r, 0);
  return s;
}
function penguin(k, x, y, z, hat, size = 1) {
  const q = size;
  k.gem(0x1d3560, MATTE, 0.36 * q, 0.42 * q, 0.24, x, y + 0.02, z);
  k.gem(0x1d3560, MATTE, 0.42 * q, 0.36 * q, 0.2, x, y - 0.5 * q, z - 0.03, 0);
  k.gem(SNOW, MATTE, 0.27 * q, 0.27 * q, 0.13, x, y - 0.04 * q, z + 0.16);
  k.gem(0xff9d1c, MATTE, 0.12 * q, 0.06 * q, 0.16, x, y - 0.09 * q, z + 0.3, 0);
  for (const e of [-0.12, 0.12])
    k.gem(
      0x0c1730,
      ENAMEL,
      0.045 * q,
      0.06 * q,
      0.04,
      x + e * q,
      y + 0.05 * q,
      z + 0.28,
      0,
    );
  k.box(hat, MATTE, 0.78 * q, 0.1 * q, 0.44, x, y + 0.26 * q, z + 0.03);
  k.box(hat, MATTE, 0.5 * q, 0.26 * q, 0.34, x, y + 0.42 * q, z);
  k.box(hat, MATTE, 0.5 * q, 0.13 * q, 0.44, x, y - 0.36 * q, z + 0.04);
}

function buildEngine() {
  const k = kit(),
    Y = 4.1,
    R = 1.45,
    round = (y) => sqrt(Math.max(0.05, (R + 0.05) ** 2 - (y - Y) ** 2));
  // Frame, running board and plough.
  k.box(COAL, MATTE, 13.2, 0.5, 2, 0, 1.5, 0);
  k.box(DEEP, ENAMEL, 10.9, 0.2, 3.5, 1.5, 2.62, 0);
  k.box(GOLD, METAL, 10.9, 0.09, 0.08, 1.5, 2.67, 1.77);
  k.box(RED, ENAMEL, 0.4, 1, 3.4, 7, 1.7, 0);
  k.box(GOLD, METAL, 0.44, 0.1, 3.44, 7, 2.2, 0);
  for (const z of [-1.05, 1.05]) {
    k.barrel(COAL, ENAMEL, 0.15, 0.6, 7.4, 1.75, z, 10);
    k.barrel(GOLD, METAL, 0.36, 0.12, 7.75, 1.75, z, 16);
  }
  const wedge = new T.Shape();
  wedge.moveTo(0, -1.75);
  wedge.lineTo(1.9, 0);
  wedge.lineTo(0, 1.75);
  wedge.lineTo(0, -1.75);
  k.add(
    new T.ExtrudeGeometry(wedge, {
      depth: 1.05,
      bevelEnabled: false,
    }).rotateX(-PI / 2),
    RED,
    ENAMEL,
    7.1,
    0.18,
    0,
  );
  const plough = Math.atan2(1.75, 1.9);
  for (const y of [0.28, 1.22])
    k.box(GOLD, METAL, 2.6, 0.1, 0.1, 8.06, y, 0.9, 0, plough);
  k.gem(SNOW, MATTE, 1.15, 0.3, 1.05, 7.6, 1.26, 0);
  // Boiler, bands and filigree.
  k.barrel(RED, ENAMEL, R, 8, 0.4, Y, 0, 30);
  for (const x of [-3.35, -1.2, 0.95, 3.1])
    k.barrel(GOLD, METAL, R + 0.045, 0.15, x, Y, 0, 30);
  for (const x of [-2.27, -0.12, 2.03]) {
    k.scroll(x, Y + 0.42, 0, 0.92, 1, 8.6, false, round);
    k.scroll(x, Y - 0.62, 0, 0.72, -1, 7.4, true, round);
  }
  // Smokebox.
  k.barrel(COAL, ENAMEL, R + 0.08, 2.3, 5.45, Y, 0, 30);
  k.barrel(GOLD, METAL, R + 0.13, 0.17, 4.32, Y, 0, 30);
  k.barrel(GOLD, METAL, R + 0.13, 0.13, 6.58, Y, 0, 30);
  k.barrel(COAL, ENAMEL, 1.2, 0.35, 6.75, Y, 0, 24, 0.75);
  k.add(
    new T.ConeGeometry(0.34, 0.45, 8).rotateZ(-PI / 2),
    GOLD,
    METAL,
    7.1,
    Y,
    0,
  );
  for (let j = 0; j < 9; j++) {
    const a = 0.25 + (j * (PI - 0.5)) / 8;
    k.gem(
      GOLD,
      METAL,
      0.06,
      0.06,
      0.06,
      4.75,
      Y + 1.55 * cos(a),
      1.55 * sin(a),
      0,
    );
    k.gem(
      GOLD,
      METAL,
      0.06,
      0.06,
      0.06,
      6.25,
      Y + 1.55 * cos(a),
      1.55 * sin(a),
      0,
    );
  }
  k.star(GOLD, METAL, 0.72, 5.5, Y, 1.5);
  k.gem(RED, ENAMEL, 0.24, 0.24, 0.13, 5.5, Y, 1.6);
  // The chimney wears a crown.
  k.turned(
    COAL,
    ENAMEL,
    [
      [0.72, 0],
      [0.5, 0.3],
      [0.44, 0.9],
      [0.62, 1.4],
      [0.84, 1.75],
      [0.5, 1.8],
    ],
    5.5,
    5.45,
    0,
  );
  k.turned(
    GOLD,
    METAL,
    [
      [0.86, 0],
      [0.94, 0.1],
      [0.86, 0.24],
      [0.6, 0.24],
    ],
    5.5,
    7.1,
    0,
  );
  k.turned(
    GOLD,
    METAL,
    [
      [0.49, 0],
      [0.55, 0.09],
      [0.49, 0.18],
    ],
    5.5,
    6.05,
    0,
  );
  for (let j = 0; j < 8; j++) {
    const a = (j * PI) / 4 + 0.39;
    k.add(
      new T.ConeGeometry(0.17, 0.42, 4),
      GOLD,
      METAL,
      5.5 + 0.78 * sin(a),
      7.48,
      0.78 * cos(a),
    );
    k.gem(
      GOLD,
      METAL,
      0.08,
      0.08,
      0.08,
      5.5 + 0.78 * sin(a),
      7.73,
      0.78 * cos(a),
      0,
    );
  }
  // Domes, bell and whistle.
  const dome = [
    [0.86, 0],
    [0.66, 0.16],
    [0.62, 0.7],
    [0.5, 1.02],
    [0.26, 1.2],
    [0.01, 1.26],
  ];
  k.turned(GOLD, METAL, dome, 2.05, 5.42, 0);
  k.turned(RED, ENAMEL, dome, -1.3, 5.38, 0);
  k.turned(
    GOLD,
    METAL,
    [
      [0.63, 0],
      [0.7, 0.07],
      [0.63, 0.14],
    ],
    -1.3,
    5.86,
    0,
  );
  k.gem(GOLD, METAL, 0.14, 0.18, 0.14, -1.3, 6.72, 0, 0);
  for (const x of [3.35, 4.05])
    k.box(GOLD, METAL, 0.08, 0.95, 0.08, x, 5.95, 0);
  k.box(GOLD, METAL, 0.8, 0.09, 0.1, 3.7, 6.42, 0);
  k.turned(
    GOLD,
    METAL,
    [
      [0.34, 0],
      [0.23, 0.16],
      [0.17, 0.44],
      [0.01, 0.52],
    ],
    3.7,
    5.86,
    0,
    12,
  );
  k.barrel(GOLD, METAL, 0.05, 6.8, 0.9, 5.05, 1.22, 6);
  k.turned(
    GOLD,
    METAL,
    [
      [0.07, 0],
      [0.07, 0.6],
      [0.16, 0.64],
      [0.16, 1.05],
      [0.01, 1.14],
    ],
    -2.85,
    5.4,
    0.35,
    8,
  );
  // Headlamp.
  k.box(COAL, ENAMEL, 0.5, 0.16, 0.8, 6.5, 5.62, 0);
  k.barrel(GOLD, METAL, 0.46, 0.75, 6.6, 6.05, 0, 18, 0.52);
  k.barrel(0xfff2c0, LAMP, 0.43, 0.06, 7, 6.05, 0, 16);
  k.gem(0xfff2c0, LAMP, 0.17, 0.17, 0.1, 6.6, 6.05, 0.48);
  // Cylinder and valve chest, wheel splashers and firebox.
  k.barrel(RED, ENAMEL, 0.6, 1.9, 5.05, 1.6, 1.62, 18);
  for (const x of [4.1, 5.98])
    k.barrel(GOLD, METAL, 0.66, 0.15, x, 1.6, 1.62, 18);
  k.barrel(COAL, ENAMEL, 0.34, 1.6, 5.05, 2.3, 1.62, 12);
  k.star(GOLD, METAL, 0.36, 5.05, 1.6, 2.2, 6);
  for (const x of [-2.6, 0, 2.6])
    k.ring(GOLD, METAL, 1.36, 0.06, x, 1.35, 1.76, 0, 18, PI);
  k.box(COAL, MATTE, 2.4, 1.1, 2.4, -3.2, 2.9, 0);
  k.box(0xff7a22, LAMP, 1.5, 0.18, 0.06, -3.3, 2.42, 1.24);
  // Cab.
  k.box(RED, ENAMEL, 3.3, 3.15, 3.3, -5.55, 3.95, 0);
  k.box(DEEP, ENAMEL, 3.36, 0.95, 3.36, -5.55, 2.85, 0);
  for (const y of [2.4, 3.34, 5.46])
    k.box(GOLD, METAL, 3.38, 0.08, 3.4, -5.55, y, 0);
  for (const x of [-7.18, -3.92])
    k.box(GOLD, METAL, 0.1, 3.1, 0.1, x, 3.95, 1.67);
  k.slab(GOLD, METAL, arched(1.5, 1.78), 0.06, -5, 3.55, 1.64);
  k.slab(GLOW, LAMP, arched(1.28, 1.6), 0.06, -5, 3.63, 1.67);
  k.slab(GOLD, METAL, arched(0.86, 1.62), 0.06, -6.45, 3.6, 1.64);
  k.slab(GLOW, LAMP, arched(0.68, 1.45), 0.06, -6.45, 3.68, 1.67);
  k.scroll(-5.55, 2.87, 1.73, 0.95, 1, 8.8);
  penguin(k, -4.95, 4.34, 1.78, 0x1f63c6, 1.15);
  const roof = new T.Shape();
  roof.absarc(0, 0, 2.35, PI * 0.24, PI * 0.76, false);
  roof.absarc(0, 0, 2.15, PI * 0.76, PI * 0.24, true);
  const lid = (c, kind, len, x, y, grow = 1) =>
    k.add(
      new T.ExtrudeGeometry(roof, {
        depth: len,
        bevelEnabled: false,
        curveSegments: 10,
      })
        .scale(grow, 1, 1)
        .rotateY(PI / 2)
        .translate(-len / 2, 0, 0),
      c,
      kind,
      x,
      y,
      0,
    );
  lid(COAL, ENAMEL, 4.1, -5.6, 3.98, 1.17);
  lid(GOLD, METAL, 0.12, -3.52, 4.01, 1.18);
  lid(GOLD, METAL, 0.12, -7.68, 4.01, 1.18);
  lid(SNOW, MATTE, 3.7, -5.6, 4.13, 0.98);
  // Tender.
  const tx = -11.05;
  k.box(COAL, MATTE, 6.6, 0.45, 2.3, tx, 1.35, 0);
  k.box(RED, ENAMEL, 6.1, 2.35, 3.2, tx, 2.75, 0);
  k.box(DEEP, ENAMEL, 5.2, 1.5, 3.26, tx, 2.75, 0);
  for (const y of [1.62, 3.9]) k.box(GOLD, METAL, 6.2, 0.12, 3.3, tx, y, 0);
  for (const x of [-3.02, 3.02])
    k.box(GOLD, METAL, 0.12, 2.3, 0.1, tx + x, 2.75, 1.62);
  for (const x of [-1.62, 1.62])
    k.scroll(tx + x, 2.75, 1.68, 0.98, x > 0 ? 1 : -1);
  k.ring(GOLD, METAL, 0.56, 0.07, tx, 2.75, 1.68);
  k.star(GOLD, METAL, 0.48, tx, 2.75, 1.64);
  for (let j = 0; j < 13; j++)
    k.gem(
      j % 4 ? COAL : 0x2c374d,
      ENAMEL,
      0.62,
      0.46 + 0.22 * sin(j * 5),
      0.6,
      tx - 2.3 + j * 0.38,
      4.05 + 0.22 * sin(j * 2.1),
      0.75 * sin(j * 2.4),
      0,
      j,
    );
  k.gem(SNOW, MATTE, 1.3, 0.24, 0.8, tx - 1.3, 4.5, -0.1);
  k.box(COAL, MATTE, 1, 0.22, 0.4, -7.6, 1.45, 0);
  return k.done();
}

function buildCoach() {
  const k = kit(),
    L = 14.9;
  k.box(COAL, MATTE, L - 0.6, 0.4, 2.2, 0, 1.2, 0);
  k.box(RED, ENAMEL, L, 1.72, 3.2, 0, 2.2, 0);
  k.box(CREAM, ENAMEL, L, 1.75, 3.1, 0, 3.92, 0);
  k.box(RED, ENAMEL, L, 0.38, 3.2, 0, 4.92, 0);
  for (const y of [1.4, 3.05, 4.77])
    k.box(GOLD, METAL, L + 0.06, 0.09, 3.27, 0, y, 0);
  k.box(GOLD, METAL, L + 0.2, 0.13, 3.42, 0, 5.15, 0);
  const roof = new T.Shape();
  roof.moveTo(-1.66, 0);
  roof.quadraticCurveTo(-1.5, 0.78, 0, 0.86);
  roof.quadraticCurveTo(1.5, 0.78, 1.66, 0);
  const lid = (c, kind, len, y, w) =>
    k.add(
      new T.ExtrudeGeometry(roof, {
        depth: len,
        bevelEnabled: false,
        curveSegments: 5,
      })
        .scale(w, 1, 1)
        .rotateY(PI / 2)
        .translate(-len / 2, 0, 0),
      c,
      kind,
      0,
      y,
      0,
    );
  lid(0x1f4668, ENAMEL, L + 0.2, 5.2, 1);
  lid(SNOW, MATTE, L - 0.5, 5.36, 0.86);
  for (let j = 0; j < 4; j++)
    k.barrel(GOLD, METAL, 0.2, 0.7, -5.4 + j * 3.6, 6.24, 0, 8);
  const hats = [
    0xe5332a, 0x2f8fe0, 0xffb72e, 0x36a866, 0xb65ad8, 0xff7f50, 0x2f8fe0,
  ];
  for (let j = 0; j < 7; j++) {
    const x = (j - 3) * 1.82;
    k.slab(GOLD, METAL, arched(1.42, 1.62), 0.06, x, 3.1, 1.53);
    k.slab(GLOW, LAMP, arched(1.2, 1.46), 0.05, x, 3.17, 1.57);
    if (j === 2 || j === 5) {
      // A set table: lamp, cloth and a slice of cake.
      k.box(SNOW, MATTE, 0.9, 0.12, 0.1, x, 3.35, 1.66);
      k.add(
        new T.ConeGeometry(0.24, 0.26, 8),
        0xff5a3c,
        LAMP,
        x - 0.12,
        3.86,
        1.68,
      );
      k.box(GOLD, METAL, 0.05, 0.36, 0.05, x - 0.12, 3.58, 1.68);
      k.box(0xff9fb8, MATTE, 0.24, 0.16, 0.06, x + 0.27, 3.5, 1.68);
    } else
      penguin(
        k,
        x + 0.12 * sin(j * 4),
        3.78 + 0.08 * sin(j * 7),
        1.6,
        hats[j],
        0.92,
      );
  }
  for (const x of [-4.55, 0, 4.55])
    k.scroll(x, 2.22, 1.65, 1.05, x > 0 ? -1 : 1);
  for (const x of [-2.27, 2.27]) {
    k.ring(GOLD, METAL, 0.42, 0.05, x, 2.22, 1.64, 0, 18);
    k.star(GOLD, METAL, 0.35, x, 2.22, 1.6);
  }
  for (const x of [-6.95, 6.95]) {
    k.box(DEEP, ENAMEL, 0.78, 3.2, 0.06, x, 3, 1.62);
    k.slab(GLOW, LAMP, arched(0.46, 1), 0.05, x, 3.35, 1.63);
    k.gem(GOLD, METAL, 0.07, 0.07, 0.07, x - 0.26, 2.75, 1.7, 0);
  }
  for (const x of [-5.1, 5.1]) {
    k.box(COAL, ENAMEL, 3, 0.3, 0.18, x, 0.72, 1.52);
    for (const w of [-0.95, 0.95])
      k.box(GOLD, METAL, 0.3, 0.3, 0.12, x + w, 0.6, 1.62);
  }
  k.box(0x33404f, MATTE, 3.6, 0.55, 1.9, 0, 0.85, 0);
  // Corridor bellows to the next coach.
  k.box(COAL, MATTE, 1.3, 3.2, 2, L / 2 + 0.55, 3.1, 0);
  return k.done();
}

function buildWheel() {
  // Unit radius. The counterweight makes the spin easy to read.
  const k = kit();
  k.ring(STEEL, METAL, 0.93, 0.085, 0, 0, 0, 0, 22);
  k.ring(RED, ENAMEL, 0.81, 0.07, 0, 0, 0, 0, 20);
  for (let j = 0; j < 5; j++)
    k.box(RED, ENAMEL, 1.62, 0.085, 0.09, 0, 0, 0, 0, 0, (j * PI) / 5);
  k.add(
    new T.CylinderGeometry(0.22, 0.22, 0.24, 7),
    GOLD,
    METAL,
    0,
    0,
    0.03,
    PI / 2,
  );
  const w = new T.Shape();
  w.absarc(0, 0, 0.8, PI * 0.72, PI * 1.28, false);
  w.lineTo(0.8 * cos(PI * 0.72), 0.8 * sin(PI * 0.72));
  k.slab(DEEP, ENAMEL, w, 0.12, 0, 0, -0.02, 6);
  return k.done();
}

// Even steps along an arch: x, y, outward angle and step length. Higher
// squareness lifts the shoulders, which gives a jumping rider more headroom.
function trace([x, a, y, b, square], steps) {
  const fine = [],
    n = 600,
    q = 2 / square;
  let run = 0;
  for (let i = 0; i <= n; i++) {
    const u = (i * PI) / n,
      c = cos(u),
      px = a * Math.sign(c) * abs(c) ** q,
      py = b * Math.max(0, sin(u)) ** q;
    if (i) run += hypot(px - fine[i - 1][0], py - fine[i - 1][1]);
    fine.push([px, py, run]);
  }
  let i = 0;
  return Array.from({ length: steps + 1 }, (_, j) => {
    while (i < n && fine[i][2] < (run * j) / steps) i++;
    const [px, py] = fine[i];
    return [
      x + px,
      y + py,
      Math.atan2(
        (py / b) ** (square - 1) / b,
        (Math.sign(px) * (abs(px) / a) ** (square - 1)) / a,
      ),
      run / steps,
    ];
  });
}

const PIERS = [11.1, 25.6, 39.8, 54, 68.2];
function buildViaduct() {
  const k = kit(),
    top = 9.8,
    foot = -7;
  // One continuous wall with a grand arch over the trail.
  // [centre, half span, springing height, rise, squareness]
  const arches = [[0, 9.3, 3.2, 5.9, 3]];
  for (const x of [18.5, 32.7, 46.9, 61.1])
    arches.push([x, 5.6, 3.5, 5.6, 2], [-x, 5.6, 3.5, 5.6, 2]);
  arches.sort((a, b) => b[0] - a[0]);
  const wall = new T.Shape();
  wall.moveTo(-93, foot);
  wall.lineTo(-93, top);
  wall.lineTo(93, top);
  wall.lineTo(93, foot);
  for (const arch of arches) {
    const [x, a] = arch;
    wall.lineTo(x + a, foot);
    for (const [px, py] of trace(arch, 20)) wall.lineTo(px, py);
    wall.lineTo(x - a, foot);
  }
  wall.lineTo(-93, foot);
  k.slab(STONE, MASONRY, wall, 5, 0, 0, -2.5);
  // Dressed stones round every arch.
  for (const arch of arches) {
    const n = arch[0] ? 13 : 19,
      line = trace(arch, n * 2);
    for (let j = 0; j < n; j++) {
      const [px, py, angle, pitch] = line[j * 2 + 1],
        key = j === (n - 1) / 2,
        tall = key ? 0.85 : 0.62;
      k.box(
        key ? SNOW : j % 2 ? TRIM : 0xc3c6d2,
        MATTE,
        tall,
        pitch * 2 - 0.05,
        0.42,
        px + cos(angle) * tall * 0.5,
        py + sin(angle) * tall * 0.5,
        2.48,
        0,
        0,
        angle,
      );
    }
  }
  // Fairy lights inside the grand arch.
  trace([0, 9.16, 3.2, 5.76, 3], 26).forEach(([px, py], j) =>
    k.gem(j % 3 ? GLOW : 0xff6a4a, LAMP, 0.13, 0.16, 0.13, px, py, 2.62, 0),
  );
  // Cornice, ballast, rails and snow.
  k.box(TRIM, MATTE, 170, 0.34, 6.3, 0, top + 0.14, 0);
  k.box(SNOW, MATTE, 170, 0.14, 6.16, 0, top + 0.37, 0);
  for (const z of [-1.35, 1.35])
    k.box(STEEL, METAL, 170, 0.17, 0.16, 0, DECK - 0.08, z);
  for (let j = 0; j < 40; j++) {
    const x = -75.2 + j * 1.6;
    k.box(TRIM, MATTE, 0.5, 0.36, 0.42, x, top - 0.18, 2.68);
    if (j % 2 && abs(x) > 6)
      k.add(
        new T.ConeGeometry(0.1, 0.5 + 0.35 * sin(j * 9) ** 2, 4),
        0xd6f2ff,
        ENAMEL,
        x + 0.8,
        top - 0.28,
        3.02,
        PI,
      );
    else if (j % 3 === 0)
      k.gem(
        SNOW,
        MATTE,
        1.5,
        0.17 + 0.1 * sin(j * 4) ** 2,
        0.4,
        x,
        top + 0.4,
        2.85,
        0,
      );
  }
  for (const side of [-1, 1]) {
    PIERS.forEach((p, i) => {
      const x = side * p,
        grand = i === 0,
        w = grand ? 2.7 : 2.1;
      k.add(
        new T.BoxGeometry(w, 15.2, 1.1).translate(0, 0, 0),
        STONE,
        MASONRY,
        x,
        0.6,
        2.75,
      );
      k.box(TRIM, MATTE, w + 0.4, 0.36, 1.5, x, 3.35, 2.75);
      k.gem(SNOW, MATTE, w * 0.6, 0.18, 0.6, x, 3.56, 3.02, 0);
      k.box(TRIM, MATTE, w + 0.3, 0.42, 1.35, x, 8.35, 2.75);
      // Lamp posts: beside the trail in front, elsewhere behind the train.
      const z = grand ? 2.95 : -2.75,
        h = grand ? 1.35 : 2.2;
      k.box(TRIM, MATTE, grand ? 1.3 : 0.7, h, 0.75, x, top + 0.3 + h / 2, z);
      k.gem(SNOW, MATTE, grand ? 0.8 : 0.5, 0.2, 0.5, x, top + 0.34 + h, z, 0);
      const y = top + 0.4 + h;
      k.box(COAL, ENAMEL, 0.09, 0.9, 0.09, x, y + 0.35, z);
      k.gem(GLOW, LAMP, 0.27, 0.36, 0.27, x, y + 1.05, z);
      k.add(new T.ConeGeometry(0.42, 0.34, 6), GOLD, METAL, x, y + 1.52, z);
      if (grand) {
        // Crimson banners with the railway's star.
        const flag = new T.Shape();
        flag.moveTo(-0.85, 3.9);
        flag.lineTo(0.85, 3.9);
        flag.lineTo(0.85, 0);
        flag.lineTo(0, 0.75);
        flag.lineTo(-0.85, 0);
        k.slab(GOLD, METAL, flag, 0.05, x, 3.92, 3.31);
        const cloth = new T.Shape();
        cloth.moveTo(-0.73, 3.78);
        cloth.lineTo(0.73, 3.78);
        cloth.lineTo(0.73, 0.28);
        cloth.lineTo(0, 0.92);
        cloth.lineTo(-0.73, 0.28);
        k.slab(RED, MATTE, cloth, 0.05, x, 3.92, 3.34);
        k.star(GOLD, METAL, 0.56, x, 6.35, 3.38);
        k.scroll(x, 5.3, 3.43, 0.5, side, 7.6, true);
      }
    });
    // Tunnel mouth. The train is cut off just inside this wall.
    const x = side * 83.4;
    k.box(STONE, MASONRY, 6.8, 13.5, 9.4, x, 13.2, 0);
    k.box(TRIM, MATTE, 7.5, 0.7, 10.2, x, 20, 0);
    k.box(SNOW, MATTE, 7.2, 0.55, 9.9, x, 20.55, 0);
    for (const z of [-3.9, 0, 3.9])
      k.box(TRIM, MATTE, 1.3, 1.3, 1.3, side * 80.7, 20.9, z);
    k.add(
      new T.ShapeGeometry(arched(5.9, 8.4), 5).rotateY((-side * PI) / 2),
      0x0b1322,
      MATTE,
      side * 79.97,
      top + 0.4,
      0,
    );
    k.star(GOLD, METAL, 1.15, side * 83.4, 16.6, 4.7);
    k.ring(GOLD, METAL, 1.4, 0.13, side * 83.4, 16.6, 4.74);
    k.crag(10, 17, 9, side * 95, 9, 0, 2 + side);
    k.crag(8, 13, 7.5, side * 89, 9, -6, 5 - side);
    k.crag(7, 8.5, 6, side * 91.5, 7, 6, 9 + side);
    k.crag(9, 9, 8, side * 106, 6, 1, 13 + side);
  }
  // The gold crest over the trail.
  k.gem(DEEP, ENAMEL, 1, 1, 0.16, 0, 9.95, 3.1);
  k.ring(GOLD, METAL, 1, 0.12, 0, 9.95, 3.14);
  k.star(GOLD, METAL, 0.82, 0, 9.95, 3.2);
  for (const side of [-1, 1])
    k.scroll(side * 2.25, 9.95, 3.22, 1.05, side, 8.6);
  return k.done();
}

/* ---------- materials ---------- */

function makeMaterial(shared, limit) {
  const m = new T.MeshStandardMaterial({ vertexColors: true, roughness: 0.62 });
  m.onBeforeCompile = (shader) => {
    shader.uniforms.railClock = shared.clock;
    shader.uniforms.railOrigin = shared.origin;
    shader.uniforms.railLimit = { value: limit };
    shader.vertexShader =
      `attribute float kind; uniform vec3 railOrigin;
       varying float vKind; varying vec3 vRail, vFace;\n` +
      shader.vertexShader.replace(
        "#include <project_vertex>",
        `#include <project_vertex>
        vec4 railPos=vec4(transformed,1.);
        #ifdef USE_INSTANCING
          railPos=instanceMatrix*railPos;
        #endif
        vRail=(modelMatrix*railPos).xyz-railOrigin;
        vFace=abs(normal); vKind=kind;`,
      );
    shader.fragmentShader =
      `uniform float railClock, railLimit;
       varying float vKind; varying vec3 vRail, vFace;\n` +
      shader.fragmentShader
        .replace(
          "#include <color_fragment>",
          `if(abs(vRail.x)>railLimit) discard;
          #include <color_fragment>
          if(vKind>3.5){
            // Coursed stone, faded out before the joints can shimmer.
            vec2 q=vFace.z>.5?vRail.xy:vFace.x>.5?vRail.zy:vRail.zx;
            q*=vec2(.72,1.45);
            float row=floor(q.y); q.x+=.5*mod(row,2.);
            vec2 cell=floor(q), f=fract(q);
            float n=fract(sin(dot(cell,vec2(12.98,78.23)))*4375.85);
            float soft=1.-smoothstep(.25,.9,max(fwidth(q.x),fwidth(q.y)));
            vec2 e=min(f,1.-f)*vec2(1.39,.69);
            float joint=1.-smoothstep(.02,.07,min(e.x,e.y));
            diffuseColor.rgb*=1.+soft*(.26*(n-.5)-.3*joint);
            diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.62,.5,.46),soft*step(.86,n)*.35);
            diffuseColor.rgb*=.86+.14*smoothstep(-1.,8.,vRail.y);
          }`,
        )
        .replace(
          "#include <opaque_fragment>",
          `if(vKind>.5&&vKind<2.5){
            // Painted reflections: snow below, a dark tree line, warm sky above.
            vec3 eye=normalize(vViewPosition), r=reflect(-eye,normal);
            float rimmed=pow(1.-clamp(dot(normal,eye),0.,1.),4.);
            vec3 env=mix(vec3(.76,.85,1.),vec3(.09,.13,.2),smoothstep(-.2,-.02,r.y));
            env=mix(env,vec3(1.,.95,.84),smoothstep(.04,.17,r.y));
            env=mix(env,vec3(.3,.58,.96),smoothstep(.25,.95,r.y));
            float spark=pow(max(0.,dot(r,normalize(vec3(-.42,.74,.52)))),40.);
            if(vKind<1.5) outgoingLight+=env*(.05+.5*rimmed)+vec3(1.,.95,.86)*spark*.8;
            else outgoingLight=outgoingLight*.5+diffuseColor.rgb*env*.72+vec3(1.,.9,.62)*spark;
          } else if(vKind>2.5&&vKind<3.5)
            outgoingLight=diffuseColor.rgb*(1.06+.07*sin(railClock*7.+vRail.x*2.3));
          #include <opaque_fragment>`,
        )
        .replace(
          "#include <fog_fragment>",
          `// Thinner haze keeps the paint rich at the first sighting.
          float veil=fogDensity*vFogDepth*mix(.62,1.,smoothstep(110.,220.,vFogDepth));
          gl_FragColor.rgb=mix(gl_FragColor.rgb,fogColor,1.-exp(-veil*veil));`,
        );
  };
  m.customProgramCacheKey = () => "crown-express";
  return m;
}

// Steam, falling snow, sparks and lamp glow share one draw call. All motion is
// a function of the clock, so nothing has to be simulated or stored.
const STACK = 0,
  JET = 1,
  WHISTLE = 2,
  MIST = 3,
  HALO = 4,
  SIFT = 5,
  SPARK = 6;
function buildSteam(shared) {
  const seeds = [],
    homes = [];
  const put = (type, n, x, y, z, size = 1, lock = 0) => {
    for (let i = 0; i < n; i++) {
      seeds.push(type + 0.1, (i + 0.5) / n, (i * 0.618 + 0.13) % 1, size);
      homes.push(x, y, z, lock);
    }
  };
  // The last value is 1 for things that travel with the engine.
  put(STACK, 84, 5.5, DECK + 7.5, 0, 1, 1);
  put(JET, 28, 6, DECK + 1.1, 2.1, 1, 1);
  put(WHISTLE, 12, -2.85, DECK + 6.5, 0.35, 1, 1);
  put(SPARK, 12, 5.5, DECK + 7.5, 0, 1, 1);
  put(SIFT, 44, 0, DECK - 0.5, 3.25, 1, 1);
  put(HALO, 1, 7.3, DECK + 6.05, 0.4, 5.6, 1);
  put(HALO, 1, -5.1, DECK + 4.3, 1.9, 3.1, 1);
  put(HALO, 1, -3.3, DECK + 2.1, 1.6, 2.6, 1);
  for (const side of [-1, 1]) {
    put(HALO, 1, side * 11.1, 12.6, 3, 3.6);
    for (const p of PIERS.slice(1)) put(HALO, 1, side * p, 13.45, -2.7, 2.7);
    for (const p of [32, 47, 61]) put(MIST, 1, side * p, 2.6, 4.4, 6);
  }
  const g = new T.InstancedBufferGeometry();
  const plane = new T.PlaneGeometry(2, 2);
  g.setIndex(plane.index);
  g.setAttribute("position", plane.attributes.position);
  g.setAttribute(
    "seed",
    new T.InstancedBufferAttribute(new Float32Array(seeds), 4),
  );
  g.setAttribute(
    "home",
    new T.InstancedBufferAttribute(new Float32Array(homes), 4),
  );
  g.instanceCount = seeds.length / 4;
  const uniforms = T.UniformsUtils.merge([
    T.UniformsLib.fog,
    { train: { value: new T.Vector4() }, limit: { value: END } },
  ]);
  uniforms.clock = shared.clock;
  const m = new T.ShaderMaterial({
    uniforms,
    fog: true,
    transparent: true,
    depthWrite: false,
    side: T.DoubleSide,
    // Premultiplied, so lamp glow can add light while steam covers.
    blending: T.CustomBlending,
    blendSrc: T.OneFactor,
    blendDst: T.OneMinusSrcAlphaFactor,
    vertexShader: `
      attribute vec4 seed, home;
      uniform vec4 train; // engine x, speed, moving 0..1, whistle 0..1
      uniform float clock, limit;
      varying vec2 vQ; varying vec4 vLook; varying float vSeed;
      #include <fog_pars_vertex>
      void main(){
        float type=floor(seed.x), r=seed.z, r2=fract(seed.z*7.31+seed.y*3.7);
        float speed=train.y, go=train.z, size=0., alpha=0., glow=0.;
        vec3 p=home.xyz, tone=vec3(1.); p.x+=home.w*train.x;
        float gate=1.;
        if(type<.5){
          // Puffs stay where the chimney left them, then rise and spread.
          float life=4.6, u=fract(clock/life+seed.y), a=u*life;
          p.x-=speed*a; gate=step(abs(p.x),limit);
          p.y+=.35+3.3*(1.-exp(-a*1.5))+.5*a+.5*sin(r*40.)*u;
          p.x+=(r-.5)*2.*u-1.1*a*(1.-go); p.z+=(r2-.5)*4.*u;
          size=(.85+2.9*sqrt(u))*(.8+.4*r2);
          alpha=smoothstep(0.,.012,u)*pow(1.-u,1.1);
          alpha*=mix(step(.5,fract(seed.y*42.+.01)),1.,go);
          tone=mix(vec3(1.,.9,.74),vec3(1.),smoothstep(0.,.12,u));
        } else if(type<1.5){
          // Cylinder cocks: two fans of steam that burst toward the player.
          float life=.95, u=fract(clock/life+seed.y);
          float on=smoothstep(-.5,.1,sin(clock*2.6-u*2.4));
          float way=step(.5,r)*2.-1.;
          float d=5.2*(1.-exp(-u*2.6));
          p+=vec3(way*.55*d,-.1*d+.9*u*u,.9*d)+vec3(r2-.5)*u*1.4;
          p.x-=speed*u*life*.35;
          size=.3+1.75*u; alpha=on*(1.-u)*1.1;
        } else if(type<2.5){
          float life=.8, u=fract(clock/life+seed.y);
          p.y+=5.4*(1.-exp(-u*2.4)); p.x-=speed*u*life*.6;
          size=.12+1.15*u; alpha=train.w*(1.-u);
        } else if(type<3.5){
          p.x+=2.4*sin(clock*.13+r*20.); p.y+=.5*sin(clock*.21+r*9.);
          size=seed.w*(1.+.1*sin(clock*.3+r*12.)); alpha=.3; tone=vec3(.93,.97,1.);
        } else if(type<4.5){
          size=seed.w*(1.+.05*sin(clock*6.+r*30.)+.04*sin(clock*13.+r*11.));
          alpha=.62; glow=1.; tone=vec3(1.,.66,.25);
          if(home.y<${(DECK + 3).toFixed(1)}&&home.w>.5) tone=vec3(1.,.36,.08);
        } else if(type<5.5){
          // Snow shaken off the cornice as the train goes by.
          float life=1.9, u=fract(clock/life+seed.y), a=u*life;
          p.x+=6.-r*62.-speed*a; gate=step(abs(p.x),limit-4.);
          p.y-=2.7*a*a; p.z+=.25*sin(r*31.)+.7*u; p.x+=.35*sin(a*3.+r*20.);
          size=.07+.2*r2*r2; alpha=go*smoothstep(0.,.06,u)*(1.-u*u);
        } else {
          float life=1.3, u=fract(clock/life+seed.y), a=u*life;
          p.x-=speed*a*.8; p.y+=4.2*a-1.1*a*a+r*1.2; p.z+=(r2-.4)*2.6*u;
          size=.09+.07*r; alpha=go*(1.-u); glow=1.; tone=vec3(1.,.5,.12);
        }
        if(home.w>.5&&type>.5) gate*=step(abs(p.x),limit);
        size*=gate*step(.004,alpha);
        vQ=position.xy; vSeed=r*6.283; vLook=vec4(tone,alpha*gate);
        vLook.a=glow>.5?-vLook.a:vLook.a;
        vec4 mvPosition=modelViewMatrix*vec4(p,1.);
        mvPosition.xy+=position.xy*size;
        // Pull halos forward so their own lamp does not cut them.
        mvPosition.z+=glow*.35;
        gl_Position=projectionMatrix*mvPosition;
        #include <fog_vertex>
      }`,
    fragmentShader: `
      varying vec2 vQ; varying vec4 vLook; varying float vSeed;
      #include <fog_pars_fragment>
      void main(){
        float d=length(vQ), a; vec3 c;
        float fogged=1.-exp(-fogDensity*fogDensity*vFogDepth*vFogDepth);
        if(vLook.a<0.){
          a=max(0.,1.-d); a=a*a*(.35+.65*a)*-vLook.a*(1.-fogged);
          c=vLook.rgb+vec3(.5)*smoothstep(.72,1.,1.-d);
        } else {
          float t=atan(vQ.y,vQ.x);
          float edge=.93+.035*sin(t*7.+vSeed)+.035*sin(t*4.-vSeed*2.);
          a=(1.-smoothstep(edge-.52,edge,d))*vLook.a;
          float lit=dot(vec3(vQ,sqrt(max(0.,1.-d*d))),normalize(vec3(-.5,.78,.3)));
          lit+=.13*sin(vQ.x*7.+vSeed)*sin(vQ.y*6.-vSeed);
          c=mix(vec3(.52,.63,.86),vec3(1.,.985,.95),smoothstep(-.55,.75,lit))*vLook.rgb;
          c=mix(c,fogColor,fogged);
        }
        if(a<.004) discard;
        gl_FragColor=vec4(c,1.);
        #include <colorspace_fragment>
        gl_FragColor=vec4(gl_FragColor.rgb*a,vLook.a<0.?a*.75:a);
      }`,
  });
  const mesh = new T.Mesh(g, m);
  mesh.renderOrder = 2;
  return { mesh, uniforms };
}

/* ---------- public API ---------- */

export function createExpress(scene) {
  const shared = {
    clock: { value: 0 },
    origin: { value: new T.Vector3() },
  };
  const still = makeMaterial(shared, 1e4),
    moving = makeMaterial(shared, END);
  const group = new T.Group(),
    train = new T.Group();
  group.name = "CrownExpress";
  train.position.y = DECK;
  const viaduct = new T.Mesh(buildViaduct(), still),
    engine = new T.Mesh(buildEngine(), moving),
    coaches = new T.InstancedMesh(buildCoach(), moving, CARS);
  // Wheels on the visible side: [x, radius, z].
  const axles = [
    [-2.6, DRIVER, 1.45],
    [0, DRIVER, 1.45],
    [2.6, DRIVER, 1.45],
    [4.35, 0.6, 1.2],
    [5.85, 0.6, 1.2],
    [-13, 0.68, 1.4],
    [-11.05, 0.68, 1.4],
    [-9.1, 0.68, 1.4],
  ];
  const carX = (i) => -22.6 - i * 16;
  for (let i = 0; i < CARS; i++)
    for (const x of [-6.05, -4.15, 4.15, 6.05])
      axles.push([carX(i) + x, 0.58, 1.38]);
  const wheels = new T.InstancedMesh(buildWheel(), moving, axles.length);
  // Coupling rod, main rod, piston rod, crosshead and the driver's flipper.
  const bar = kit();
  bar.box(0xffffff, ENAMEL, 1, 1, 1);
  const rods = new T.InstancedMesh(bar.done(), moving, 5);
  [STEEL, 0xd3deea, 0xeaf2fa, GOLD, 0x1d3560].forEach((c, i) =>
    rods.setColorAt(i, new T.Color(c)),
  );
  const steam = buildSteam(shared);
  const solid = [engine, coaches, wheels, rods];
  viaduct.castShadow = false;
  viaduct.receiveShadow = true;
  for (const m of solid) m.castShadow = m.receiveShadow = true;
  // Instanced bounds do not follow the train, and one site is always near.
  for (const m of [viaduct, ...solid, steam.mesh]) m.frustumCulled = false;
  train.add(engine, coaches, wheels, rods);
  group.add(viaduct, train, steam.mesh);
  scene.add(group);

  const matrix = new T.Matrix4(),
    spot = new T.Vector3(),
    turn = new T.Quaternion(),
    grow = new T.Vector3(),
    axis = new T.Vector3(0, 0, 1);
  const place = (mesh, i, x, y, z, angle, w, h, d) => {
    turn.setFromAxisAngle(axis, angle);
    mesh.setMatrixAt(
      i,
      matrix.compose(spot.set(x, y, z), turn, grow.set(w, h, d)),
    );
  };
  function pose(x, t, go) {
    train.position.x = x;
    const phase = -x / DRIVER,
      rock = go * 0.02;
    engine.position.y = rock * sin(x * 1.9);
    engine.rotation.z = rock * 0.16 * sin(x * 0.83);
    for (let i = 0; i < CARS; i++)
      place(
        coaches,
        i,
        carX(i),
        rock * 1.5 * sin(x * 0.7 + i * 1.7),
        0,
        rock * 0.14 * sin(x * 0.61 + i * 2.3),
        1,
        1,
        1,
      );
    axles.forEach(([wx, r, z], i) =>
      place(wheels, i, wx, r, z, i < 3 ? phase : -x / r + i, r, r, r),
    );
    // Slider crank: the pin on the middle driver pushes the crosshead.
    const px = THROW * cos(phase),
      py = THROW * sin(phase),
      rise = 1.6 - DRIVER - py,
      reach = sqrt(3.2 ** 2 - rise ** 2),
      cross = px + reach;
    place(rods, 0, px, DRIVER + py, 1.78, 0, 5.55, 0.2, 0.1);
    place(
      rods,
      1,
      px + reach / 2,
      DRIVER + py + rise / 2,
      1.95,
      Math.atan2(rise, reach),
      3.3,
      0.22,
      0.1,
    );
    place(rods, 2, (cross + 4.3) / 2, 1.6, 1.8, 0, 4.4 - cross, 0.13, 0.13);
    place(rods, 3, cross, 1.6, 1.88, 0, 0.42, 0.46, 0.28);
    const wave = 0.75 + 0.42 * sin(t * 7.5);
    place(
      rods,
      4,
      -4.5 + 0.38 * cos(wave),
      4.05 + 0.38 * sin(wave),
      2.05,
      wave,
      0.78,
      0.2,
      0.1,
    );
    for (const m of [coaches, wheels, rods])
      m.instanceMatrix.needsUpdate = true;
  }

  let wait, // metres the train still has to roll up while the menu is open
    speed,
    lastX,
    lastS,
    lastAt;
  function reset() {
    wait = 10;
    speed = 0;
    lastX = lastS = lastAt = NaN;
  }
  reset();

  function find(s) {
    const lap = floor(Math.max(0, s) / span) * span;
    for (const start of [lap, lap + span]) {
      if (zone(start + 1) !== 0) continue;
      for (const c of crossings) {
        const gap = start + c.at - s;
        if (gap > -22 && gap < SIGHT) return [c, start];
      }
    }
    return null;
  }

  function update(s = 0, t = 0, dt = 0, x = 0, menu = false) {
    const found = find(s);
    group.visible = !!found;
    if (!found) {
      lastAt = NaN;
      return;
    }
    const [site, start] = found,
      at = start + site.at,
      gap = at - s;
    group.position.set(road(at) - road(s), grade(at) - grade(s), s - at);
    group.scale.x = site.dir;
    shared.origin.value.copy(group.position);
    shared.clock.value = t % 1800;

    if (menu) wait *= exp(-dt / 6);
    const hold = at === 98 ? wait * (1 - smooth(s, 0, 45)) : 0,
      rail = (s - start - site.meet) * site.pace - hold;
    // Smoothed speed shapes the plume. A jump in distance skips the easing.
    if (lastAt !== at || abs(s - lastS) > 5)
      speed = menu || s < 2 ? 0 : 16 * site.pace;
    else if (dt > 0) {
      const now = T.MathUtils.clamp((rail - lastX) / dt, 0, 40);
      speed += (now - speed) * (1 - exp(-dt * 3.5));
    }
    lastAt = at;
    lastS = s;
    lastX = rail;

    const go = smooth(speed, 0.6, 6);
    // Two calls: one as the engine is framed, one just before the bridge.
    const call = menu
      ? smooth(sin(t * 0.7), 0.93, 0.97)
      : Math.max(
          smooth(gap, 34, 37) * (1 - smooth(gap, 48, 52)),
          smooth(gap, 16, 18) * (1 - smooth(gap, 22, 25)),
        );
    steam.uniforms.train.value.set(rail, speed, go, call);
    train.visible = rail - 86 < END && rail + 10 > -END;
    if (train.visible) pose(rail, t, go);
    // The sun's shadow map only reaches this far.
    const near = gap < 48;
    for (const m of solid) m.castShadow = near;
  }
  pose(0, 0, 0);
  return { update, reset };
}
