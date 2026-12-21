import * as T from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";

// ---------------------------------------------------------------------------
// Powder Rush — The Hollows (208m Cavern Descent)
//
// Exports:
//   createHollows() => { group, update(d, t, dt, x, y), reset() }
//
// Local coordinate contract:
//   - Forward: -Z (set spans z = 0 .. -208, toilet collar flares to z = +2.8)
//   - Ground:  Y = 0 (parent owns floor x = -6..6, coins, hazards, fog, physics)
//   - Center:  x = 0
//   - Clear lane:  x = -4.52..4.52 plus rider radius 1 (kept clear to |x| >= 5.65,
//                  with solid architectural mass kept outside |x| >= 6.08)
//   - Headroom:    >= 11.0m across |x| <= 5.6 (actual >= 12.2m inside pipe/exit,
//                  14m+ under overhead trestle, 15m+ under rune rings, 26m+ dome)
//   - Camera:  7m behind rider, 4m high
//
// Act I   (z =    0 ..  -34): Giant toilet drain flange & whirling water tunnel
// Act II  (z =  -34 .. -112): Luminous purple/turquoise crystal cathedral & minecarts
// Act III (z = -106 .. -174): Ancient moving ruins & crumbling abyss viaduct
// Act IV  (z = -170 .. -208): Waterfall curtain & glowing underwater exit
//
// Zero external textures, zero DOM calls, deterministic PRNG, ~26 draw calls,
// zero per-frame allocations inside update().
// ---------------------------------------------------------------------------

const { sin, cos, abs, min, max, floor, sqrt, pow, atan2, PI } = Math;
const TAU = PI * 2;
const SET_LEN = 208;

const clamp = (v, lo, hi) => (v < lo ? lo : v > hi ? hi : v);
const lerp = (a, b, k) => a + (b - a) * k;
const freeze = (o) => { o.updateMatrix(); o.matrixAutoUpdate = false; return o; };
const smoothstep = (e0, e1, v) => {
  const k = clamp((v - e0) / (e1 - e0), 0, 1);
  return k * k * (3 - 2 * k);
};

// Deterministic PRNG (never touches Math.random).
function createRng(seed) {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// Smooth deterministic hash for rock displacement & vertex shading.
function hash2(x, z) {
  const h = sin(x * 127.1 + z * 311.7) * 43758.5453123;
  return h - floor(h);
}
function noise2(x, z) {
  const ix = floor(x);
  const iz = floor(z);
  const fx = x - ix;
  const fz = z - iz;
  const ux = fx * fx * (3 - 2 * fx);
  const uz = fz * fz * (3 - 2 * fz);
  const a = hash2(ix, iz);
  const b = hash2(ix + 1, iz);
  const c = hash2(ix, iz + 1);
  const d = hash2(ix + 1, iz + 1);
  return lerp(lerp(a, b, ux), lerp(c, d, ux), uz);
}
function fbm2(x, z) {
  return (
    noise2(x, z) * 0.56 +
    noise2(x * 2.13 + 17.4, z * 2.13 - 9.2) * 0.3 +
    noise2(x * 4.31 - 5.1, z * 4.31 + 21.7) * 0.14
  );
}

// ---------------------------------------------------------------------------
// Horseshoe / Pipe Cross-Section Helper
// Guarantees |x| >= 7.3 up to y = 8.4 and y >= 12.6 even at |x| = 5.52!
// Angle s in [0, 1] sweeps counter-clockwise from bottom-right (-2m) ->
// right wall -> upper vault crown (+14.8m) -> left wall -> bottom-left (-2m).
// ---------------------------------------------------------------------------
function pipeProfile(s, halfW = 7.9, wallTop = 8.4, archH = 6.4, baseY = -2.2) {
  // Split smoothly into: 0..0.28 right wall, 0.28..0.72 upper arch, 0.72..1 left wall
  if (s < 0.28) {
    const u = s / 0.28;
    const y = lerp(baseY, wallTop, u);
    const bow = sin(u * PI) * 0.42;
    return [halfW + bow, y];
  }
  if (s <= 0.72) {
    const u = (s - 0.28) / 0.44;
    const a = u * PI;
    return [cos(a) * halfW, wallTop + sin(a) * archH];
  }
  const u = (s - 0.72) / 0.28;
  const y = lerp(wallTop, baseY, u);
  const bow = sin(u * PI) * 0.42;
  return [-(halfW + bow), y];
}

// ---------------------------------------------------------------------------
// Safe Geometry Builder (merges non-indexed vertex-colored parts cleanly)
// ---------------------------------------------------------------------------
function makeKit() {
  const parts = [];
  const tmpColor = new T.Color();
  const tmpMat = new T.Matrix4();
  const tmpEuler = new T.Euler();
  const tmpQuat = new T.Quaternion();
  const tmpPos = new T.Vector3();
  const tmpScale = new T.Vector3();

  function normalize(g, color, shadeFn) {
    const nonIdx = g.index ? g.toNonIndexed() : g;
    if (g.index) g.dispose();
    if (nonIdx.attributes.uv) nonIdx.deleteAttribute("uv");
    if (!nonIdx.attributes.normal) nonIdx.computeVertexNormals();
    const pos = nonIdx.attributes.position;
    const norm = nonIdx.attributes.normal;
    const n = pos.count;
    const col = nonIdx.attributes.color
      ? nonIdx.attributes.color.array
      : new Float32Array(n * 3);
    tmpColor.set(color);
    for (let i = 0; i < n; i++) {
      let r = tmpColor.r;
      let gg = tmpColor.g;
      let b = tmpColor.b;
      if (shadeFn) {
        const k = shadeFn(
          pos.getX(i),
          pos.getY(i),
          pos.getZ(i),
          norm.getX(i),
          norm.getY(i),
          norm.getZ(i),
        );
        if (typeof k === "number") {
          r *= k;
          gg *= k;
          b *= k;
        } else {
          r = k[0];
          gg = k[1];
          b = k[2];
        }
      }
      const o = i * 3;
      col[o] = clamp(r, 0, 1.5);
      col[o + 1] = clamp(gg, 0, 1.5);
      col[o + 2] = clamp(b, 0, 1.5);
    }
    if (!nonIdx.attributes.color) {
      nonIdx.setAttribute("color", new T.BufferAttribute(col, 3));
    }
    // Strip any extra non-standard attributes so mergeGeometries never fails.
    for (const key of Object.keys(nonIdx.attributes)) {
      if (key !== "position" && key !== "normal" && key !== "color") {
        nonIdx.deleteAttribute(key);
      }
    }
    return nonIdx;
  }

  function add(
    g,
    color,
    x = 0,
    y = 0,
    z = 0,
    rx = 0,
    ry = 0,
    rz = 0,
    sx = 1,
    sy = 1,
    sz = 1,
    shadeFn = null,
    recomputeNormals = false,
  ) {
    tmpEuler.set(rx, ry, rz, "YXZ");
    tmpQuat.setFromEuler(tmpEuler);
    tmpPos.set(x, y, z);
    tmpScale.set(sx, sy, sz);
    tmpMat.compose(tmpPos, tmpQuat, tmpScale);
    g.applyMatrix4(tmpMat);
    if (recomputeNormals) g.computeVertexNormals();
    parts.push(normalize(g, color, shadeFn));
  }

  function box(
    color,
    w,
    h,
    d,
    x = 0,
    y = 0,
    z = 0,
    rx = 0,
    ry = 0,
    rz = 0,
    shadeFn = null,
  ) {
    add(new T.BoxGeometry(w, h, d), color, x, y, z, rx, ry, rz, 1, 1, 1, shadeFn);
  }

  function cyl(
    color,
    rTop,
    rBot,
    h,
    seg,
    x = 0,
    y = 0,
    z = 0,
    rx = 0,
    ry = 0,
    rz = 0,
    shadeFn = null,
  ) {
    add(
      new T.CylinderGeometry(rTop, rBot, h, seg),
      color,
      x,
      y,
      z,
      rx,
      ry,
      rz,
      1,
      1,
      1,
      shadeFn,
    );
  }

  function cone(
    color,
    r,
    h,
    seg,
    x = 0,
    y = 0,
    z = 0,
    rx = 0,
    ry = 0,
    rz = 0,
    shadeFn = null,
  ) {
    add(
      new T.ConeGeometry(r, h, seg),
      color,
      x,
      y,
      z,
      rx,
      ry,
      rz,
      1,
      1,
      1,
      shadeFn,
    );
  }

  function torus(
    color,
    r,
    tube,
    rSeg,
    tSeg,
    arc,
    x = 0,
    y = 0,
    z = 0,
    rx = 0,
    ry = 0,
    rz = 0,
    shadeFn = null,
  ) {
    add(
      new T.TorusGeometry(r, tube, rSeg, tSeg, arc),
      color,
      x,
      y,
      z,
      rx,
      ry,
      rz,
      1,
      1,
      1,
      shadeFn,
    );
  }

  function rock(
    color,
    rxS,
    ryS,
    rzS,
    detail,
    seed,
    rough,
    x = 0,
    y = 0,
    z = 0,
    rx = 0,
    ry = 0,
    rz = 0,
    shadeFn = null,
  ) {
    const rawIco = new T.IcosahedronGeometry(1, min(detail, 0));
    const g = rawIco.index ? rawIco.toNonIndexed() : rawIco;
    if (rawIco.index) rawIco.dispose();
    const p = g.attributes.position;
    for (let i = 0; i < p.count; i++) {
      const vx = p.getX(i);
      const vy = p.getY(i);
      const vz = p.getZ(i);
      const n =
        sin(vx * 3.1 + seed * 1.7) * cos(vy * 2.7 - seed * 1.1) +
        0.55 * sin(vz * 4.3 + vx * 2.4 + seed * 2.3) +
        0.3 * cos(vy * 5.2 - vz * 3.1 + seed * 0.7);
      const k = 1 + n * rough * 0.24;
      p.setXYZ(i, vx * rxS * k, vy * ryS * k, vz * rzS * k);
    }
    g.computeVertexNormals();
    add(g, color, x, y, z, rx, ry, rz, 1, 1, 1, shadeFn, false);
  }

  // Extrude a closed horseshoe collar rib along Z centered at zCenter.
  function archRib(
    color,
    innerW,
    innerWallTop,
    innerArchH,
    outerThick,
    depthZ,
    segs,
    zCenter,
    baseY = -2.8,
    shadeFn = null,
  ) {
    const posArr = [];
    const ringIn = [];
    const ringOut = [];
    for (let i = 0; i <= segs; i++) {
      const s = i / segs;
      const [ix, iy] = pipeProfile(s, innerW, innerWallTop, innerArchH, baseY);
      const [ox, oy] = pipeProfile(
        s,
        innerW + outerThick,
        innerWallTop + outerThick * 0.3,
        innerArchH + outerThick,
        baseY - outerThick * 0.35,
      );
      ringIn.push([ix, iy]);
      ringOut.push([ox, oy]);
    }
    const zF = zCenter + depthZ * 0.5;
    const zB = zCenter - depthZ * 0.5;
    const pushTri = (a, b, c) => {
      posArr.push(a[0], a[1], a[2], b[0], b[1], b[2], c[0], c[1], c[2]);
    };
    for (let i = 0; i < segs; i++) {
      const i0 = ringIn[i];
      const i1 = ringIn[i + 1];
      const o0 = ringOut[i];
      const o1 = ringOut[i + 1];

      // Front cap (+Z)
      pushTri([i0[0], i0[1], zF], [o0[0], o0[1], zF], [o1[0], o1[1], zF]);
      pushTri([i0[0], i0[1], zF], [o1[0], o1[1], zF], [i1[0], i1[1], zF]);

      // Back cap (-Z)
      pushTri([i0[0], i0[1], zB], [o1[0], o1[1], zB], [o0[0], o0[1], zB]);
      pushTri([i0[0], i0[1], zB], [i1[0], i1[1], zB], [o1[0], o1[1], zB]);

      // Inner soffit (facing center)
      pushTri([i0[0], i0[1], zF], [i1[0], i1[1], zF], [i1[0], i1[1], zB]);
      pushTri([i0[0], i0[1], zF], [i1[0], i1[1], zB], [i0[0], i0[1], zB]);

      // Outer rim (facing outward)
      pushTri([o0[0], o0[1], zF], [o0[0], o0[1], zB], [o1[0], o1[1], zB]);
      pushTri([o0[0], o0[1], zF], [o1[0], o1[1], zB], [o1[0], o1[1], zF]);
    }
    const g = new T.BufferGeometry();
    g.setAttribute("position", new T.Float32BufferAttribute(posArr, 3));
    g.computeVertexNormals();
    parts.push(normalize(g, color, shadeFn));
  }

  function tube(color, pts, radius, tubSegs, radSegs, shadeFn = null) {
    const curve = new T.CatmullRomCurve3(pts.map((p) => new T.Vector3(p[0], p[1], p[2])));
    const g = new T.TubeGeometry(curve, tubSegs, radius, radSegs, false);
    add(g, color, 0, 0, 0, 0, 0, 0, 1, 1, 1, shadeFn);
  }

  // Raw BufferGeometry push (must already be positioned in local space).
  function raw(g, color, shadeFn = null) {
    parts.push(normalize(g, color, shadeFn));
  }

  function build() {
    if (!parts.length) return new T.BufferGeometry();
    const merged = mergeGeometries(parts, false);
    for (const p of parts) p.dispose();
    parts.length = 0;
    return merged;
  }

  return { add, box, cyl, cone, torus, rock, archRib, tube, raw, build };
}

// ---------------------------------------------------------------------------
// Shared Stylized Crystal Geometry (multi-spike hexagonal cluster, origin at base)
// ---------------------------------------------------------------------------
function buildCrystalClusterGeometry() {
  const parts = [];
  const spikes = [
    { h: 1.0, r: 0.23, x: 0, z: 0, rx: 0.04, rz: 0.03, ry: 0.2, tint: 1.0 },
    { h: 0.72, r: 0.17, x: 0.16, z: 0.08, rx: 0.14, rz: -0.34, ry: 1.1, tint: 0.92 },
    { h: 0.62, r: 0.15, x: -0.17, z: 0.05, rx: -0.09, rz: 0.42, ry: 2.3, tint: 0.88 },
    { h: 0.5, r: 0.13, x: 0.04, z: -0.16, rx: -0.44, rz: -0.08, ry: 0.7, tint: 0.84 },
  ];

  const m = new T.Matrix4();
  const q = new T.Quaternion();
  const e = new T.Euler();
  const p = new T.Vector3();
  const s = new T.Vector3();

  for (const sp of spikes) {
    const bodyH = sp.h * 0.68;
    const tipH = sp.h * 0.32;
    const body = new T.CylinderGeometry(sp.r * 0.84, sp.r * 1.12, bodyH, 4, 1, true).toNonIndexed();
    body.translate(0, bodyH * 0.5 - 0.06, 0);
    const tip = new T.ConeGeometry(sp.r * 0.84, tipH, 4, 1, true).toNonIndexed();
    tip.translate(0, bodyH + tipH * 0.5 - 0.06, 0);

    const spikeGeo = mergeGeometries([body, tip], false);
    body.dispose();
    tip.dispose();

    e.set(sp.rx, sp.ry, sp.rz, "YXZ");
    q.setFromEuler(e);
    p.set(sp.x, 0, sp.z);
    s.set(1, 1, 1);
    m.compose(p, q, s);
    spikeGeo.applyMatrix4(m);
    if (spikeGeo.attributes.uv) spikeGeo.deleteAttribute("uv");

    const pos = spikeGeo.attributes.position;
    const hAttr = new Float32Array(pos.count);
    for (let i = 0; i < pos.count; i++) {
      hAttr[i] = clamp(pos.getY(i) / sp.h, 0, 1) * sp.tint;
    }
    spikeGeo.setAttribute("aH", new T.BufferAttribute(hAttr, 1));
    spikeGeo.computeVertexNormals();
    parts.push(spikeGeo);
  }

  const merged = mergeGeometries(parts, false);
  for (const g of parts) g.dispose();
  return merged;
}

// ---------------------------------------------------------------------------
// Act I Builder: Giant Toilet Drain Collar & Plumbing Shell (z = +2.8 .. -35)
// ---------------------------------------------------------------------------
function buildPlumbingShell() {
  const k = makeKit();

  // Palette: wet porcelain ivory, oxidized bronze/brass, dark cast-iron, copper
  const PORCELAIN = 0xe8eff5;
  const PORCELAIN_SHADE = 0xc5d5e4;
  const IRON = 0x263242;
  const IRON_RIM = 0x3b4f66;
  const BRASS = 0xb9853b;
  const COPPER = 0xa8643a;
  const VERDIGRIS = 0x3b7a78;
  const GLOW_PORT = 0x4ff6ff;

  const ironShade = (x, y, z, nx, ny) => {
    const h = clamp((y + 2) / 16, 0, 1);
    return 0.72 + 0.28 * h + 0.12 * max(0, ny) + 0.08 * sin(z * 0.45 + x * 0.3);
  };

  // --- Giant Porcelain Toilet Drain Bell-Mouth (z = +2.8 .. -1.2) ---
  // Flared ceramic rim framing the flush entrance, clearly outside |x|>=7.4 & y>=13.2.
  k.archRib(PORCELAIN, 8.2, 8.8, 6.8, 2.9, 1.8, 30, 1.7, -3.2, (x, y, z, nx, ny) => {
    const rimLight = 0.86 + 0.18 * max(0, ny) + 0.08 * clamp(y / 14, 0, 1);
    const wetStreak = 1 - 0.08 * smoothstep(0.6, 0.9, sin(x * 1.4 + y * 0.6));
    return rimLight * wetStreak;
  });
  k.archRib(PORCELAIN_SHADE, 7.8, 8.5, 6.6, 2.3, 1.9, 30, 0.25, -3.0, (x, y, z, nx, ny) =>
    0.8 + 0.18 * max(0, ny) - 0.08 * abs(sin(atan2(y - 6, x) * 5)),
  );
  // Subtle ceramic drip glaze lip around top/sides
  k.archRib(0xf4f9ff, 8.6, 9.0, 7.0, 0.75, 0.55, 28, 2.65, -3.0, () => 1.06);

  // Heavy bolted brass compression flange right behind porcelain mouth
  k.archRib(BRASS, 7.65, 8.35, 6.4, 1.35, 0.9, 28, -0.9, -2.8, ironShade);

  // Thick cast-iron bolt heads along the mouth brass flange
  for (let i = 0; i <= 20; i++) {
    const s = 0.04 + (i / 20) * 0.92;
    const [bx, by] = pipeProfile(s, 8.45, 8.72, 7.12, -2.0);
    k.cyl(IRON_RIM, 0.27, 0.27, 0.55, 6, bx, by, -0.25, PI / 2, 0, 0);
  }

  // Twin colossal porcelain/copper siphon overflow elbows plunging into collar sides
  for (const side of [-1, 1]) {
    k.tube(
      PORCELAIN_SHADE,
      [
        [side * 12.6, 15.5, 4.2],
        [side * 11.4, 11.0, 1.4],
        [side * 10.6, 6.2, -0.6],
        [side * 9.5, 2.2, -2.2],
      ],
      1.35,
      14,
      8,
      (x, y, z, nx, ny) => 0.8 + 0.2 * max(0, ny),
    );
    // Brass clamping sleeves around siphon elbows
    k.cyl(BRASS, 1.56, 1.56, 0.7, 10, side * 11.1, 9.4, 0.7, 0.35, 0, side * 0.22);
    k.cyl(BRASS, 1.52, 1.52, 0.65, 10, side * 10.2, 4.4, -1.3, 0.4, 0, side * 0.3);

    // Side drainage rock-retaining concrete buttress so mouth sits in cliff wall
    k.rock(0x1f283a, 5.2, 10.5, 4.6, 1, side * 7.3 + 3.1, 1.0, side * 14.2, 6.5, -1.2, 0, side * 0.4, 0);
    k.rock(0x1a2233, 6.4, 6.0, 5.2, 1, side * 11.1 + 1.4, 1.1, side * 13.0, -3.6, -0.2, 0, 0.2, 0);
  }

  // --- Giant Cast-Iron Pipe Structural Ribs (z = -5 .. -33.2) ---
  // Notice: inner rib clearances keep |x| >= 7.35, y >= 12.3 at |x|=5.52!
  const ribZs = [-5.8, -11.4, -17.0, -22.6, -28.2, -33.2];
  for (let r = 0; r < ribZs.length; r++) {
    const z = ribZs[r];
    const isEnd = r === ribZs.length - 1;
    const isMid = r % 2 === 1;
    const innerW = isEnd ? 8.1 : 7.55;
    const innerArchH = isEnd ? 6.8 : 6.2;
    const thick = isEnd ? 2.2 : 1.05;
    const depth = isEnd ? 2.4 : 0.92;
    k.archRib(
      isEnd ? VERDIGRIS : isMid ? IRON_RIM : IRON,
      innerW,
      8.4,
      innerArchH,
      thick,
      depth,
      16,
      z,
      -2.6,
      ironShade,
    );

    // Rivet studs lining each rib face
    for (let i = 0; i <= 14; i += 2) {
      const s = 0.05 + (i / 14) * 0.9;
      const [rx, ry] = pipeProfile(s, innerW + 0.45, 8.65, innerArchH + 0.45, -2.0);
      k.box(BRASS, 0.28, 0.28, depth + 0.28, rx, ry, z);
    }

    // Glowing turquoise inspection portholes along alternating ribs
    if (!isEnd) {
      for (const side of [-1, 1]) {
        const py = r % 2 === 0 ? 4.4 : 6.4;
        const px = side * 7.85;
        k.torus(BRASS, 0.85, 0.18, 4, 8, TAU, px, py, z + 0.02, 0, side * (PI / 2), 0);
        k.cyl(GLOW_PORT, 0.72, 0.72, 0.16, 7, px + side * 0.08, py, z + 0.02, 0, 0, PI / 2, () => 1.25);
      }
    }
  }

  // Longitudinal copper/brass bypass pipes clinging cleanly outside |x|>=7.9 & high y>=13.8
  for (const side of [-1, 1]) {
    k.cyl(COPPER, 0.42, 0.42, 34, 6, side * 8.15, 2.2, -16.8, PI / 2, 0, 0, ironShade);
    k.cyl(BRASS, 0.28, 0.28, 34, 5, side * 8.05, 7.6, -16.8, PI / 2, 0, 0, ironShade);
    k.cyl(VERDIGRIS, 0.34, 0.34, 34, 5, side * 6.9, -1.65, -16.8, PI / 2, 0, 0, ironShade);
    // Clamping brackets tying bypass pipes into ribs
    for (const z of ribZs) {
      k.box(BRASS, 0.75, 1.1, 0.52, side * 8.05, 2.2, z);
      k.box(IRON_RIM, 0.62, 0.85, 0.46, side * 7.95, 7.6, z);
    }
  }
  // Overhead high conduit pipe running along vault crown (y = 14.3, well above 11m)
  k.cyl(COPPER, 0.48, 0.48, 33.5, 8, -1.6, 14.45, -16.5, PI / 2, 0, 0, ironShade);
  k.cyl(BRASS, 0.34, 0.34, 33.5, 8, 1.8, 14.4, -16.5, PI / 2, 0, 0, ironShade);

  // Under-pipe cast-iron sump trough & drain struts (y < 0)
  k.box(IRON, 17.4, 1.2, 35.5, 0, -2.55, -16.8, 0, 0, 0, ironShade);
  for (const z of [-6, -14, -22, -30]) {
    k.box(IRON_RIM, 18.2, 0.65, 0.8, 0, -1.35, z);
  }

  // Jagged burst-out cliff mouth transition collar at z = -33.6 .. -36.5
  const rng = createRng(104729);
  for (let i = 0; i < 16; i++) {
    const s = 0.06 + (i / 15) * 0.88;
    const [bx, by] = pipeProfile(s, 9.6 + rng() * 2.2, 8.8, 7.4 + rng() * 1.6, -2.5);
    const scale = 2.0 + rng() * 2.8;
    k.rock(
      i % 3 === 0 ? 0x26294a : 0x1d233a,
      scale * 1.15,
      scale * 0.9,
      2.6 + rng() * 2.2,
      1,
      i * 3.7,
      1.1,
      bx * 1.08,
      by + (s > 0.28 && s < 0.72 ? 1.8 : 0),
      -34.5 - rng() * 2.2,
      rng() * 0.4,
      rng() * 0.6,
      rng() * 0.4,
    );
  }

  // Dripping jagged rusted lip shards around pipe burst exit (all outside lane/headroom)
  for (let i = 0; i < 12; i++) {
    const s = 0.08 + (i / 11) * 0.84;
    const [bx, by] = pipeProfile(s, 8.05, 8.5, 6.75, -1.4);
    const len = 1.1 + rng() * 2.1;
    const angle = atan2(by - 6.0, bx) - PI / 2;
    k.cone(
      VERDIGRIS,
      0.26 + rng() * 0.2,
      len,
      5,
      bx * 1.01,
      by + (by > 10 ? 0.5 : 0),
      -34.2 - len * 0.4,
      -PI / 2,
      0,
      angle * 0.2,
    );
  }

  const mat = new T.MeshLambertMaterial({
    vertexColors: true,
    flatShading: true,
  });

  const mesh = new T.Mesh(k.build(), mat);
  mesh.name = "hollows-plumbing";
  return mesh;
}

// ---------------------------------------------------------------------------
// Act I Animated Whirling Water Tunnel (Custom GLSL Vortex Shader)
// ---------------------------------------------------------------------------
function buildWaterTunnel() {
  const segU = 26; // around horseshoe perimeter
  const segV = 28; // along Z
  const zStart = 0.6;
  const zEnd = -34.2;

  const positions = [];
  const uvs = [];
  const indices = [];

  for (let iv = 0; iv <= segV; iv++) {
    const v = iv / segV;
    const z = lerp(zStart, zEnd, v);
    // Gentle flare at the mouth and outward burst at z = -34.
    const flareIn = smoothstep(0.08, 0.0, v) * 0.65;
    const flareOut = smoothstep(0.84, 1.0, v) * 1.35;
    const w = 7.72 + flareIn + flareOut;
    const archH = 6.32 + flareIn * 0.6 + flareOut * 1.0;

    for (let iu = 0; iu <= segU; iu++) {
      const u = iu / segU;
      const [px, py] = pipeProfile(u, w, 8.4, archH, -2.1);
      positions.push(px, py, z);
      uvs.push(u, v);
    }
  }

  const row = segU + 1;
  for (let iv = 0; iv < segV; iv++) {
    for (let iu = 0; iu < segU; iu++) {
      const a = iv * row + iu;
      const b = a + 1;
      const c = a + row;
      const d = c + 1;
      // BackSide shader covers inward winding cleanly regardless of view.
      indices.push(a, c, b, b, c, d);
    }
  }

  const geo = new T.BufferGeometry();
  geo.setAttribute("position", new T.Float32BufferAttribute(positions, 3));
  geo.setAttribute("uv", new T.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();

  const uniforms = {
    uTime: { value: 0 },
    uRush: { value: 0.5 },
    uRiderX: { value: 0 },
  };

  const mat = new T.ShaderMaterial({
    uniforms,
    side: T.BackSide,
    transparent: false,
    depthWrite: true,
    vertexShader: `
      uniform float uTime;
      uniform float uRush;
      varying vec2 vUv;
      varying vec3 vWorldPos;
      void main() {
        vUv = uv;
        vec3 p = position;
        // Subtle living hydraulic pulse on the swirling water sheet
        float swirl = sin(uv.x * 37.699 + uv.y * 18.0 - uTime * 7.5);
        float swell = sin(uv.x * 18.85 - uv.y * 12.0 - uTime * 4.4);
        float amp = (0.09 + 0.08 * uRush) * (1.0 - smoothstep(0.9, 1.0, uv.y) * 0.6);
        vec2 n2 = normalize(vec2(p.x, p.y - 4.5));
        p.xy += n2 * (swirl * 0.6 + swell * 0.4) * amp;
        vec4 wp = modelMatrix * vec4(p, 1.0);
        vWorldPos = wp.xyz;
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: `
      uniform float uTime;
      uniform float uRush;
      uniform float uRiderX;
      varying vec2 vUv;
      varying vec3 vWorldPos;

      float hash(vec2 p) {
        return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453);
      }
      float vnoise(vec2 p) {
        vec2 i = floor(p);
        vec2 f = fract(p);
        f = f * f * (3.0 - 2.0 * f);
        return mix(
          mix(hash(i), hash(i + vec2(1.0, 0.0)), f.x),
          mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), f.x),
          f.y
        );
      }

      void main() {
        float u = vUv.x;
        float v = vUv.y;
        float t = uTime * (1.25 + uRush * 0.55);

        // Two counter-twisted helical vortex coordinates
        vec2 h1 = vec2(u * 10.0 + v * 5.2 - t * 1.15, v * 9.5 - t * 2.2);
        vec2 h2 = vec2(u * 16.0 + v * 8.4 - t * 1.85, v * 14.0 - t * 3.1);

        float rib1 = sin(h1.x * 3.14159 + vnoise(h1 * 1.4) * 2.4);
        float rib2 = sin(h2.x * 3.14159 + vnoise(h2 * 1.8) * 1.9);
        float caust = pow(max(0.0, rib1 * 0.55 + rib2 * 0.45) * 0.5 + 0.5, 3.0);

        float foamBand = smoothstep(0.58, 0.94,
          sin(u * 25.1327 + v * 16.0 - t * 2.8 + vnoise(h1 * 2.2) * 2.6) * 0.5 + 0.5
        );
        float microFoam = smoothstep(0.68, 0.96, vnoise(h2 * 2.6));

        // Rich plumbing-to-cathedral gradient: deep cerulean -> bright teal -> violet bounce near exit
        vec3 deepWater = vec3(0.03, 0.14, 0.30);
        vec3 midAqua   = vec3(0.05, 0.44, 0.62);
        vec3 brightSea = vec3(0.24, 0.86, 0.95);
        vec3 foamCol   = vec3(0.84, 0.98, 1.05);
        vec3 catBounce = vec3(0.46, 0.28, 0.92);

        vec3 col = mix(deepWater, midAqua, 0.35 + 0.55 * (0.5 + 0.5 * rib1));
        col += brightSea * caust * 0.52;
        col = mix(col, foamCol, clamp(foamBand * 0.52 + microFoam * 0.24, 0.0, 0.82));

        // Slight dark ribbed shadow where cast-iron flanges clamp around pipe
        float ribShadow = 1.0 - 0.28 * pow(max(0.0, cos((vWorldPos.z + 5.8) * 3.14159 / 5.6)), 12.0);
        col *= ribShadow;

        // Lateral specular shimmer responding softly to rider x
        float riderShift = 1.0 - clamp(abs(vWorldPos.x - uRiderX) / 9.0, 0.0, 1.0);
        col += vec3(0.10, 0.24, 0.32) * riderShift * caust;

        // Dramatic purple-turquoise cathedral spill glowing through the exit mouth!
        float exitGlow = smoothstep(0.64, 1.0, v);
        col = mix(col, mix(catBounce, brightSea, 0.55), exitGlow * 0.58);
        col += vec3(0.12, 0.36, 0.44) * smoothstep(0.86, 1.0, v);

        // Soft porcelain entry rim light near z = 0
        float entryGlow = smoothstep(0.14, 0.0, v);
        col += vec3(0.18, 0.32, 0.40) * entryGlow;

        gl_FragColor = vec4(col, 1.0);
      }
    `,
  });

  const mesh = new T.Mesh(geo, mat);
  mesh.name = "hollows-water-tunnel";
  return { mesh, uniforms };
}

// ---------------------------------------------------------------------------
// Spinning Brass Valve Wheels along Pipe Walls (z = -8, -19, -29)
// ---------------------------------------------------------------------------
function buildValveWheels() {
  const k = makeKit();
  const BRASS = 0xd99e42;
  const RED_ENAMEL = 0xb8373e;
  const IRON = 0x2f3f54;

  k.torus(RED_ENAMEL, 1.12, 0.14, 6, 16, TAU, 0, 0, 0, 0, PI / 2, 0);
  k.cyl(BRASS, 0.26, 0.26, 0.42, 8, 0, 0, 0, 0, 0, PI / 2);
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * TAU;
    k.cyl(BRASS, 0.08, 0.08, 2.1, 6, 0, 0, 0, a, 0, 0);
  }
  k.cyl(IRON, 0.16, 0.16, 0.85, 6, -0.45, 0, 0, 0, 0, PI / 2);

  const geo = k.build();
  const mat = new T.MeshLambertMaterial({
    vertexColors: true,
    flatShading: true,
  });

  const specs = [
    { x: -7.58, y: 3.1, z: -8.6, side: -1, spd: 2.6 },
    { x: 7.58, y: 5.0, z: -14.2, side: 1, spd: -3.1 },
    { x: -7.58, y: 5.4, z: -20.0, side: -1, spd: 2.1 },
    { x: 7.58, y: 2.9, z: -25.4, side: 1, spd: -2.9 },
  ];

  const mesh = new T.InstancedMesh(geo, mat, specs.length);
  mesh.name = "hollows-valves";
  mesh.frustumCulled = false;
  freeze(mesh);
  const dummy = new T.Object3D();
  function update(t, rush) {
    for (let i = 0; i < specs.length; i++) {
      const s = specs[i];
      dummy.position.set(s.x, s.y, s.z);
      dummy.rotation.set(t * s.spd * (0.45 + rush * 0.85), s.side > 0 ? PI : 0, 0);
      dummy.scale.setScalar(1);
      dummy.updateMatrix();
      mesh.setMatrixAt(i, dummy.matrix);
    }
    mesh.instanceMatrix.needsUpdate = true;
  }
  update(0, 0);
  return { mesh, update };
}

// ---------------------------------------------------------------------------
// Act II-IV Builder: Cathedral-Scale Basalt Cavern Shell, Buttresses & Stalactites
// ---------------------------------------------------------------------------
function buildCavernShell() {
  const k = makeKit();
  const rng = createRng(88317);

  // Continuous outer cavern vault loft from z = -32 to z = -208.
  const segZ = 26;
  const segU = 20;
  const positions = [];
  const colors = [];
  const z0 = -31.5;
  const z1 = -208.5;

  const cBase = new T.Color(0x131932);
  const cMid = new T.Color(0x21244b);
  const cHigh = new T.Color(0x2c2155);
  const cAqua = new T.Color(0x183d56);
  const tmpC = new T.Color();

  const ringPts = [];
  for (let iz = 0; iz <= segZ; iz++) {
    const v = iz / segZ;
    const z = lerp(z0, z1, v);

    // Sculpted dramatic cathedral envelope:
    // Tight burst at z=-32 -> soaring grand nave at z=-60..-155 -> sluice funnel at z=-172..-208
    const openIn = smoothstep(0.0, 0.14, v);
    const closeOut = smoothstep(0.76, 0.94, v);
    const nave = openIn * (1 - closeOut * 0.62);

    const halfW = 10.6 + nave * 23.0 + sin(v * PI * 3.0) * 2.8;
    const vaultH = 15.2 + nave * 25.0 + sin(v * PI * 2.0 + 0.5) * 3.2;
    const floorDrop = -4.0 - nave * 38.0;

    const ring = [];
    for (let iu = 0; iu <= segU; iu++) {
      const u = iu / segU;
      // Sweep from bottom-right up over the dome down to bottom-left.
      const a = -0.34 * PI + u * (1.68 * PI);
      let px = cos(a) * halfW;
      let py =
        a >= 0 && a <= PI
          ? sin(a) * vaultH + 1.5
          : lerp(1.5, floorDrop, clamp(abs(a > PI ? a - PI : -a) / (0.34 * PI), 0, 1));

      // Keep guaranteed wide clearance everywhere near the pipe & sluice ends
      const minW = lerp(10.0, 14.5, openIn);
      if (abs(px) < minW && py > -2 && py < 14.5) {
        px = (px >= 0 ? 1 : -1) * minW;
      }

      // Rich organic multi-octave craggy displacement
      const n1 = fbm2(u * 6.5, v * 10.0);
      const n2 = fbm2(u * 13.0 + 5.2, v * 19.0 - 3.7);
      const crag = (n1 - 0.5) * (3.6 + nave * 4.4) + (n2 - 0.5) * 1.9;
      const dLen = sqrt(px * px + (py - 8) * (py - 8)) || 1;
      px += (px / dLen) * crag;
      py += ((py - 8) / dLen) * crag * 0.72;

      // Ensure vault crown never dips below safe height
      if (abs(px) < 9.5 && py > 4.0) {
        py = max(py, 15.2 + nave * 14.0);
      }

      ring.push([px, py, z, u, v, n1]);
    }
    ringPts.push(ring);
  }

  const pushTriV = (p0, p1, p2) => {
    positions.push(p0[0], p0[1], p0[2], p1[0], p1[1], p1[2], p2[0], p2[1], p2[2]);
    // Per-vertex palette blends deep slate, purple crystal bounce, and exit turquoise.
    for (const p of [p0, p1, p2]) {
      const h = clamp((p[1] + 24) / 62, 0, 1);
      const v = p[4];
      const n = p[5];
      tmpC.copy(cBase).lerp(cMid, smoothstep(0.15, 0.7, h));
      // Violet luminescence near crystal cathedral core
      const violetMix = smoothstep(0.05, 0.35, v) * (1 - smoothstep(0.55, 0.85, v));
      tmpC.lerp(cHigh, violetMix * (0.28 + 0.45 * n));
      // Aqua sea-light creeping in near waterfall & underwater exit
      const aquaMix = smoothstep(0.68, 0.98, v);
      tmpC.lerp(cAqua, aquaMix * 0.75);
      // Deeper crevice darkening for dramatic crystal contrast.
      const shade = 0.62 + 0.56 * n;
      colors.push(tmpC.r * shade, tmpC.g * shade, tmpC.b * shade);
    }
  };

  for (let iz = 0; iz < segZ; iz++) {
    for (let iu = 0; iu < segU; iu++) {
      const a = ringPts[iz][iu];
      const b = ringPts[iz][iu + 1];
      const c = ringPts[iz + 1][iu];
      const d = ringPts[iz + 1][iu + 1];
      // Inward-facing winding (visible from inside cavern)
      pushTriV(a, b, c);
      pushTriV(b, d, c);
    }
  }

  const shellGeo = new T.BufferGeometry();
  shellGeo.setAttribute("position", new T.Float32BufferAttribute(positions, 3));
  shellGeo.setAttribute("color", new T.Float32BufferAttribute(colors, 3));
  shellGeo.computeVertexNormals();
  k.raw(shellGeo, 0xffffff);

  // Monumental gothic basalt buttress ribs arching high across the nave
  const buttressZs = [-46, -64, -82, -100, -120, -142, -162];
  for (let i = 0; i < buttressZs.length; i++) {
    const z = buttressZs[i];
    const spanW = 24 + sin(i * 1.1) * 4.2;
    const crownY = 30 + cos(i * 0.9) * 4.5;
    for (const side of [-1, 1]) {
      k.tube(
        i % 2 ? 0x1b213d : 0x24234a,
        [
          [side * (spanW + 4.5), -36, z + (rng() - 0.5) * 3],
          [side * (spanW - 0.5), -8, z],
          [side * (spanW - 3.5), 11, z],
          [side * (spanW * 0.52), crownY - 3, z],
          [0, crownY + 2.5, z],
        ],
        2.3 + rng() * 0.9,
        9,
        5,
        (x, y, zz, nx, ny) => 0.72 + 0.34 * max(0, -ny) + 0.14 * clamp(y / 30, 0, 1),
      );
    }
  }

  // Dramatic terraced cliff ledges hosting crystals & minecart trestles
  const ledgeData = [
    { side: -1, x: -20, y: -4, z: -48, rx: 8.5, ry: 7.5, rz: 10 },
    { side: 1, x: 20, y: -5, z: -56, rx: 9.0, ry: 8.0, rz: 11 },
    { side: -1, x: -22, y: 1.5, z: -74, rx: 8.8, ry: 7.0, rz: 12 },
    { side: 1, x: 22.5, y: 2.0, z: -88, rx: 9.5, ry: 8.5, rz: 12.5 },
    { side: -1, x: -20, y: -2.0, z: -104, rx: 8.0, ry: 7.5, rz: 10 },
    { side: 1, x: 19.5, y: -3.5, z: -112, rx: 8.5, ry: 8.5, rz: 9.5 },
    { side: -1, x: -21, y: -7.0, z: -134, rx: 8.2, ry: 11, rz: 10 },
    { side: 1, x: 21, y: -6.5, z: -148, rx: 8.8, ry: 10, rz: 11 },
    { side: -1, x: -16.5, y: 6.0, z: -176, rx: 7.0, ry: 9.5, rz: 8.0 },
    { side: 1, x: 16.5, y: 6.5, z: -176, rx: 7.0, ry: 9.5, rz: 8.0 },
  ];
  for (let i = 0; i < ledgeData.length; i++) {
    const l = ledgeData[i];
    k.rock(
      i % 2 ? 0x1e2542 : 0x262348,
      l.rx,
      l.ry,
      l.rz,
      1,
      i * 4.9 + 2.1,
      1.05,
      l.x,
      l.y,
      l.z,
      0.08,
      l.side * 0.2,
      -l.side * 0.12,
      (x, y, zz, nx, ny) => 0.72 + 0.34 * max(0, ny) + 0.12 * sin(zz * 0.2),
    );
  }

  // Hanging cathedral stalactites (strictly kept high, bottom >= 16.5m across center!)
  for (let i = 0; i < 64; i++) {
    const z = -37 - rng() * 136;
    const isSide = rng() > 0.38;
    const x = isSide
      ? (rng() > 0.5 ? 1 : -1) * (9.5 + rng() * 18.0)
      : (rng() - 0.5) * 16.0;
    const baseY = 27 + rng() * 12;
    const len = 4.5 + rng() * 8.5;
    // Verify safe headroom if above lane
    const safeLen = abs(x) < 9.5 ? min(len, baseY - 17.0) : len;
    if (safeLen < 2.2) continue;
    k.cone(
      i % 3 === 0 ? 0x2d2a57 : 0x1f2847,
      0.95 + rng() * 1.4,
      safeLen,
      6,
      x,
      baseY - safeLen * 0.5,
      z,
      PI,
      rng() * TAU,
      (rng() - 0.5) * 0.08,
      (x2, y2) => 0.7 + 0.42 * smoothstep(baseY - safeLen, baseY, y2),
    );
  }

  // Deep abyssal rock spires rising from y=-44 up toward y=-8..-18 (outside piers)
  for (let i = 0; i < 36; i++) {
    const side = i % 2 ? 1 : -1;
    const z = -38 - rng() * 156;
    const x = side * (9.5 + rng() * 20.0);
    const h = 16 + rng() * 24;
    k.cone(
      i % 3 === 0 ? 0x1b2646 : 0x151e38,
      2.2 + rng() * 3.1,
      h,
      6,
      x,
      -42 + h * 0.5,
      z,
      0,
      rng() * TAU,
      (rng() - 0.5) * 0.14,
      (x2, y2) => 0.6 + 0.48 * clamp((y2 + 42) / 36, 0, 1),
    );
  }

  // Split Geode Arch framing the transition from Cathedral -> Ruins at z = -102
  const ringSegs = 22;
  for (let i = 0; i < ringSegs; i++) {
    const a = (i / ringSegs) * TAU;
    const gx = cos(a) * 19.5;
    const gy = sin(a) * 20.5 + 3.5;
    // Skip right behind the bridge deck so it passes cleanly under & over
    if (abs(gx) < 8.5 && gy > -2.5 && gy < 12.0) continue;
    k.rock(
      i % 2 ? 0x2a2352 : 0x1e2b4d,
      2.4 + rng() * 1.3,
      2.6 + rng() * 1.4,
      3.1 + rng() * 1.5,
      1,
      i * 2.13,
      0.95,
      gx,
      gy,
      -102 + sin(a * 3) * 1.2,
      rng() * 0.5,
      rng() * 0.5,
      a,
    );
  }

  // Hero Cathedral Stalactite Chandelier Core at z = -78 (bottom >= 18.0m)
  k.cone(0x282154, 4.6, 12.0, 8, 0, 29.0, -78, PI, 0.3, 0);
  k.rock(0x1f2247, 5.2, 3.6, 5.2, 1, 9.7, 0.85, 0, 34.5, -78);

  const mat = new T.MeshLambertMaterial({
    vertexColors: true,
    flatShading: true,
  });
  const mesh = new T.Mesh(k.build(), mat);
  mesh.name = "hollows-cavern-shell";
  return mesh;
}

// ---------------------------------------------------------------------------
// Act II Instanced Luminous Purple & Turquoise Crystals (Custom GLSL Shader)
// ---------------------------------------------------------------------------
function buildCrystalInstances() {
  const geo = buildCrystalClusterGeometry();
  const rng = createRng(424242);

  // Curated bioluminescent cathedral palette: royal purple, electric amethyst,
  // radiant turquoise, deep cyan-teal, rare orchid-magenta accents.
  const palette = [
    new T.Color(0x8844ff), // royal amethyst
    new T.Color(0x00e0d6), // bright turquoise
    new T.Color(0xb266ff), // luminous violet
    new T.Color(0x2bf0ff), // electric aquamarine
    new T.Color(0x6d35e8), // deep cathedral purple
    new T.Color(0x00c2b8), // sea-teal crystal
    new T.Color(0xdf64ff), // orchid accent
  ];

  const items = [];
  const push = (x, y, z, scale, rx, ry, rz, colIdx, pulseAmp = 1.0) => {
    // Hard clear-lane & headroom safety gate!
    if (abs(x) < 6.4 && y > -1.0 && y < 12.8) return;
    items.push({
      x,
      y,
      z,
      sx: scale * (0.85 + rng() * 0.35),
      sy: scale * (0.95 + rng() * 0.55),
      sz: scale * (0.85 + rng() * 0.35),
      rx,
      ry,
      rz,
      color: palette[colIdx % palette.length],
      phase: rng() * TAU,
      amp: pulseAmp,
    });
  };

  // 1. Twin hero crystal gate clusters framing the pipe exit reveal (z = -41..-54)
  for (const side of [-1, 1]) {
    push(side * 12.2, -1.2, -43, 8.6, 0.14, rng() * TAU, -side * 0.42, side > 0 ? 1 : 0, 1.35);
    push(side * 15.8, 3.2, -48, 10.4, -0.08, rng() * TAU, -side * 0.65, side > 0 ? 3 : 2, 1.4);
    push(side * 11.8, -5.5, -52, 7.8, 0.22, rng() * TAU, -side * 0.35, side > 0 ? 0 : 1, 1.3);
    push(side * 14.5, 13.5, -49, 7.4, PI - 0.1, rng() * TAU, side * 0.55, side > 0 ? 2 : 3, 1.25);
  }

  // 2. Hero Cathedral Nave colossal wall clusters & geode ring crystals (z = -38..-112)
  for (let i = 0; i < 40; i++) {
    const side = i % 2 ? 1 : -1;
    const z = -37 - rng() * 82;
    const tier = rng();
    let x, y, rx = 0, rz = 0, sc;
    if (tier < 0.48) {
      // Mid-wall jutting dramatically inward toward abyss
      x = side * (13.5 + rng() * 14.0);
      y = -6.0 + rng() * 18.0;
      rz = side * (0.75 + rng() * 0.65);
      rx = (rng() - 0.5) * 0.35;
      sc = 4.9 + rng() * 7.4;
    } else if (tier < 0.78) {
      // High vaulted dome clusters glowing like stained glass
      x = side * (8.5 + rng() * 18.0);
      y = 20.5 + rng() * 13.5;
      rx = PI + (rng() - 0.5) * 0.45;
      rz = -side * (0.35 + rng() * 0.55);
      sc = 5.3 + rng() * 6.8;
    } else {
      // Lower abyssal rim clusters illuminating beneath the bridge
      x = side * (8.2 + rng() * 12.5);
      y = -18.0 + rng() * 14.0;
      rz = side * (0.28 + rng() * 0.5);
      sc = 4.5 + rng() * 6.4;
    }
    const cIdx = (z < -68 && z > -92 && rng() < 0.28) ? 6 : Math.floor(rng() * 6);
    push(x, y, z, sc, rx, rng() * TAU, rz, cIdx, 1.0 + rng() * 0.4);
  }

  // 3. Chandelier crystal sunburst hanging high at z = -78 (tip stays above y = 16.8m!)
  for (let i = 0; i < 14; i++) {
    const a = (i / 14) * TAU;
    const r = i < 6 ? 1.8 : 3.6;
    const tilt = i < 6 ? 0.35 : 0.72;
    push(
      cos(a) * r,
      25.5 - (i < 6 ? 1.2 : 0.0),
      -78 + sin(a) * r,
      i < 6 ? 5.8 : 4.6,
      PI + sin(a) * tilt,
      a,
      -cos(a) * tilt,
      i % 2 ? 1 : 0,
      1.5,
    );
  }

  // 4. Split geode ring inner crystal teeth at z = -102
  for (let i = 0; i < 18; i++) {
    const a = (i / 18) * TAU;
    const gx = cos(a) * 17.6;
    const gy = sin(a) * 18.6 + 3.5;
    if (abs(gx) < 9.2 && gy > -3 && gy < 13.0) continue;
    push(gx, gy, -102 + (rng() - 0.5) * 1.6, 4.4 + rng() * 3.4, 0, rng() * 0.8, a + PI * 0.5, i % 3 === 0 ? 1 : 0, 1.35);
  }

  // 5. Bridge underside & outer pier bioluminescent crystal growths (z = -38..-182)
  for (let i = 0; i < 26; i++) {
    const side = i % 2 ? 1 : -1;
    const z = -39 - rng() * 144;
    const x = side * (6.7 + rng() * 2.2);
    const y = -2.2 - rng() * 11.5;
    push(x, y, z, 2.2 + rng() * 2.6, 0.25 + rng() * 0.3, rng() * TAU, -side * (1.1 + rng() * 0.5), i % 2 ? 1 : 2, 1.15);
  }

  // 6. Ancient Ruins zone accent crystals sprouting from broken temple flanks (z = -112..-180)
  for (let i = 0; i < 34; i++) {
    const side = i % 2 ? 1 : -1;
    const z = -112 - rng() * 68;
    const high = rng() > 0.55;
    const x = side * (11.5 + rng() * 14.5);
    const y = high ? 16.0 + rng() * 13.0 : -14.0 + rng() * 20.0;
    push(
      x,
      y,
      z,
      4.0 + rng() * 5.8,
      high ? PI + (rng() - 0.5) * 0.3 : (rng() - 0.5) * 0.3,
      rng() * TAU,
      side * (high ? -0.45 : 0.65),
      z < -152 ? (i % 3 === 0 ? 3 : 1) : (i % 2 ? 1 : 0),
      1.1,
    );
  }

  const count = items.length;
  const pulses = new Float32Array(count * 2);
  const mesh = new T.InstancedMesh(geo, null, count);
  mesh.name = "hollows-crystals";

  const dummy = new T.Object3D();
  for (let i = 0; i < count; i++) {
    const it = items[i];
    dummy.position.set(it.x, it.y, it.z);
    dummy.rotation.set(it.rx, it.ry, it.rz, "YXZ");
    dummy.scale.set(it.sx, it.sy, it.sz);
    dummy.updateMatrix();
    mesh.setMatrixAt(i, dummy.matrix);
    mesh.setColorAt(i, it.color);
    pulses[i * 2] = it.phase;
    pulses[i * 2 + 1] = it.amp;
  }
  geo.setAttribute("aPulse", new T.InstancedBufferAttribute(pulses, 2));
  mesh.instanceMatrix.needsUpdate = true;
  if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;

  const uniforms = {
    uTime: { value: 0 },
    uTravel: { value: 0 },
    uRiderX: { value: 0 },
  };

  // Custom flat-faceted Fresnel + internal subsurface glow crystal shader.
  // Uses pre-computed non-indexed flat normals (fast on mobile, zero GLSL extension needs).
  mesh.material = new T.ShaderMaterial({
    uniforms,
    vertexShader: `
      attribute float aH;
      attribute vec2 aPulse;
      varying float vH;
      varying vec3 vColor;
      varying vec3 vNormalV;
      varying vec3 vViewPos;
      varying vec3 vWorldPos;
      varying vec2 vPulse;
      void main() {
        vH = aH;
        vColor = instanceColor;
        vPulse = aPulse;
        vec4 worldPos = modelMatrix * instanceMatrix * vec4(position, 1.0);
        vWorldPos = worldPos.xyz;
        vec4 mvPos = viewMatrix * worldPos;
        vViewPos = mvPos.xyz;
        vec3 nWorld = mat3(modelMatrix) * mat3(instanceMatrix) * normal;
        vNormalV = normalize(mat3(viewMatrix) * nWorld);
        gl_Position = projectionMatrix * mvPos;
      }
    `,
    fragmentShader: `
      uniform float uTime;
      uniform float uTravel;
      uniform float uRiderX;
      varying float vH;
      varying vec3 vColor;
      varying vec3 vNormalV;
      varying vec3 vViewPos;
      varying vec3 vWorldPos;
      varying vec2 vPulse;

      void main() {
        vec3 N = normalize(vNormalV);
        vec3 V = normalize(-vViewPos);
        float ndv = abs(dot(N, V));

        // Dual directional cathedral shading: cool zenith + violet bounce
        vec3 L1 = normalize(vec3(-0.35, 0.82, 0.45));
        vec3 L2 = normalize(vec3(0.55, -0.45, -0.7));
        float d1 = abs(dot(N, L1));
        float d2 = abs(dot(N, L2));
        float spec = pow(max(0.0, dot(reflect(-L1, N), V)), 22.0);
        float fres = pow(1.0 - ndv, 2.5);

        // Luminous heartbeat wave travelling through the cavern
        float wave = 0.5 + 0.5 * sin(uTime * 1.9 + vPulse.x + vWorldPos.z * 0.08 + uTravel * 0.02);
        float pulse = mix(0.86, 1.24, wave * 0.72) * vPulse.y;

        // Deep saturated jewel base -> radiant luminous crystal tips
        vec3 baseCol = vColor * vec3(0.24, 0.20, 0.36);
        vec3 coreCol = vColor * (0.68 + 0.45 * d1 + 0.22 * d2);
        vec3 tipCol  = mix(vColor, vec3(0.95, 1.0, 1.05), 0.52) * 1.18;

        vec3 col = mix(baseCol, coreCol, smoothstep(0.0, 0.55, vH));
        col = mix(col, tipCol, smoothstep(0.52, 1.0, vH) * 0.72);
        col *= pulse;
        col += mix(vColor, vec3(0.9, 0.98, 1.0), 0.45) * (fres * 0.65 + spec * 0.85);

        // Subtle proximity shimmer as rider glides past crystals
        float prox = 1.0 - clamp(abs(vWorldPos.z + uTravel) / 38.0, 0.0, 1.0);
        col += vColor * prox * 0.14 * smoothstep(0.3, 1.0, vH);

        // Clamp peak HDR carefully so selective bloom paints a delicate halo
        col = min(col, vec3(1.38));
        gl_FragColor = vec4(col, 1.0);
      }
    `,
  });

  return { mesh, uniforms };
}

// ---------------------------------------------------------------------------
// Volumetric Cathedral God-Rays (Additive translucent cones from upper vault)
// ---------------------------------------------------------------------------
function buildGodRays() {
  const parts = [];
  const specs = [
    { x: -12, y: 20, z: -48, rTop: 2.2, rBot: 11.5, h: 46, rz: -0.28, rx: 0.1, col: 0x3ef0ff },
    { x: 11, y: 21, z: -60, rTop: 2.4, rBot: 12.0, h: 48, rz: 0.26, rx: -0.08, col: 0xb06bff },
    { x: 0, y: 22, z: -78, rTop: 3.4, rBot: 16.5, h: 48, rz: 0.08, rx: 0.05, col: 0x56f6ff },
    { x: -13, y: 22, z: -96, rTop: 2.5, rBot: 13.0, h: 46, rz: -0.32, rx: 0.04, col: 0xa45eff },
    { x: 13, y: 20, z: -132, rTop: 2.6, rBot: 12.0, h: 46, rz: 0.3, rx: -0.06, col: 0x3ae8e8 },
    { x: 0, y: 18, z: -188, rTop: 4.5, rBot: 15.0, h: 42, rz: 0.0, rx: 0.22, col: 0x52fff4 },
  ];

  const m = new T.Matrix4();
  const q = new T.Quaternion();
  const e = new T.Euler();
  const p = new T.Vector3();
  const s = new T.Vector3(1, 1, 1);
  const c = new T.Color();

  for (const sp of specs) {
    const g = new T.CylinderGeometry(sp.rTop, sp.rBot, sp.h, 8, 1, true).toNonIndexed();
    e.set(sp.rx, 0, sp.rz, "YXZ");
    q.setFromEuler(e);
    p.set(sp.x, sp.y, sp.z);
    m.compose(p, q, s);
    g.applyMatrix4(m);
    const n = g.attributes.position.count;
    const colArr = new Float32Array(n * 3);
    c.set(sp.col);
    for (let i = 0; i < n; i++) c.toArray(colArr, i * 3);
    g.setAttribute("color", new T.BufferAttribute(colArr, 3));
    parts.push(g);
  }

  const geo = mergeGeometries(parts, false);
  for (const g of parts) g.dispose();

  const uniforms = { uTime: { value: 0 } };
  const mat = new T.ShaderMaterial({
    uniforms,
    vertexColors: true,
    transparent: true,
    depthWrite: false,
    blending: T.AdditiveBlending,
    side: T.DoubleSide,
    vertexShader: `
      varying vec2 vUv;
      varying vec3 vColor;
      varying vec3 vNormalV;
      varying vec3 vViewPos;
      void main() {
        vUv = uv;
        vColor = color;
        vec4 mv = modelViewMatrix * vec4(position, 1.0);
        vViewPos = mv.xyz;
        vNormalV = normalize(normalMatrix * normal);
        gl_Position = projectionMatrix * mv;
      }
    `,
    fragmentShader: `
      uniform float uTime;
      varying vec2 vUv;
      varying vec3 vColor;
      varying vec3 vNormalV;
      varying vec3 vViewPos;
      void main() {
        float rim = abs(dot(normalize(vNormalV), normalize(-vViewPos)));
        float softEdge = pow(rim, 1.8);
        float vertical = smoothstep(0.0, 0.35, vUv.y) * smoothstep(1.0, 0.45, vUv.y);
        float shimmer = 0.78 + 0.22 * sin(vUv.x * 18.85 + uTime * 0.65);
        float a = softEdge * vertical * shimmer * 0.085;
        gl_FragColor = vec4(vColor * a * 2.2, a);
      }
    `,
  });

  const mesh = new T.Mesh(geo, mat);
  mesh.name = "hollows-god-rays";
  return { mesh, uniforms };
}

// ---------------------------------------------------------------------------
// Act II: Minecart Trestle Tracks & Moving Coupled Ore Cart Trains
// ---------------------------------------------------------------------------
function buildMinecartSystem() {
  const k = makeKit();
  const rng = createRng(77119);

  const TIMBER = 0x5c3e2a;
  const TIMBER_DARK = 0x3b2619;
  const IRON = 0x455064;
  const RAIL = 0x8ea0b8;
  const LANTERN_GLOW = 0xffb347;

  // Define 3 smooth curves completely outside |x| >= 11.4 (or overhead y >= 15.4).
  const leftCurve = new T.CatmullRomCurve3([
    new T.Vector3(-12.8, 1.4, -39),
    new T.Vector3(-14.6, 3.2, -55),
    new T.Vector3(-12.4, 2.0, -72),
    new T.Vector3(-15.5, 4.8, -90),
    new T.Vector3(-13.8, 3.0, -106),
    new T.Vector3(-16.2, 2.0, -118),
  ]);

  const rightCurve = new T.CatmullRomCurve3([
    new T.Vector3(16.0, 4.2, -39),
    new T.Vector3(13.2, 5.8, -56),
    new T.Vector3(15.6, 3.2, -74),
    new T.Vector3(13.0, 6.2, -92),
    new T.Vector3(16.4, 4.6, -108),
    new T.Vector3(14.0, 2.6, -118),
  ]);

  // Overhead cross-cavern trestle at z = -86 (bottom truss cord >= 14.0m!)
  const crossCurve = new T.CatmullRomCurve3([
    new T.Vector3(-27.0, 15.4, -86),
    new T.Vector3(-10.0, 15.4, -86),
    new T.Vector3(10.0, 15.4, -86),
    new T.Vector3(27.0, 15.4, -86),
  ]);

  const tmpP = new T.Vector3();
  const tmpT = new T.Vector3();
  const tmpSide = new T.Vector3();
  const up = new T.Vector3(0, 1, 0);

  function addTrack(curve, segs, addPiers, railGauge = 1.15) {
    const railL = [];
    const railR = [];
    for (let i = 0; i <= segs; i++) {
      const u = i / segs;
      curve.getPointAt(u, tmpP);
      curve.getTangentAt(u, tmpT).normalize();
      tmpSide.crossVectors(tmpT, up).normalize();
      railL.push([tmpP.x - tmpSide.x * railGauge * 0.5, tmpP.y, tmpP.z - tmpSide.z * railGauge * 0.5]);
      railR.push([tmpP.x + tmpSide.x * railGauge * 0.5, tmpP.y, tmpP.z + tmpSide.z * railGauge * 0.5]);

      // Wooden sleepers
      const yaw = atan2(tmpT.x, tmpT.z);
      k.box(TIMBER, railGauge + 0.85, 0.16, 0.24, tmpP.x, tmpP.y - 0.12, tmpP.z, 0, yaw, 0);
      // Heavy deck stringer beams below rails
      k.box(TIMBER_DARK, 0.26, 0.42, curve.getLength() / segs + 0.3,
        tmpP.x - tmpSide.x * railGauge * 0.5, tmpP.y - 0.36, tmpP.z - tmpSide.z * railGauge * 0.5, 0, yaw, 0);
      k.box(TIMBER_DARK, 0.26, 0.42, curve.getLength() / segs + 0.3,
        tmpP.x + tmpSide.x * railGauge * 0.5, tmpP.y - 0.36, tmpP.z + tmpSide.z * railGauge * 0.5, 0, yaw, 0);

      // Trestle support legs plunging into chasm or angled against rock wall
      if (addPiers && i > 0 && i < segs && i % 5 === 0) {
        const legH = 24.0;
        const sideSign = tmpP.x < 0 ? -1 : 1;
        k.box(TIMBER_DARK, 0.42, legH, 0.42, tmpP.x - sideSign * 0.65, tmpP.y - legH * 0.5 - 0.3, tmpP.z, 0, yaw, sideSign * 0.08);
        k.box(TIMBER_DARK, 0.42, legH, 0.42, tmpP.x + sideSign * 0.65, tmpP.y - legH * 0.5 - 0.3, tmpP.z, 0, yaw, -sideSign * 0.14);
        k.box(TIMBER, 2.2, 0.26, 0.28, tmpP.x, tmpP.y - 4.5, tmpP.z, 0, yaw, 0);
        k.box(TIMBER, 2.6, 0.26, 0.28, tmpP.x, tmpP.y - 10.5, tmpP.z, 0, yaw, 0);
      }
    }
    k.tube(RAIL, railL, 0.08, segs, 4);
    k.tube(RAIL, railR, 0.08, segs, 4);
  }

  addTrack(leftCurve, 22, true);
  addTrack(rightCurve, 22, true);
  addTrack(crossCurve, 22, false);

  // High cross-cavern steel-and-timber truss frame (bottom cord strictly >= 14.0m!)
  k.box(TIMBER_DARK, 54.0, 0.38, 0.36, 0, 14.18, -85.15);
  k.box(TIMBER_DARK, 54.0, 0.38, 0.36, 0, 14.18, -86.85);
  for (let x = -24; x <= 24; x += 4) {
    k.box(TIMBER, 0.26, 1.3, 0.26, x, 14.78, -85.15);
    k.box(TIMBER, 0.26, 1.3, 0.26, x, 14.78, -86.85);
    if (x < 24) {
      k.box(TIMBER, 0.18, 1.85, 0.18, x + 2, 14.78, -85.15, 0, 0, 0.96);
      k.box(TIMBER, 0.18, 1.85, 0.18, x + 2, 14.78, -86.85, 0, 0, -0.96);
    }
  }
  // Mine adit timber tunnel portals at the ends of left/right cliff tracks
  const portals = [
    { x: -12.8, y: 1.4, z: -39, ry: 0.12 },
    { x: -16.2, y: 2.0, z: -118, ry: -0.15 },
    { x: 16.0, y: 4.2, z: -39, ry: -0.12 },
    { x: 14.0, y: 2.6, z: -118, ry: 0.16 },
  ];
  for (const pt of portals) {
    k.box(TIMBER_DARK, 0.55, 4.4, 0.65, pt.x - 1.7, pt.y + 1.9, pt.z, 0, pt.ry, 0);
    k.box(TIMBER_DARK, 0.55, 4.4, 0.65, pt.x + 1.7, pt.y + 1.9, pt.z, 0, pt.ry, 0);
    k.box(TIMBER, 4.4, 0.72, 0.85, pt.x, pt.y + 4.1, pt.z, 0, pt.ry, 0);
    k.box(LANTERN_GLOW, 0.36, 0.48, 0.36, pt.x, pt.y + 3.4, pt.z + 0.45, 0, 0, 0, () => 1.35);
    k.rock(0x161b2f, 2.8, 3.0, 1.2, 0, rng() * 9, 0.6, pt.x, pt.y + 1.8, pt.z - (pt.z > -60 ? -0.9 : 0.9));
  }

  const trackGeo = k.build();

  // Build reusable stylized minecart body + ore + spinning wheel pair geometries.
  const ck = makeKit();
  // Timber chassis frame & end bumpers
  ck.box(TIMBER_DARK, 1.28, 0.22, 2.38, 0, 0.46, 0);
  ck.box(IRON, 1.38, 0.16, 0.18, 0, 0.46, 1.22);
  ck.box(IRON, 1.38, 0.16, 0.18, 0, 0.46, -1.22);
  // Riveted iron tub (slightly flared top)
  ck.box(0x3a485e, 1.46, 0.92, 2.02, 0, 1.0, 0, 0, 0, 0, (x, y) => 0.78 + 0.24 * smoothstep(0.5, 1.5, y));
  // Flared top rim collars
  ck.box(0x5b6c86, 1.62, 0.14, 2.18, 0, 1.44, 0);
  ck.box(0x5b6c86, 1.56, 0.1, 0.1, 0, 0.85, 1.02);
  ck.box(0x5b6c86, 1.56, 0.1, 0.1, 0, 0.85, -1.02);
  // Brass front headlamp hood
  ck.cyl(0xd99e42, 0.22, 0.28, 0.26, 8, 0, 1.24, 1.12, PI / 2, 0, 0);
  const cartBodyGeo = ck.build();
  const cartBodyMat = new T.MeshLambertMaterial({
    vertexColors: true,
    flatShading: true,
  });

  // Wheel axle pair geometry baked at both axles inside cartBody for lean draw calls (keeps exact silhouette).
  const wk = makeKit();
  wk.cyl(0x283244, 0.06, 0.06, 1.32, 5, 0, 0, 0, 0, 0, PI / 2);
  for (const side of [-1, 1]) {
    wk.cyl(0x6e8099, 0.28, 0.28, 0.12, 6, side * 0.58, 0, 0, 0, 0, PI / 2);
    wk.cyl(0xd99e42, 0.12, 0.12, 0.16, 5, side * 0.58, 0, 0, 0, 0, PI / 2);
  }
  const wheelGeo = wk.build();

  // Glow ore + warm headlamp lens merged into 1 emissive InstancedMesh.
  const ok = makeKit();
  ok.cone(0x9a55ff, 0.46, 0.95, 4, -0.28, 1.62, 0.22, 0.2, 0.4, 0.28, () => 1.22);
  ok.cone(0x16f0e5, 0.42, 1.05, 4, 0.26, 1.68, -0.15, -0.22, 1.1, -0.25, () => 1.26);
  ok.cone(0xc974ff, 0.36, 0.78, 4, 0.05, 1.56, -0.45, -0.35, 2.0, 0.1, () => 1.18);
  ok.cone(0x52fff4, 0.34, 0.72, 4, -0.1, 1.55, 0.55, 0.32, 0.8, -0.18, () => 1.25);
  ok.cone(0xffd27a, 0.22, 0.32, 4, 0, 1.24, 1.25, PI / 2, 0, 0, () => 1.3);
  const oreGeo = ok.build();
  const oreMat = new T.MeshBasicMaterial({ vertexColors: true });

  const carts = [];
  const trainSpecs = [
    // Left cliff train (3 coupled cars cruising forward toward -Z)
    { curve: leftCurve, speed: 0.088, baseU: 0.08, dir: 1, spacing: 0.036, cars: 3 },
    // Right cliff train (3 coupled cars cruising opposite toward +Z)
    { curve: rightCurve, speed: 0.095, baseU: 0.32, dir: -1, spacing: 0.036, cars: 3 },
    // Overhead cross-cavern solo hero ore cart racing across above the rider!
    { curve: crossCurve, speed: 0.14, baseU: 0.48, dir: 1, spacing: 0.06, cars: 1, hero: true },
  ];

  const group = new T.Group();
  group.name = "hollows-minecarts";

  for (const ts of trainSpecs) {
    for (let c = 0; c < ts.cars; c++) {
      carts.push({
        curve: ts.curve,
        speed: ts.speed,
        baseU: ts.baseU - c * ts.spacing * ts.dir,
        dir: ts.dir,
        hero: !!ts.hero,
      });
    }
  }

  const cartBodies = freeze(new T.InstancedMesh(cartBodyGeo, cartBodyMat, carts.length));
  const cartOres = freeze(new T.InstancedMesh(oreGeo, oreMat, carts.length));
  const cartWheels = freeze(new T.InstancedMesh(wheelGeo, cartBodyMat, carts.length * 2));
  cartBodies.frustumCulled = cartOres.frustumCulled = cartWheels.frustumCulled = false;
  group.add(cartBodies, cartOres, cartWheels);

  const posV = new T.Vector3();
  const tanV = new T.Vector3();
  const lookV = new T.Vector3();
  const cartDummy = new T.Object3D();
  const wheelMat4 = new T.Matrix4();
  const wheelLocal = new T.Matrix4();
  const wheelQuat = new T.Quaternion();
  const wheelPos = new T.Vector3();
  const wheelScale = new T.Vector3(1, 1, 1);
  const wheelEuler = new T.Euler();

  function update(d, t) {
    for (let i = 0; i < carts.length; i++) {
      const c = carts[i];
      let rawU = c.baseU + t * c.speed * c.dir;
      if (c.hero) {
        // Sync overhead cart gracefully so it sweeps directly over rider around d ~ 72..92!
        rawU += clamp((d - 64) * 0.011, -0.25, 0.55);
      }
      // Wrap smoothly in [0, 1)
      let u = rawU % 1;
      if (u < 0) u += 1;

      c.curve.getPointAt(u, posV);
      c.curve.getTangentAt(u, tanV).normalize();
      if (c.dir < 0) tanV.negate();

      // Hide briefly right inside portal pocket during wrap
      const edgeFade = smoothstep(0.0, 0.04, u) * smoothstep(1.0, 0.96, u);
      const sc = edgeFade > 0.05 ? 0.85 + 0.15 * edgeFade : 0;
      cartDummy.position.copy(posV);
      lookV.copy(posV).add(tanV);
      cartDummy.lookAt(lookV);
      cartDummy.scale.setScalar(sc);
      cartDummy.updateMatrix();
      cartBodies.setMatrixAt(i, cartDummy.matrix);
      cartOres.setMatrixAt(i, cartDummy.matrix);

      wheelEuler.set(rawU * 74.0, 0, 0);
      wheelQuat.setFromEuler(wheelEuler);
      wheelLocal.compose(wheelPos.set(0, 0.3, 0.68), wheelQuat, wheelScale);
      wheelMat4.multiplyMatrices(cartDummy.matrix, wheelLocal);
      cartWheels.setMatrixAt(i * 2, wheelMat4);
      wheelLocal.compose(wheelPos.set(0, 0.3, -0.68), wheelQuat, wheelScale);
      wheelMat4.multiplyMatrices(cartDummy.matrix, wheelLocal);
      cartWheels.setMatrixAt(i * 2 + 1, wheelMat4);
    }
    cartBodies.instanceMatrix.needsUpdate = true;
    cartOres.instanceMatrix.needsUpdate = true;
    cartWheels.instanceMatrix.needsUpdate = true;
  }

  return { group, trackGeo, update };
}

// ---------------------------------------------------------------------------
// Act III: Ancient Sunken Viaduct Understructure, Piers & Broken Parapets
// ---------------------------------------------------------------------------
function buildAbyssBridge() {
  const k = makeKit();
  const rng = createRng(51923);

  const STONE = 0x525b78;
  const STONE_DARK = 0x333c54;
  const STONE_MOSS = 0x2f5f68;
  const TRIM = 0x7b88a8;
  const BRONZE = 0x8f6e3f;
  const RUNE_GLOW = 0x2ef2e8;

  const stoneShade = (x, y, z, nx, ny) => {
    const wear = 0.78 + 0.26 * fbm2(x * 0.35 + z * 0.2, y * 0.3);
    const baseAO = y < 0.8 ? lerp(0.7, 1, clamp((y + 6) / 6.8, 0, 1)) : 1;
    return wear * baseAO * (0.68 + 0.32 * max(0, ny) + 0.1 * clamp((y + 20) / 22, 0, 1));
  };

  // Continuous thick carved stone viaduct deck slab strictly UNDER Y = -0.08!
  // Width tapers slightly at sheared gaps while always supporting parent's ±6 deck.
  k.box(STONE_DARK, 12.6, 1.35, 166.0, 0, -0.78, -117.0, 0, 0, 0, stoneShade);
  // Stepped corbel ledges flanking underside (outside ±6.05)
  k.box(STONE, 13.8, 0.58, 162.0, 0, -0.45, -115.0, 0, 0, 0, stoneShade);

  // Massive gothic under-arches & tapered stone piers plunging down to y = -48!
  // Skip direct pier placement right beneath rotating rune rings at z = -124 and z = -152.
  const pierZs = [-42, -58, -74, -90, -108, -138, -166, -182];
  for (let i = 0; i < pierZs.length; i++) {
    const z = pierZs[i];
    // Twin massive stepped piers straddling the abyss
    for (const side of [-1, 1]) {
      k.box(STONE_DARK, 2.8, 46.0, 3.6, side * 5.2, -24.0, z, 0, 0, side * 0.03, stoneShade);
      k.box(STONE, 3.3, 1.4, 4.1, side * 5.2, -1.9, z, 0, 0, 0, stoneShade);
      k.box(STONE, 3.6, 2.2, 4.5, side * 5.2, -14.0, z, 0, 0, 0, stoneShade);
      k.box(STONE_MOSS, 3.9, 12.0, 4.8, side * 5.2, -39.0, z, 0, 0, 0, stoneShade);
      // Glowing recessed rune slit near upper pier face
      k.box(RUNE_GLOW, 0.24, 3.4, 0.24, side * 6.62, -4.6, z, 0, 0, 0, () => 1.15);
    }
    // Cross-tie stone girder directly under deck
    k.box(STONE, 14.0, 1.6, 2.6, 0, -2.0, z, 0, 0, 0, stoneShade);
    // Pointed diagonal under-arch ribs between consecutive piers (skip across ring bays)
    if (i < pierZs.length - 1 && abs(pierZs[i + 1] - z) <= 18) {
      const zMid = (z + pierZs[i + 1]) * 0.5;
      const span = abs(pierZs[i + 1] - z) * 0.5;
      for (const side of [-1, 1]) {
        k.tube(
          STONE,
          [
            [side * 5.2, -10.0, z + 0.6],
            [side * 5.2, -3.2, zMid + span * 0.35],
            [side * 5.2, -1.8, zMid],
            [side * 5.2, -3.2, zMid - span * 0.35],
            [side * 5.2, -10.0, pierZs[i + 1] - 0.6],
          ],
          0.95,
          7,
          4,
          stoneShade,
        );
      }
    }
  }

  // Hanging weathered drain pipes & bronze chains beneath broken deck flanks
  for (let i = 0; i < 10; i++) {
    const side = i % 2 ? 1 : -1;
    const z = -44 - i * 14.0;
    const len = 6 + rng() * 14;
    k.cyl(BRONZE, 0.22, 0.18, len, 4, side * (6.9 + rng() * 0.8), -1.0 - len * 0.5, z);
  }

  // Surviving intact outer kerb & low carved parapet pillars (strictly |x| >= 6.38!)
  // Leaves jagged broken gaps along the deck so the crumbling chasm feels terrifyingly real.
  for (let z = -36; z >= -190; z -= 4.2) {
    for (const side of [-1, 1]) {
      const roll = rng();
      if (roll < 0.28) continue; // Jagged missing gap exposing raw abyss!
      const px = side * 6.55;
      // Low carved kerb base hugging outer floor rim
      k.box(STONE, 0.92, 0.42, 3.6, px, -0.05, z, 0, 0, 0, stoneShade);
      if (roll > 0.52) {
        const h = 0.65 + rng() * 1.15;
        k.box(
          roll > 0.8 ? TRIM : STONE,
          0.78,
          h,
          0.82,
          side * 6.72,
          h * 0.5 - 0.05,
          z + (rng() - 0.5) * 1.4,
          (rng() - 0.5) * 0.08,
          0,
          -side * (0.04 + rng() * 0.12),
          stoneShade,
        );
        // Occasional ancient glowing lantern cap outside lane
        if (roll > 0.88) {
          k.box(RUNE_GLOW, 0.34, 0.42, 0.34, side * 6.76, h + 0.18, z, 0, 0, 0, () => 1.25);
        }
      }
    }
  }

  const bridgeGeo = k.build();
  return bridgeGeo;
}

// ---------------------------------------------------------------------------
// Act III Animated Crumbling Edge Stones (Deterministic Fall into Abyss!)
// ---------------------------------------------------------------------------
function buildCrumblingStones() {
  const rng = createRng(33189);
  const rawDodeca = new T.DodecahedronGeometry(0.56, 0);
  const g = rawDodeca.index ? rawDodeca.toNonIndexed() : rawDodeca;
  if (rawDodeca.index) rawDodeca.dispose();
  g.computeVertexNormals();

  const specs = [];
  for (let z = -38; z >= -188; z -= 3.0) {
    for (const side of [-1, 1]) {
      if (rng() > 0.72) continue;
      specs.push({
        x: side * (6.22 + rng() * 1.35),
        y: -0.22 + rng() * 0.42,
        z: z + (rng() - 0.5) * 1.6,
        side,
        sx: 0.65 + rng() * 0.85,
        sy: 0.42 + rng() * 0.55,
        sz: 0.75 + rng() * 0.95,
        triggerD: -z - 8.5 + (rng() - 0.5) * 5.0,
        kick: 1.6 + rng() * 2.8,
        spinX: (rng() - 0.5) * 6.0,
        spinY: (rng() - 0.5) * 5.0,
        spinZ: -side * (2.2 + rng() * 3.8),
        seed: rng() * TAU,
        col: new T.Color().setHSL(0.62 + (rng() - 0.5) * 0.06, 0.22, 0.34 + rng() * 0.12),
      });
    }
  }

  const mesh = new T.InstancedMesh(
    g,
    new T.MeshLambertMaterial({
      flatShading: true,
    }),
    specs.length,
  );
  mesh.name = "hollows-crumbling-stones";

  for (let i = 0; i < specs.length; i++) {
    mesh.setColorAt(i, specs[i].col);
  }
  if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;

  const dummy = new T.Object3D();

  function update(d, t) {
    for (let i = 0; i < specs.length; i++) {
      const s = specs[i];
      const delta = d - s.triggerD;
      let px = s.x;
      let py = s.y;
      let pz = s.z;
      let rx = 0.15 * sin(s.seed);
      let ry = s.seed;
      let rz = 0.12 * cos(s.seed);
      let sc = 1.0;

      if (delta > -11.0 && delta <= 0) {
        // Rising seismic tremor right before breaking loose!
        const j = smoothstep(-11.0, 0.0, delta) * 0.14;
        px += sin(t * 34.0 + s.seed) * j;
        py += cos(t * 41.0 + s.seed * 1.3) * j * 0.8;
        rz += sin(t * 28.0 + s.seed) * j * 1.8;
      } else if (delta > 0) {
        // Pure deterministic gravity plunge OUTWARD into the abyss (never enters lane).
        const fallT = min(delta * 0.12, 3.2);
        px += s.side * s.kick * fallT;
        py -= 0.5 * 16.5 * fallT * fallT;
        pz -= fallT * 0.8;
        rx += s.spinX * fallT;
        ry += s.spinY * fallT;
        rz += s.spinZ * fallT;
        sc = 1.0 - smoothstep(2.0, 3.1, fallT);
      }

      dummy.position.set(px, py, pz);
      dummy.rotation.set(rx, ry, rz);
      dummy.scale.set(s.sx * sc, s.sy * sc, s.sz * sc);
      dummy.updateMatrix();
      mesh.setMatrixAt(i, dummy.matrix);
    }
    mesh.instanceMatrix.needsUpdate = true;
  }

  return { mesh, update };
}

// ---------------------------------------------------------------------------
// Act III: Abyssal Glowing Lake & Layered Mist Sheets
// ---------------------------------------------------------------------------
function buildAbyssLakeAndMist() {
  const group = new T.Group();
  group.name = "hollows-abyss-lake";

  const lakeGeo = new T.PlaneGeometry(96, 186, 1, 1);
  lakeGeo.rotateX(-PI / 2);
  const lakeUniforms = { uTime: { value: 0 } };
  const lakeMat = new T.ShaderMaterial({
    uniforms: lakeUniforms,
    vertexShader: `
      varying vec2 vUv;
      void main() {
        vUv = uv;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: `
      uniform float uTime;
      varying vec2 vUv;
      void main() {
        vec2 p = vUv * vec2(12.0, 24.0);
        float c1 = sin(p.x * 2.1 + uTime * 0.6 + cos(p.y * 1.4 - uTime * 0.45));
        float c2 = cos(p.y * 2.3 - uTime * 0.5 + sin(p.x * 1.9 + uTime * 0.7));
        float caust = pow(max(0.0, (c1 + c2) * 0.5) * 0.5 + 0.5, 4.0);
        vec3 deep = vec3(0.02, 0.08, 0.18);
        vec3 aqua = vec3(0.04, 0.52, 0.64);
        vec3 violet = vec3(0.32, 0.14, 0.58);
        vec3 col = mix(deep, mix(violet, aqua, smoothstep(0.25, 0.85, vUv.y)), 0.45 + 0.35 * caust);
        col += vec3(0.18, 0.85, 0.92) * caust * 0.55;
        float edge = 1.0 - smoothstep(0.3, 0.5, abs(vUv.x - 0.5));
        col *= 0.6 + 0.4 * edge;
        gl_FragColor = vec4(col, 1.0);
      }
    `,
  });
  const lake = new T.Mesh(lakeGeo, lakeMat);
  lake.position.set(0, -37.5, -118);
  freeze(lake);
  group.add(lake);

  // Three translucent drifting abyss mist bands merged into 1 draw call.
  const mistParts = [-26.0, -16.5, -8.5].map((my) =>
    new T.PlaneGeometry(78, 174, 1, 1).rotateX(-PI / 2).translate(0, my, -118),
  );
  const mistGeo = mergeGeometries(mistParts, false);
  for (const p of mistParts) p.dispose();
  const mistUniforms = { uTime: { value: 0 } };
  const mistMat = new T.ShaderMaterial({
    uniforms: mistUniforms,
    transparent: true,
    depthWrite: false,
    vertexShader: `
      varying vec2 vUv;
      varying float vY;
      void main() {
        vUv = uv;
        vec4 wp = modelMatrix * vec4(position, 1.0);
        vY = wp.y;
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: `
      uniform float uTime;
      varying vec2 vUv;
      varying float vY;
      void main() {
        vec2 p = vUv * vec2(5.5, 11.0);
        float w1 = sin(p.x * 2.2 + uTime * 0.25 + sin(p.y * 1.6 - uTime * 0.18));
        float w2 = cos(p.y * 2.7 + uTime * 0.2 + cos(p.x * 1.8));
        float cloud = smoothstep(-0.35, 0.78, w1 * 0.55 + w2 * 0.45);
        float fadeEnd = smoothstep(0.0, 0.12, vUv.y) * smoothstep(1.0, 0.88, vUv.y);
        float depthTint = clamp((vY + 28.0) / 22.0, 0.0, 1.0);
        vec3 col = mix(vec3(0.14, 0.56, 0.74), vec3(0.46, 0.28, 0.76), depthTint * 0.65);
        float a = cloud * fadeEnd * (0.14 - depthTint * 0.05);
        gl_FragColor = vec4(col, a);
      }
    `,
  });

  const mistMesh = freeze(new T.Mesh(mistGeo, mistMat));
  group.add(mistMesh);

  return { group, lakeUniforms, mistUniforms };
}

// ---------------------------------------------------------------------------
// Act III: Ancient Static Temple Ruins + Moving Rune Rings, Monoliths & Pendulums
// ---------------------------------------------------------------------------
function buildAncientRuins() {
  const k = makeKit();
  const rng = createRng(62831);

  const SAND = 0x706c85;
  const SLATE = 0x3b4563;
  const BRONZE = 0xa07842;
  const CYAN_RUNE = 0x2df5ea;
  const PURPLE_RUNE = 0xb462ff;

  const shade = (x, y, z, nx, ny) => {
    const baseAO = y < 1.2 ? lerp(0.68, 1, clamp((y + 2.5) / 3.7, 0, 1)) : 1;
    return baseAO * (0.72 + 0.3 * max(0, ny) + 0.16 * fbm2(x * 0.25 + z * 0.18, y * 0.25));
  };

  // Flanking ancient carved temple colonnades (strictly |x| >= 9.6)
  for (let z = -108; z >= -170; z -= 12) {
    for (const side of [-1, 1]) {
      const broken = rng() > 0.68;
      const h = broken ? 9 + rng() * 10 : 20 + rng() * 6;
      const px = side * (11.2 + rng() * 2.5);
      // Stepped pedestal plunging into chasm
      k.box(SLATE, 4.0, 26.0, 4.0, px, -15.5, z, 0, 0, 0, shade);
      k.box(SAND, 3.2, 1.4, 3.2, px, -1.8, z, 0, 0, 0, shade);
      // Fluted monumental pillar shaft
      k.cyl(SAND, 0.92, 1.18, h, 8, px, -1.0 + h * 0.5, z, 0, 0, broken ? -side * 0.08 : 0, shade);
      // Carved ring bands
      k.cyl(BRONZE, 1.24, 1.24, 0.45, 8, px, 2.2, z);
      k.cyl(CYAN_RUNE, 1.15, 1.15, 0.22, 8, px, 4.6, z, 0, 0, 0, () => 1.28);
      if (!broken) {
        k.box(SLATE, 3.0, 1.1, 3.0, px, h - 0.5, z, 0, 0, 0, shade);
        k.box(SAND, 2.2, 0.6, 2.2, px, h + 0.35, z, 0, 0, 0, shade);
      }
    }
  }

  // Carved brazier pylons flanking the ancient viaduct (|x| = 8.4)
  const brazierPts = [];
  for (let z = -114; z >= -168; z -= 18) {
    for (const side of [-1, 1]) {
      const bx = side * 8.45;
      k.box(SLATE, 1.8, 12.0, 1.8, bx, -5.0, z, 0, 0, 0, shade);
      k.box(BRONZE, 2.1, 0.5, 2.1, bx, 1.2, z);
      k.cyl(SLATE, 0.72, 1.12, 3.2, 6, bx, 3.0, z, 0, 0, 0, shade);
      k.cyl(BRONZE, 1.05, 0.55, 0.72, 8, bx, 4.9, z);
      brazierPts.push({ x: bx, y: 5.7, z, phase: rng() * TAU });
    }
  }

  // Vertical bronze anchor rails for sliding monolith gates
  const gateZs = [-112, -138, -162];
  for (const z of gateZs) {
    for (const side of [-1, 1]) {
      k.box(BRONZE, 0.45, 42.0, 0.45, side * 10.6, 12.0, z);
      k.box(SLATE, 2.4, 2.0, 2.4, side * 10.6, 31.0, z);
    }
  }

  // High stone beam anchoring flanking censer pendulums at z = -134 (|x| = 14.5)
  for (const side of [-1, 1]) {
    k.box(SLATE, 7.0, 1.8, 2.2, side * 16.5, 28.5, -134, 0, 0, 0, shade);
  }

  const staticGeo = k.build();

  // --- Animated Giant Counter-Rotating Astrolabe Rune Rings (z = -124, -152) ---
  // Centered at (0, 3.0, z) with inner radius >= 13.0m so top >= 16m, sides >= 12m, bottom passes cleanly under bridge!
  function makeRuneRing(radius, tube, runeHex, segs) {
    const rk = makeKit();
    rk.torus(SLATE, radius, tube, 6, segs, TAU, 0, 0, 0, 0, 0, 0, shade);
    rk.torus(BRONZE, radius - tube * 0.82, tube * 0.22, 5, segs, TAU, 0, 0, 0);
    rk.torus(BRONZE, radius + tube * 0.82, tube * 0.22, 5, segs, TAU, 0, 0, 0);
    // Protruding carved teeth & glowing rune blocks around perimeter
    for (let i = 0; i < 16; i++) {
      const a = (i / 16) * TAU;
      const gx = cos(a) * radius;
      const gy = sin(a) * radius;
      rk.box(i % 2 ? SAND : BRONZE, 1.1, tube * 2.55, tube * 1.45, gx, gy, 0, 0, 0, a);
      if (i % 2 === 0) {
        rk.box(runeHex, 0.36, tube * 1.5, tube * 1.72, gx, gy, 0, 0, 0, a, () => 1.32);
      }
    }
    return new T.Mesh(
      rk.build(),
      new T.MeshLambertMaterial({
        vertexColors: true,
        emissive: new T.Color(runeHex),
        emissiveIntensity: 0.22,
        flatShading: true,
      }),
    );
  }

  const ringGroup1 = new T.Group();
  ringGroup1.position.set(0, 3.2, -124);
  const r1Outer = makeRuneRing(16.2, 0.82, CYAN_RUNE, 24);
  const r1Inner = makeRuneRing(13.6, 0.62, PURPLE_RUNE, 20);
  ringGroup1.add(r1Outer, r1Inner);

  const ringGroup2 = new T.Group();
  ringGroup2.position.set(0, 3.4, -152);
  const r2Outer = makeRuneRing(17.0, 0.86, PURPLE_RUNE, 24);
  const r2Inner = makeRuneRing(14.0, 0.65, CYAN_RUNE, 20);
  ringGroup2.add(r2Outer, r2Inner);

  // --- Sliding Counterweighted Monolith Gate Slabs ---
  const mk = makeKit();
  mk.box(SLATE, 2.3, 8.6, 3.2, 0, 0, 0, 0, 0, 0, shade);
  mk.box(BRONZE, 2.55, 0.55, 3.45, 0, 3.8, 0);
  mk.box(BRONZE, 2.55, 0.55, 3.45, 0, -3.8, 0);
  mk.box(CYAN_RUNE, 2.48, 4.4, 0.48, 0, 0, 0, 0, 0, 0, () => 1.3);
  const monolithGeo = mk.build();
  const monolithMat = new T.MeshLambertMaterial({
    vertexColors: true,
    emissive: new T.Color(0x1adbd2),
    emissiveIntensity: 0.16,
    flatShading: true,
  });

  const monolithSpecs = [];
  for (let i = 0; i < gateZs.length; i++) {
    for (const side of [-1, 1]) {
      monolithSpecs.push({
        x: side * 10.6,
        z: gateZs[i],
        baseY: 6.2,
        amp: 4.8,
        speed: 0.75 + i * 0.14,
        phase: i * 1.4 + (side > 0 ? PI : 0),
      });
    }
  }
  const monolithMesh = freeze(new T.InstancedMesh(monolithGeo, monolithMat, monolithSpecs.length));
  monolithMesh.name = "hollows-monoliths";
  monolithMesh.frustumCulled = false;

  // --- Giant Flanking Censer Pendulums (1 InstancedMesh, safe outside lane) ---
  const pk = makeKit();
  pk.cyl(BRONZE, 0.14, 0.14, 15.0, 6, 0, -7.5, 0);
  pk.add(new T.OctahedronGeometry(2.1, 0), SLATE, 0, -15.6, 0, 0, 0, 0, 1, 1.35, 1, shade);
  pk.torus(BRONZE, 2.2, 0.22, 6, 12, TAU, 0, -15.6, 0, PI / 2, 0, 0);
  pk.add(new T.OctahedronGeometry(0.95, 0), CYAN_RUNE, 0, -15.6, 0, 0, 0, 0, 1, 1.5, 1, () => 1.35);
  const pendGeo = pk.build();
  const pendSpecs = [-1, 1].map((side) => ({ x: side * 14.8, y: 28.0, z: -134, phase: side > 0 ? PI : 0 }));
  const pendMesh = freeze(new T.InstancedMesh(pendGeo, monolithMat, pendSpecs.length));
  pendMesh.name = "hollows-pendulums";
  pendMesh.frustumCulled = false;

  // --- Orbiting Floating Carved Ruin Blocks (InstancedMesh) ---
  const fk = makeKit();
  fk.box(SAND, 2.2, 1.3, 2.2, 0, 0, 0, 0, 0, 0, shade);
  fk.box(BRONZE, 2.4, 0.24, 2.4, 0, 0.55, 0);
  fk.box(PURPLE_RUNE, 1.2, 0.22, 1.2, 0, -0.68, 0, 0, 0, 0, () => 1.25);
  const floatGeo = fk.build();
  const floatSpecs = [];
  for (let i = 0; i < 18; i++) {
    const side = i % 2 ? 1 : -1;
    const isHigh = i >= 12;
    floatSpecs.push({
      x: isHigh ? (rng() - 0.5) * 18.0 : side * (12.5 + rng() * 10.5),
      y: isHigh ? 17.8 + rng() * 9.0 : -3.5 + rng() * 18.5,
      z: -108 - rng() * 64,
      sc: 0.75 + rng() * 0.95,
      ampY: 1.1 + rng() * 1.6,
      spd: 0.55 + rng() * 0.65,
      phase: rng() * TAU,
      spin: (rng() - 0.5) * 0.35,
    });
  }
  const floatMesh = freeze(new T.InstancedMesh(floatGeo, monolithMat, floatSpecs.length));
  floatMesh.name = "hollows-floating-ruins";

  // --- Flickering Brazier Flame Shards ---
  const flameGeo = new T.OctahedronGeometry(0.55, 0);
  const flameMat = new T.MeshBasicMaterial({
    color: 0x52fff4,
    transparent: true,
    opacity: 0.92,
  });
  const flames = freeze(new T.InstancedMesh(flameGeo, flameMat, brazierPts.length));
  flames.name = "hollows-brazier-flames";

  const group = new T.Group();
  group.name = "hollows-ancient-ruins";
  freeze(ringGroup1); freeze(ringGroup2);
  group.add(ringGroup1, ringGroup2, monolithMesh, pendMesh, floatMesh, flames);
  freeze(group);

  const dummy = new T.Object3D();

  function update(d, t) {
    // Counter-rotating concentric rune astrolabe rings
    r1Outer.rotation.z = t * 0.22 + d * 0.004;
    r1Inner.rotation.z = -t * 0.38 - d * 0.006;
    r2Outer.rotation.z = -t * 0.2 + d * 0.003;
    r2Inner.rotation.z = t * 0.34 - d * 0.005;

    // Oscillating counterweighted monolith gates
    for (let i = 0; i < monolithSpecs.length; i++) {
      const m = monolithSpecs[i];
      dummy.position.set(m.x, m.baseY + sin(t * m.speed + m.phase) * m.amp, m.z);
      dummy.rotation.set(0, 0, 0);
      dummy.scale.setScalar(1);
      dummy.updateMatrix();
      monolithMesh.setMatrixAt(i, dummy.matrix);
    }
    monolithMesh.instanceMatrix.needsUpdate = true;

    // Flanking slow heavy censer pendulums swinging parallel to Z (never near lane)
    for (let i = 0; i < pendSpecs.length; i++) {
      const p = pendSpecs[i];
      dummy.position.set(p.x, p.y, p.z);
      dummy.rotation.set(sin(t * 0.95 + p.phase) * 0.36, 0, 0);
      dummy.scale.setScalar(1);
      dummy.updateMatrix();
      pendMesh.setMatrixAt(i, dummy.matrix);
    }
    pendMesh.instanceMatrix.needsUpdate = true;

    // Orbiting / bobbing floating ruin blocks
    for (let i = 0; i < floatSpecs.length; i++) {
      const f = floatSpecs[i];
      dummy.position.set(
        f.x + cos(t * f.spd * 0.6 + f.phase) * 0.6,
        f.y + sin(t * f.spd + f.phase) * f.ampY,
        f.z,
      );
      dummy.rotation.set(
        sin(t * 0.4 + f.phase) * 0.08,
        t * f.spin + f.phase,
        cos(t * 0.35 + f.phase) * 0.08,
      );
      dummy.scale.setScalar(f.sc);
      dummy.updateMatrix();
      floatMesh.setMatrixAt(i, dummy.matrix);
    }
    floatMesh.instanceMatrix.needsUpdate = true;

    // Flickering turquoise temple braziers
    for (let i = 0; i < brazierPts.length; i++) {
      const b = brazierPts[i];
      const flick = 0.85 + 0.28 * sin(t * 9.5 + b.phase) + 0.14 * cos(t * 15.2 + b.phase * 1.7);
      dummy.position.set(b.x, b.y + (flick - 0.85) * 0.35, b.z);
      dummy.rotation.set(0, t * 2.2 + b.phase, 0);
      dummy.scale.set(0.85, flick * 1.45, 0.85);
      dummy.updateMatrix();
      flames.setMatrixAt(i, dummy.matrix);
    }
    flames.instanceMatrix.needsUpdate = true;
  }

  return { group, staticGeo, update };
}

// ---------------------------------------------------------------------------
// Act IV: Sluice Arch, Twin Side Waterfalls, Parting Curtain & Underwater Exit
// ---------------------------------------------------------------------------
function buildWaterfallExit() {
  const group = new T.Group();
  group.name = "hollows-waterfall-exit";

  const k = makeKit();
  const SLATE = 0x263f57;
  const BRONZE = 0x8d7649;
  const CORAL_A = 0x22d8c8;
  const CORAL_B = 0x9b62f5;
  const STONE_MOSS = 0x2c6670;
  const shade = (x, y, z, nx, ny) => 0.74 + 0.3 * max(0, ny) + 0.12 * clamp(y / 18, 0, 1);

  // Monumental Sluice Arch flanking the waterfall curtain (z = -176 .. -196)
  k.archRib(SLATE, 8.2, 8.8, 7.2, 4.2, 4.6, 26, -184, -4.0, shade);
  k.archRib(STONE_MOSS, 7.9, 8.6, 7.0, 2.8, 3.0, 26, -193.5, -3.5, shade);
  k.archRib(BRONZE, 7.85, 8.5, 6.85, 0.9, 0.8, 24, -191.2, -2.5);

  // Heavy cliff shoulders funneling twin waterfalls beside the arch
  for (const side of [-1, 1]) {
    k.rock(0x1f3149, 7.5, 16.0, 8.2, 1, side * 4.7 + 2.2, 1.0, side * 16.2, 12.0, -184, 0, side * 0.2, 0);
    k.rock(0x18293f, 6.8, 12.0, 7.5, 1, side * 8.1 + 1.0, 1.05, side * 15.6, -12.0, -188, 0, 0, 0);
  }

  // Carved coral-encrusted bronze underwater exit ribs (z = -197 .. -208)
  for (let i = 0; i < 4; i++) {
    const z = -197.2 - i * 3.4;
    k.archRib(i % 2 ? BRONZE : STONE_MOSS, 7.95 + i * 0.35, 8.8, 7.2 + i * 0.4, 1.05, 0.95, 22, z, -2.8, shade);
    // Glowing sea-crystal studs framing underwater portal
    for (const side of [-1, 1]) {
      k.cone(i % 2 ? CORAL_A : CORAL_B, 0.45, 2.4, 5, side * (8.4 + i * 0.2), 3.6 + (i % 2) * 2.2, z, 0, 0, -side * 1.15, () => 1.3);
    }
  }

  const archGeo = k.build();

  // --- Twin Roaring Side Waterfall Cascades plunging beside the bridge ---
  const sideFallParts = [];
  for (const side of [-1, 1]) {
    const fg = new T.PlaneGeometry(5.6, 44.0, 2, 8);
    fg.rotateY(side * -0.58);
    fg.translate(side * 11.4, 4.0, -182.5);
    sideFallParts.push(fg);
  }
  const sideFallGeo = mergeGeometries(sideFallParts, false);
  for (const p of sideFallParts) p.dispose();

  const fallUniforms = { uTime: { value: 0 } };
  const sideFallMat = new T.ShaderMaterial({
    uniforms: fallUniforms,
    transparent: true,
    depthWrite: false,
    side: T.DoubleSide,
    vertexShader: `
      varying vec2 vUv;
      void main() {
        vUv = uv;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: `
      uniform float uTime;
      varying vec2 vUv;
      void main() {
        float flow = vUv.y * 5.0 + uTime * 3.1;
        float s1 = sin(vUv.x * 26.0 + sin(flow * 1.4) * 1.2) * 0.5 + 0.5;
        float s2 = sin(vUv.x * 48.0 - flow * 0.8 + cos(flow * 2.1)) * 0.5 + 0.5;
        float streaks = pow(s1 * 0.65 + s2 * 0.35, 2.0);
        float foamEdge = smoothstep(0.0, 0.14, vUv.x) * smoothstep(1.0, 0.86, vUv.x);
        float topFade = smoothstep(1.0, 0.84, vUv.y);
        float botFoam = smoothstep(0.32, 0.0, vUv.y);
        vec3 col = mix(vec3(0.08, 0.58, 0.78), vec3(0.82, 0.98, 1.06), clamp(streaks * 0.7 + botFoam * 0.55, 0.0, 1.0));
        float a = foamEdge * topFade * (0.42 + streaks * 0.38 + botFoam * 0.25);
        gl_FragColor = vec4(col, a);
      }
    `,
  });
  group.add(freeze(new T.Mesh(sideFallGeo, sideFallMat)));

  // --- Hero Waterfall Curtain across Exit Arch (z = -193.0) ---
  // Parts fluidly around rider X as d approaches 182..198 so bursting through feels magical!
  const curtainGeo = new T.PlaneGeometry(17.2, 18.8, 12, 8);
  const cp = curtainGeo.attributes.position;
  for (let i = 0; i < cp.count; i++) {
    const px = cp.getX(i);
    // Gentle concave bow toward rider
    cp.setZ(i, -0.028 * px * px);
  }
  curtainGeo.computeVertexNormals();

  const curtainUniforms = {
    uTime: { value: 0 },
    uRiderX: { value: 0 },
    uPart: { value: 0 },
  };

  const curtainMat = new T.ShaderMaterial({
    uniforms: curtainUniforms,
    transparent: true,
    depthWrite: false,
    side: T.DoubleSide,
    vertexShader: `
      uniform float uTime;
      varying vec2 vUv;
      varying vec3 vWorldPos;
      void main() {
        vUv = uv;
        vec3 p = position;
        p.z += sin(uv.y * 12.0 + uTime * 8.5 + uv.x * 6.0) * 0.16;
        vec4 wp = modelMatrix * vec4(p, 1.0);
        vWorldPos = wp.xyz;
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: `
      uniform float uTime;
      uniform float uRiderX;
      uniform float uPart;
      varying vec2 vUv;
      varying vec3 vWorldPos;
      void main() {
        float flow = vUv.y * 6.5 + uTime * 3.8;
        float s1 = sin(vUv.x * 36.0 + sin(flow * 1.2) * 1.3) * 0.5 + 0.5;
        float s2 = sin(vUv.x * 64.0 + cos(flow * 1.9) * 1.1) * 0.5 + 0.5;
        float streak = pow(s1 * 0.6 + s2 * 0.4, 1.8);

        // Compute dynamic parting opening centered on rider x as they smash through
        float distX = abs(vWorldPos.x - uRiderX);
        float openR = uPart * 6.2;
        float partMask = smoothstep(openR - 1.4, openR + 1.8, distX);
        float sprayRim = smoothstep(openR + 2.4, openR, distX) * smoothstep(openR - 2.2, openR, distX) * uPart;

        // Luminous aqua refraction glowing from the underwater world behind!
        vec3 waterCol = mix(vec3(0.08, 0.64, 0.84), vec3(0.32, 0.96, 0.98), vUv.y * 0.5 + 0.25);
        vec3 foamCol  = vec3(0.88, 1.0, 1.08);
        vec3 col = mix(waterCol, foamCol, clamp(streak * 0.62 + sprayRim * 0.85, 0.0, 1.0));

        float edgeFade = smoothstep(0.0, 0.08, vUv.x) * smoothstep(1.0, 0.92, vUv.x);
        float topFade  = smoothstep(1.0, 0.88, vUv.y);
        float a = edgeFade * topFade * (0.38 + streak * 0.36 + sprayRim * 0.55) * mix(1.0, partMask, 0.94);

        gl_FragColor = vec4(col, a);
      }
    `,
  });

  const curtainMesh = new T.Mesh(curtainGeo, curtainMat);
  curtainMesh.position.set(0, 7.6, -193.0);
  freeze(curtainMesh);
  group.add(curtainMesh);

  // --- Underwater Exit Shimmering Caustic Tunnel Shell (open center, z = -196..-208) ---
  const segU = 32;
  const segV = 10;
  const upos = [];
  const uuvs = [];
  const uidx = [];
  for (let iv = 0; iv <= segV; iv++) {
    const v = iv / segV;
    const z = lerp(-194.2, -208.0, v);
    const w = 8.15 + v * 1.4;
    const archH = 7.3 + v * 1.2;
    for (let iu = 0; iu <= segU; iu++) {
      const u = iu / segU;
      const [px, py] = pipeProfile(u, w, 8.7, archH, -2.0);
      upos.push(px, py, z);
      uuvs.push(u, v);
    }
  }
  for (let iv = 0; iv < segV; iv++) {
    for (let iu = 0; iu < segU; iu++) {
      const a = iv * (segU + 1) + iu;
      const b = a + 1;
      const c = a + segU + 1;
      const d = c + 1;
      uidx.push(a, c, b, b, c, d);
    }
  }
  const underGeo = new T.BufferGeometry();
  underGeo.setAttribute("position", new T.Float32BufferAttribute(upos, 3));
  underGeo.setAttribute("uv", new T.Float32BufferAttribute(uuvs, 2));
  underGeo.setIndex(uidx);

  const underUniforms = { uTime: { value: 0 } };
  const underMat = new T.ShaderMaterial({
    uniforms: underUniforms,
    side: T.BackSide,
    transparent: true,
    depthWrite: false,
    vertexShader: `
      varying vec2 vUv;
      void main() {
        vUv = uv;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: `
      uniform float uTime;
      varying vec2 vUv;
      void main() {
        float c1 = sin(vUv.x * 24.0 + uTime * 1.6 + sin(vUv.y * 10.0 - uTime * 1.2));
        float c2 = cos(vUv.x * 38.0 - uTime * 1.1 + vUv.y * 16.0);
        float caust = pow(max(0.0, c1 * 0.55 + c2 * 0.45) * 0.5 + 0.5, 2.8);
        vec3 deepAqua = vec3(0.03, 0.36, 0.56);
        vec3 sunAqua  = vec3(0.32, 0.96, 0.96);
        vec3 col = mix(deepAqua, sunAqua, 0.3 + vUv.y * 0.5 + caust * 0.45);
        // Sun-dappled ocean surface shimmer toward exit top
        col += vec3(0.28, 0.55, 0.58) * smoothstep(0.2, 1.0, vUv.y) * caust;
        float fadeOut = smoothstep(1.0, 0.84, vUv.y);
        float fadeIn  = smoothstep(0.0, 0.14, vUv.y);
        gl_FragColor = vec4(col, 0.72 * fadeIn * fadeOut);
      }
    `,
  });
  group.add(freeze(new T.Mesh(underGeo, underMat)));

  // Soft additive caustic light portal rings inside underwater exit (1 InstancedMesh!)
  const ringGeo = new T.RingGeometry(6.8, 8.8, 18);
  const ringMat = new T.MeshBasicMaterial({
    color: 0x45fff0,
    transparent: true,
    opacity: 0.24,
    blending: T.AdditiveBlending,
    depthWrite: false,
    side: T.DoubleSide,
  });
  const portalRings = freeze(new T.InstancedMesh(ringGeo, ringMat, 3));
  portalRings.frustumCulled = false;
  group.add(portalRings);
  const ringDummy = new T.Object3D();

  // --- Gently Swaying Underwater Kelp Fronds flanking exit (|x| >= 6.8) ---
  const kelpParts = [];
  const rng = createRng(99401);
  for (let i = 0; i < 14; i++) {
    const side = i % 2 ? 1 : -1;
    const h = 4.5 + rng() * 6.5;
    const fg = new T.PlaneGeometry(0.9 + rng() * 0.5, h, 1, 3);
    fg.translate(0, h * 0.5, 0);
    fg.rotateY(rng() * PI);
    fg.translate(side * (6.9 + rng() * 2.1), -1.2, -194.8 - rng() * 12.2);
    kelpParts.push(fg);
  }
  const kelpGeo = mergeGeometries(kelpParts, false);
  for (const p of kelpParts) p.dispose();
  const kelpUniforms = { uTime: { value: 0 } };
  const kelpMat = new T.ShaderMaterial({
    uniforms: kelpUniforms,
    side: T.DoubleSide,
    vertexShader: `
      uniform float uTime;
      varying vec2 vUv;
      void main() {
        vUv = uv;
        vec3 p = position;
        float sway = sin(uTime * 1.9 + p.z * 0.65 + p.x * 0.5 + uv.y * 2.8);
        p.x += sway * uv.y * 0.55;
        p.z += cos(uTime * 1.4 + p.x) * uv.y * 0.35;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0);
      }
    `,
    fragmentShader: `
      varying vec2 vUv;
      void main() {
        float taper = 1.0 - smoothstep(0.0, 0.5, abs(vUv.x - 0.5) * (1.0 + vUv.y * 0.9));
        if (taper < 0.12) discard;
        vec3 col = mix(vec3(0.04, 0.30, 0.28), vec3(0.18, 0.86, 0.68), vUv.y);
        gl_FragColor = vec4(col, 1.0);
      }
    `,
  });
  group.add(freeze(new T.Mesh(kelpGeo, kelpMat)));

  function update(d, t, x) {
    fallUniforms.uTime.value = t;
    curtainUniforms.uTime.value = t;
    curtainUniforms.uRiderX.value = x;
    // Open smoothly as rider enters z = -180..-200 (d = 180..200) and stay parted past 200
    const part = smoothstep(180, 194, d);
    curtainUniforms.uPart.value = part;
    underUniforms.uTime.value = t;
    kelpUniforms.uTime.value = t;

    for (let i = 0; i < 3; i++) {
      const pulse = 1.0 + 0.04 * sin(t * 2.2 + i * 1.1);
      ringDummy.position.set(0, 6.2, -197.5 - i * 3.8);
      ringDummy.scale.set(pulse, pulse * 1.08, 1);
      ringDummy.updateMatrix();
      portalRings.setMatrixAt(i, ringDummy.matrix);
    }
    portalRings.instanceMatrix.needsUpdate = true;
  }

  return { group, archGeo, update };
}

// ---------------------------------------------------------------------------
// GPU-Animated Atmospheric Particles (Flush Spray, Cathedral Spores, Mist & Bubbles)
// Single update() sets two uniforms -> practically zero CPU cost!
// ---------------------------------------------------------------------------
function buildAtmosphereParticles() {
  const rng = createRng(19843);
  const group = new T.Group();
  group.name = "hollows-particles";

  // 1. Flush Pipe Spray Droplets (hurtling down -Z along inner pipe walls)
  const sprayCount = 44;
  const sprayGeo = new T.OctahedronGeometry(0.18, 0);
  const spraySeed = new Float32Array(sprayCount * 4);
  for (let i = 0; i < sprayCount; i++) {
    const s = rng();
    const [bx, by] = pipeProfile(s, 6.75 + rng() * 0.65, 8.2, 5.6 + rng() * 0.5, 0.2);
    spraySeed[i * 4] = bx;
    spraySeed[i * 4 + 1] = by;
    spraySeed[i * 4 + 2] = rng(); // z phase
    spraySeed[i * 4 + 3] = 0.7 + rng() * 1.1; // scale/speed
  }
  sprayGeo.setAttribute("aSeed", new T.InstancedBufferAttribute(spraySeed, 4));
  const sharedUniforms = { uTime: { value: 0 }, uTravel: { value: 0 } };
  const sprayMat = new T.ShaderMaterial({
    uniforms: sharedUniforms,
    transparent: true,
    depthWrite: false,
    blending: T.AdditiveBlending,
    vertexShader: `
      uniform float uTime;
      attribute vec4 aSeed;
      varying float vFade;
      void main() {
        float u = fract(aSeed.z + uTime * (0.48 + aSeed.w * 0.25));
        vec3 base = vec3(aSeed.x, aSeed.y, -u * 35.0);
        // Spiral slightly with the whirling water tunnel
        float sw = sin(u * 12.0 + aSeed.z * 6.283);
        base.x += sw * 0.35;
        vec3 p = base + position * vec3(aSeed.w * 0.7, aSeed.w * 0.7, aSeed.w * 2.6);
        vFade = smoothstep(0.0, 0.1, u) * smoothstep(1.0, 0.85, u);
        gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0);
      }
    `,
    fragmentShader: `
      varying float vFade;
      void main() {
        gl_FragColor = vec4(vec3(0.68, 0.96, 1.0) * vFade * 0.72, vFade * 0.65);
      }
    `,
  });
  const spray = freeze(new T.InstancedMesh(sprayGeo, sprayMat, sprayCount));
  spray.frustumCulled = false;
  group.add(spray);

  // 2. Bioluminescent Cathedral Spores (purple & turquoise twinkling motes)
  const sporeCount = 115;
  const sporeGeo = new T.OctahedronGeometry(0.16, 0);
  const sporePos = new Float32Array(sporeCount * 3);
  const sporeMeta = new Float32Array(sporeCount * 2);
  const sporeCol = new Float32Array(sporeCount * 3);
  const cP = new T.Color(0xc27bff);
  const cT = new T.Color(0x42fff2);
  for (let i = 0; i < sporeCount; i++) {
    const side = rng() > 0.5 ? 1 : -1;
    // Favor flanking chasm & high nave so center sightlines stay ultra-crisp!
    const high = rng() > 0.72;
    sporePos[i * 3] = high ? (rng() - 0.5) * 26 : side * (6.8 + rng() * 19.0);
    sporePos[i * 3 + 1] = high ? 12.8 + rng() * 16.0 : -14.0 + rng() * 28.0;
    sporePos[i * 3 + 2] = -36 - rng() * 150;
    sporeMeta[i * 2] = rng() * TAU;
    sporeMeta[i * 2 + 1] = 0.65 + rng() * 1.4;
    const c = rng() > 0.45 ? cT : cP;
    sporeCol[i * 3] = c.r;
    sporeCol[i * 3 + 1] = c.g;
    sporeCol[i * 3 + 2] = c.b;
  }
  sporeGeo.setAttribute("aBase", new T.InstancedBufferAttribute(sporePos, 3));
  sporeGeo.setAttribute("aMeta", new T.InstancedBufferAttribute(sporeMeta, 2));
  sporeGeo.setAttribute("aCol", new T.InstancedBufferAttribute(sporeCol, 3));
  const sporeMat = new T.ShaderMaterial({
    uniforms: sharedUniforms,
    transparent: true,
    depthWrite: false,
    blending: T.AdditiveBlending,
    vertexShader: `
      uniform float uTime;
      attribute vec3 aBase;
      attribute vec2 aMeta;
      attribute vec3 aCol;
      varying vec3 vCol;
      varying float vTwinkle;
      void main() {
        float ph = aMeta.x;
        float sc = aMeta.y;
        vec3 base = aBase + vec3(
          sin(uTime * 0.42 + ph) * 1.4,
          sin(uTime * 0.56 + ph * 1.3) * 1.8,
          cos(uTime * 0.31 + ph * 0.7) * 1.2
        );
        vTwinkle = 0.42 + 0.58 * (0.5 + 0.5 * sin(uTime * 2.1 + ph * 2.0));
        vCol = aCol;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(base + position * sc * vTwinkle, 1.0);
      }
    `,
    fragmentShader: `
      varying vec3 vCol;
      varying float vTwinkle;
      void main() {
        gl_FragColor = vec4(vCol * (0.95 * vTwinkle), vTwinkle * 0.85);
      }
    `,
  });
  const spores = freeze(new T.InstancedMesh(sporeGeo, sporeMat, sporeCount));
  spores.frustumCulled = false;
  group.add(spores);

  // 3. Waterfall Mist Puffs & Underwater Exit Rising Bubbles
  const bubCount = 70;
  const bubGeo = new T.OctahedronGeometry(0.22, 0);
  const bubSeed = new Float32Array(bubCount * 4);
  for (let i = 0; i < bubCount; i++) {
    const isMist = i < 34;
    if (isMist) {
      const side = i % 2 ? 1 : -1;
      bubSeed[i * 4] = side * (6.8 + rng() * 6.5);
      bubSeed[i * 4 + 1] = -3.0 + rng() * 5.0;
      bubSeed[i * 4 + 2] = -182 - rng() * 14;
      bubSeed[i * 4 + 3] = -(2.8 + rng() * 2.6); // negative marks mist puff
    } else {
      const side = rng() > 0.5 ? 1 : -1;
      bubSeed[i * 4] = rng() > 0.25 ? side * (5.8 + rng() * 3.0) : (rng() - 0.5) * 10.0;
      bubSeed[i * 4 + 1] = rng(); // vertical phase
      bubSeed[i * 4 + 2] = -194.5 - rng() * 13.0;
      bubSeed[i * 4 + 3] = 0.45 + rng() * 0.85; // positive marks crisp bubble
    }
  }
  bubGeo.setAttribute("aSeed", new T.InstancedBufferAttribute(bubSeed, 4));
  const bubMat = new T.ShaderMaterial({
    uniforms: sharedUniforms,
    transparent: true,
    depthWrite: false,
    vertexShader: `
      uniform float uTime;
      attribute vec4 aSeed;
      varying float vAlpha;
      varying float vIsMist;
      void main() {
        float raw = aSeed.w;
        float isMist = raw < 0.0 ? 1.0 : 0.0;
        vIsMist = isMist;
        vec3 base;
        float sc;
        if (isMist > 0.5) {
          float life = fract(uTime * 0.19 + abs(aSeed.x) * 0.13 + aSeed.z * 0.07);
          base = vec3(aSeed.x, aSeed.y + life * 9.5, aSeed.z);
          sc = abs(raw) * (0.7 + life * 1.15);
          vAlpha = smoothstep(0.0, 0.25, life) * smoothstep(1.0, 0.35, life) * 0.17;
        } else {
          float u = fract(aSeed.y + uTime * (0.22 + raw * 0.14));
          float wob = sin(uTime * 2.8 + aSeed.z * 1.7 + aSeed.y * 6.283) * 0.38;
          base = vec3(aSeed.x + wob, -1.5 + u * 16.0, aSeed.z);
          sc = raw;
          vAlpha = smoothstep(0.0, 0.12, u) * smoothstep(1.0, 0.82, u) * 0.55;
        }
        gl_Position = projectionMatrix * modelViewMatrix * vec4(base + position * sc, 1.0);
      }
    `,
    fragmentShader: `
      varying float vAlpha;
      varying float vIsMist;
      void main() {
        vec3 col = mix(vec3(0.58, 0.98, 1.05), vec3(0.76, 0.94, 0.98), vIsMist);
        gl_FragColor = vec4(col, vAlpha);
      }
    `,
  });
  const bubbles = freeze(new T.InstancedMesh(bubGeo, bubMat, bubCount));
  bubbles.frustumCulled = false;
  group.add(bubbles);

  function update(d, t) {
    sharedUniforms.uTime.value = t;
    sharedUniforms.uTravel.value = d;
  }

  return { group, update };
}

// ---------------------------------------------------------------------------
// Public Factory: createHollows()
// ---------------------------------------------------------------------------
export function createHollows() {
  const group = new T.Group();
  group.name = "hollows-set-208m";

  const plumbingMesh = freeze(buildPlumbingShell());
  const waterTunnel = buildWaterTunnel();
  freeze(waterTunnel.mesh);
  const valves = buildValveWheels();
  const cavernMesh = buildCavernShell();
  const crystals = buildCrystalInstances();
  freeze(crystals.mesh);
  const godRays = buildGodRays();
  freeze(godRays.mesh);
  const minecarts = buildMinecartSystem();
  freeze(minecarts.group);
  const bridgeGeo = buildAbyssBridge();
  const crumbling = buildCrumblingStones();
  freeze(crumbling.mesh);
  const abyss = buildAbyssLakeAndMist();
  freeze(abyss.group);
  const ruins = buildAncientRuins();
  const waterfall = buildWaterfallExit();
  freeze(waterfall.group);
  const particles = buildAtmosphereParticles();
  freeze(particles.group);

  // Merge 5 static Lambert meshes (cavern shell, trestle tracks, bridge, ruins static, sluice arch) into 1 draw call.
  const worldParts = [cavernMesh.geometry, minecarts.trackGeo, bridgeGeo, ruins.staticGeo, waterfall.archGeo];
  const staticWorldGeo = mergeGeometries(worldParts, false);
  for (const g of worldParts) g.dispose();
  const staticWorld = freeze(new T.Mesh(staticWorldGeo, cavernMesh.material));
  staticWorld.name = "hollows-static-world";

  group.add(
    plumbingMesh,
    waterTunnel.mesh,
    valves.mesh,
    staticWorld,
    crystals.mesh,
    godRays.mesh,
    minecarts.group,
    crumbling.mesh,
    abyss.group,
    ruins.group,
    waterfall.group,
    particles.group,
  );

  // Replace dynamic PointLights with zero-overhead self-lit spatial glow in the
  // shader so entering/exiting Hollows never triggers a global shader recompile!
  const uGlowTime = { value: 0 };
  const uGroupPos = { value: new T.Vector3() };
  const glowMats = new Set();
  group.traverse((o) => {
    if (!o.isMesh || !o.material || !o.material.isMeshLambertMaterial || glowMats.has(o.material)) return;
    glowMats.add(o.material);
    const m = o.material;
    m.customProgramCacheKey = () => "hollows-local-glow-v2";
    m.onBeforeCompile = (s) => {
      s.uniforms.uGlowTime = uGlowTime;
      s.uniforms.uGroupPos = uGroupPos;
      s.vertexShader =
        "uniform float uGlowTime;\nuniform vec3 uGroupPos;\nvarying vec3 vHollowsGlow;\n" +
        s.vertexShader.replace(
          "#include <worldpos_vertex>",
          `#include <worldpos_vertex>
          vec3 _hlp = vec3(0.0);
          #ifdef USE_INSTANCING
            _hlp = (modelMatrix * instanceMatrix * vec4(transformed, 1.0)).xyz - uGroupPos;
          #else
            _hlp = (modelMatrix * vec4(transformed, 1.0)).xyz - uGroupPos;
          #endif
          float _dv = length(_hlp - vec3(-8.0, 14.0, -76.0));
          float _da = length(_hlp - vec3(6.0, 12.0, -190.0));
          float _pv = pow(clamp(1.0 - _dv / 68.0, 0.0, 1.0), 1.5) * (0.48 + 0.12 * sin(uGlowTime * 1.4));
          float _pa = pow(clamp(1.0 - _da / 72.0, 0.0, 1.0), 1.5) * (0.52 + 0.10 * sin(uGlowTime * 1.8 + 1.1));
          vHollowsGlow = vec3(0.64, 0.37, 1.0) * _pv + vec3(0.16, 0.95, 1.0) * _pa + vec3(0.16, 0.13, 0.24);`,
        );
      s.fragmentShader =
        "varying vec3 vHollowsGlow;\n" +
        s.fragmentShader.replace(
          "#include <emissivemap_fragment>",
          "#include <emissivemap_fragment>\ntotalEmissiveRadiance += diffuseColor.rgb * vHollowsGlow;",
        );
    };
  });

  let timeOffset = 0;

  function update(d, t, dt, x, _y) {
    const sd = Number.isFinite(d) ? d : 0;
    const st = (Number.isFinite(t) ? t : 0) + timeOffset;
    const _dt = Number.isFinite(dt) ? clamp(dt, 0, 0.1) : 0;
    const sx = Number.isFinite(x) ? clamp(x, -6, 6) : 0;

    // Act I: swirling plumbing tunnel intensifies while rushing through 0..34
    const inPlumb = sd < 56;
    plumbingMesh.visible = inPlumb;
    waterTunnel.mesh.visible = inPlumb;
    valves.mesh.visible = inPlumb;
    const rush = smoothstep(-6, 8, sd) * (1 - smoothstep(28, 42, sd));
    if (inPlumb) {
      waterTunnel.uniforms.uTime.value = st;
      waterTunnel.uniforms.uRush.value = rush;
      waterTunnel.uniforms.uRiderX.value = sx;
      valves.update(st, rush);
    }

    // Act II: luminous crystal cathedral + volumetric god rays + minecarts
    minecarts.group.visible = sd > -10 && sd < 150;
    godRays.mesh.visible = sd > -10 && sd < 175;
    crystals.uniforms.uTime.value = st;
    crystals.uniforms.uTravel.value = sd;
    crystals.uniforms.uRiderX.value = sx;
    if (godRays.mesh.visible) godRays.uniforms.uTime.value = st;
    if (minecarts.group.visible) minecarts.update(sd, st);

    // Subtle organic breathing on self-lit cathedral & waterfall glow pools
    uGlowTime.value = st;
    uGroupPos.value.copy(group.position);

    // Act III: abyssal lake, mist, crumbling bridge edges & moving ancient ruins
    ruins.group.visible = sd > 22;
    abyss.lakeUniforms.uTime.value = st;
    abyss.mistUniforms.uTime.value = st;
    crumbling.update(sd, st);
    if (ruins.group.visible) ruins.update(sd, st);

    // Act IV: twin waterfalls, parting exit curtain & underwater exit portal
    waterfall.group.visible = sd > 58;
    if (waterfall.group.visible) waterfall.update(sd, st, sx);

    // Ambient particles across all acts
    particles.update(sd, st);

    // Keep unused dt referenced cleanly for lint hygiene
    void _dt;
  }

  function reset() {
    timeOffset = 0;
    update(0, 0, 0, 0, 0);
  }

  function dispose() {
    const geos = new Set(), mats = new Set(), texs = new Set();
    group.traverse((o) => {
      if (o.geometry) geos.add(o.geometry);
      if (o.material) {
        for (const m of (Array.isArray(o.material) ? o.material : [o.material])) {
          if (!m) continue;
          mats.add(m);
          for (const key of ["map", "normalMap", "roughnessMap", "metalnessMap", "emissiveMap", "alphaMap", "aoMap", "bumpMap", "envMap"]) {
            if (m[key]?.isTexture) texs.add(m[key]);
          }
        }
      }
    });
    for (const tx of texs) tx.dispose();
    for (const m of mats) m.dispose();
    for (const g of geos) g.dispose();
  }

  // Initialize cleanly at frame 0 so meshes have valid instance matrices immediately.
  reset();

  return { group, update, reset, dispose };
}
