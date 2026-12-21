import * as T from "three";
import {
  zone,
  blend,
  local,
  step as chapterStep,
  part,
  wide,
  fork,
  road,
  grade,
  bank,
  edge,
} from "./terrain.js";

// ---------------------------------------------------------------------------
// Powder Rush — Whale Lagoon Dolphin Pod
// Exports: createDolphins(scene) => { update(s, t, dt, x, menu), reset() }
//
// Coordinate contract (matches world.js / main.js / terrain.js):
//   Course point (d, lat, y) -> scene (road(d)-road(s)+lat, grade(d)-grade(s)+y, s-d)
//   Water surface height at (d, lat) is always bank(d, lat) above grade(d).
//   Player is at scene (x, bank(s, x) + h, 0), forward is -Z (increasing d).
//
// Mobile GPU budget: <= 6 draw calls, ~5k tris total, 0 textures,
//   0 external dependencies, 0 per-frame geometry or object allocations.
// ---------------------------------------------------------------------------

const POD_COUNT = 4;
const RING_COUNT = 16; // 8 takeoff/entry concentric rings + 8 V-wake ripples
const SPLASH_PER_DOLPHIN = 24; // 12 takeoff + 12 entry
const SPLASH_COUNT = POD_COUNT * SPLASH_PER_DOLPHIN;
const RAY_COUNT = 3;
const FISH_COUNT = 14;

const { sin, cos, abs, min, max, floor, pow, sqrt, atan2, PI } = Math;
const TAU = PI * 2;

const clamp = (v, lo, hi) => (v < lo ? lo : v > hi ? hi : v);
const lerp = (a, b, k) => a + (b - a) * k;
const smoothstep = (e0, e1, v) => {
  const k = clamp((v - e0) / (e1 - e0), 0, 1);
  return k * k * (3 - 2 * k);
};
const hash1 = (n) => {
  const x = sin(n * 127.1 + 311.7) * 43758.5453123;
  return x - floor(x);
};

// Pod personalities: distinct sizes, flank offsets, timing, and leap height.
// Menu layout puts Leader & Wingmate framing center (never blocking rider/logo).
const POD = [
  {
    // 0: Hero Leader — left foreground, bold graceful high leap
    scale: 1.24,
    side: -1,
    menuLat: -3.75,
    menuDist: 11.4,
    playLat: -4.4,
    playDist: 6.3,
    menuU0: 0.28, // hero Leader dead-center cresting apex at t=0
    playPhase: 0.0,
    cycleDur: 2.35,
    airFrac: 0.56,
    leapH: 2.75,
    bankBias: 0.36,
    rollSpin: 0.08,
    swimFreq: 7.4,
    colorVar: 0.0,
    speedBias: 1.0,
  },
  {
    // 1: Athletic Wingmate — right foreground, mirrors Leader tightly
    scale: 1.18,
    side: 1,
    menuLat: 3.9,
    menuDist: 13.0,
    playLat: 4.65,
    playDist: 7.8,
    menuU0: 0.14, // soaring upward out of a fresh takeoff ring at t=0
    playPhase: 0.14,
    cycleDur: 2.35,
    airFrac: 0.56,
    leapH: 2.55,
    bankBias: 0.4,
    rollSpin: -0.1,
    swimFreq: 7.8,
    colorVar: 0.35,
    speedBias: 0.96,
  },
  {
    // 2: Playful Scout / Calf — smaller, quicker tail, inner-outer left wake
    scale: 0.82,
    side: -1,
    menuLat: -4.95,
    menuDist: 16.0,
    playLat: -6.35,
    playDist: 14.5,
    menuU0: 0.08, // launching cleanly through takeoff crown at t=0
    playPhase: 0.29,
    cycleDur: 2.08,
    airFrac: 0.54,
    leapH: 2.1,
    bankBias: 0.48,
    rollSpin: 0.16,
    swimFreq: 9.2,
    colorVar: 0.72,
    speedBias: 1.04,
  },
  {
    // 3: Graceful Acrobat — outer right flank, banking dive with entry splash
    scale: 0.93,
    side: 1,
    menuLat: 5.25,
    menuDist: 17.8,
    playLat: 6.75,
    playDist: 13.7,
    menuU0: 0.58, // fresh entry plume & concentric foam ring at t=0
    playPhase: 0.46,
    cycleDur: 2.52,
    airFrac: 0.55,
    leapH: 2.85,
    bankBias: 0.54,
    rollSpin: 0.26,
    swimFreq: 7.1,
    colorVar: 1.0,
    speedBias: 0.93,
  },
];

// ---------------------------------------------------------------------------
// Geometry Helpers (merged non-indexed BufferGeometries, outward winding)
// ---------------------------------------------------------------------------

function pushTri(pos, wgt, a, b, c, wa, wb, wc) {
  pos.push(a[0], a[1], a[2], b[0], b[1], b[2], c[0], c[1], c[2]);
  wgt.push(
    wa[0],
    wa[1],
    wa[2],
    wa[3],
    wb[0],
    wb[1],
    wb[2],
    wb[3],
    wc[0],
    wc[1],
    wc[2],
    wc[3],
  );
}

function pushQuad(pos, wgt, a, b, c, d, wa, wb, wc, wd) {
  pushTri(pos, wgt, a, b, c, wa, wb, wc);
  pushTri(pos, wgt, a, c, d, wa, wc, wd);
}

// Ring ordering: stations from +Z (front) to -Z (back), angle 0->2pi around Z.
// Outward winding verified: (a, d, c, b).
function addLoft(pos, wgt, rings, weightFn) {
  for (let i = 0; i < rings.length - 1; i++) {
    const r0 = rings[i];
    const r1 = rings[i + 1];
    const n = r0.length;
    for (let j = 0; j < n; j++) {
      const k = (j + 1) % n;
      const a = r0[j],
        b = r0[k],
        c = r1[k],
        d = r1[j];
      pushQuad(
        pos,
        wgt,
        a,
        d,
        c,
        b,
        weightFn(a, i, j),
        weightFn(d, i + 1, j),
        weightFn(c, i + 1, k),
        weightFn(b, i, k),
      );
    }
  }
}

function finalizeGeom(pos, wgt) {
  const g = new T.BufferGeometry();
  g.setAttribute("position", new T.Float32BufferAttribute(pos, 3));
  g.setAttribute("aWeight", new T.Float32BufferAttribute(wgt, 4));
  g.computeVertexNormals();
  return g;
}

// ---------------------------------------------------------------------------
// 1. Sculpted Bottlenose Dolphin Geometry (local forward = +Z, up = +Y)
//    aWeight: x = spineFlex(0 nose..1 fluke), y = part(0 body, 1 dorsal, 2 pec, 3 fluke),
//             z = signedSide(-1..1), w = finTip(0 root..1 tip)
// ---------------------------------------------------------------------------
function buildDolphinGeometry() {
  const pos = [];
  const wgt = [];

  // Spine stations from bottlenose rostrum tip (+1.72) to tail stock end (-1.38).
  // Carefully sculpted melon bulb, deep chest, flat belly, and narrow tall peduncle.
  const stations = [
    // [z, yCenter, rx, ryUp, ryDown, pinchDorsal]
    [1.7, -0.055, 0.024, 0.018, 0.016, 0.0],
    [1.56, -0.058, 0.062, 0.044, 0.032, 0.0],
    [1.38, -0.045, 0.105, 0.072, 0.052, 0.0],
    [1.26, -0.012, 0.132, 0.128, 0.088, 0.02], // melon crease
    [1.14, 0.028, 0.186, 0.215, 0.145, 0.06], // bulbous melon front
    [0.98, 0.045, 0.232, 0.268, 0.195, 0.07], // eye/melon peak
    [0.74, 0.038, 0.278, 0.308, 0.252, 0.06], // blowhole / neck
    [0.42, 0.018, 0.306, 0.335, 0.292, 0.08], // deepest chest
    [0.1, 0.008, 0.29, 0.32, 0.276, 0.11], // dorsal root center
    [-0.22, 0.002, 0.242, 0.278, 0.238, 0.14], // waist taper
    [-0.54, 0.0, 0.18, 0.226, 0.192, 0.18], // athletic lower back
    [-0.84, 0.0, 0.118, 0.182, 0.155, 0.24], // peduncle compression
    [-1.12, 0.0, 0.074, 0.146, 0.126, 0.28], // tall narrow tail stock
    [-1.36, 0.0, 0.052, 0.098, 0.084, 0.22], // fluke junction
  ];

  const radial = 12;
  const bodyRings = stations.map(([z, yc, rx, ryU, ryD, pinch]) => {
    const ring = [];
    for (let j = 0; j < radial; j++) {
      const a = (j / radial) * TAU;
      const ca = cos(a);
      const sa = sin(a);
      const ry = sa >= 0 ? ryU : ryD;
      // Subtle dorsal ridge pinch & flattened chest belly for authentic silhouette.
      const ridge = sa > 0 ? 1 - pinch * pow(sa, 2.0) * 0.42 : 1.0;
      const bellyFlat = sa < 0 ? 1 - 0.14 * pow(-sa, 3.0) : 1.0;
      ring.push([ca * rx * ridge, yc + sa * ry * bellyFlat, z]);
    }
    return ring;
  });

  const bodyWeight = (p) => {
    const f = clamp((0.35 - p[2]) / 1.85, 0, 1);
    return [f * f, 0.0, p[0] >= 0 ? 1 : -1, 0.0];
  };

  addLoft(pos, wgt, bodyRings, bodyWeight);

  // Smooth rounded rostrum tip cap (+Z).
  const noseTip = [0, -0.056, 1.745];
  const wNose = [0, 0, 0, 0];
  for (let j = 0; j < radial; j++) {
    const k = (j + 1) % radial;
    pushTri(
      pos,
      wgt,
      noseTip,
      bodyRings[0][j],
      bodyRings[0][k],
      wNose,
      bodyWeight(bodyRings[0][j]),
      bodyWeight(bodyRings[0][k]),
    );
  }

  // Close tail base cap (-Z).
  const lastR = bodyRings[bodyRings.length - 1];
  const tailCap = [0, 0, -1.42];
  const wTailCap = [0.92, 0, 0, 0];
  for (let j = 0; j < radial; j++) {
    const k = (j + 1) % radial;
    pushTri(
      pos,
      wgt,
      tailCap,
      lastR[k],
      lastR[j],
      wTailCap,
      bodyWeight(lastR[k]),
      bodyWeight(lastR[j]),
    );
  }

  // --- Falcate Swept Dorsal Fin (closed airfoil loft) ---
  const dStations = [
    // [y, zLead, zTrail, halfThick]
    [0.24, 0.24, -0.34, 0.058],
    [0.39, 0.11, -0.32, 0.044],
    [0.54, -0.04, -0.34, 0.03],
    [0.67, -0.2, -0.38, 0.018],
    [0.75, -0.35, -0.44, 0.008],
  ];
  const dRings = dStations.map(([y, zL, zT, ht]) => {
    const zC = zL * 0.58 + zT * 0.42;
    return [
      [0, y, zL], // leading edge
      [ht, y, zC], // +X flank
      [0, y, zT], // trailing edge
      [-ht, y, zC], // -X flank
    ];
  });
  for (let i = 0; i < dRings.length - 1; i++) {
    const r0 = dRings[i];
    const r1 = dRings[i + 1];
    const t0 = i / (dRings.length - 1);
    const t1 = (i + 1) / (dRings.length - 1);
    for (let j = 0; j < 4; j++) {
      const k = (j + 1) % 4;
      const a = r0[j],
        b = r0[k],
        c = r1[k],
        d = r1[j];
      const f0 = clamp((0.35 - (a[2] + b[2]) * 0.5) / 1.85, 0, 1);
      const f1 = clamp((0.35 - (c[2] + d[2]) * 0.5) / 1.85, 0, 1);
      // Outward winding around +Y spine.
      pushQuad(
        pos,
        wgt,
        a,
        b,
        c,
        d,
        [f0 * f0, 1.0, 0, t0],
        [f0 * f0, 1.0, 0, t0],
        [f1 * f1, 1.0, 0, t1],
        [f1 * f1, 1.0, 0, t1],
      );
    }
  }
  const dTip = [0, 0.77, -0.44];
  const dLast = dRings[dRings.length - 1];
  for (let j = 0; j < 4; j++) {
    const k = (j + 1) % 4;
    pushTri(
      pos,
      wgt,
      dTip,
      dLast[j],
      dLast[k],
      [0.22, 1.0, 0, 1.0],
      [0.22, 1.0, 0, 0.92],
      [0.22, 1.0, 0, 0.92],
    );
  }

  // --- Swept Pectoral Flippers (both sides, closed curved airfoils) ---
  const pStations = [
    // [spanFrac, x, y, zLead, zTrail, halfThick]
    [0.0, 0.22, -0.11, 0.62, 0.25, 0.044],
    [0.28, 0.37, -0.19, 0.5, 0.16, 0.036],
    [0.58, 0.53, -0.27, 0.33, 0.04, 0.025],
    [0.84, 0.66, -0.34, 0.15, -0.07, 0.014],
    [1.0, 0.74, -0.39, 0.01, -0.12, 0.007],
  ];
  for (const side of [-1, 1]) {
    const rings = pStations.map(([, x, y, zL, zT, ht]) => {
      const zC = zL * 0.6 + zT * 0.4;
      const sx = side * x;
      const pts = [
        [sx, y, zL],
        [sx, y + ht, zC],
        [sx, y, zT],
        [sx, y - ht * 0.78, zC],
      ];
      return side > 0 ? pts : pts.reverse();
    });
    addLoft(pos, wgt, rings, (p, i) => [0, 2.0, side, pStations[i][0]]);
    const end = pStations[pStations.length - 1];
    const tip = [side * (end[1] + 0.035), end[2] - 0.02, -0.09];
    const last = rings[rings.length - 1];
    for (let j = 0; j < 4; j++) {
      const k = (j + 1) % 4;
      pushTri(
        pos,
        wgt,
        tip,
        last[k],
        last[j],
        [0, 2.0, side, 1.0],
        [0, 2.0, side, 0.92],
        [0, 2.0, side, 0.92],
      );
    }
  }

  // --- Broad Horizontal Tail Flukes with Central V-Notch ---
  const fStations = [
    // [spanFrac, x, zLead, zTrail, halfThick, dropY]
    [0.0, 0.0, -1.3, -1.56, 0.04, 0.0],
    [0.18, 0.12, -1.32, -1.59, 0.034, 0.008],
    [0.42, 0.28, -1.38, -1.61, 0.026, 0.012],
    [0.68, 0.45, -1.49, -1.66, 0.018, 0.004],
    [0.9, 0.59, -1.62, -1.72, 0.01, -0.012],
    [1.0, 0.66, -1.71, -1.76, 0.005, -0.024],
  ];
  for (const side of [-1, 1]) {
    const rings = fStations.map(([, x, zL, zT, ht, dy]) => {
      const zC = zL * 0.56 + zT * 0.44;
      const sx = side * x;
      const pts = [
        [sx, dy, zL],
        [sx, dy + ht, zC],
        [sx, dy, zT],
        [sx, dy - ht, zC],
      ];
      return side > 0 ? pts : pts.reverse();
    });
    addLoft(pos, wgt, rings, (p, i) => {
      const f = clamp((0.35 - p[2]) / 1.85, 0, 1.15);
      return [f * f, 3.0, side, fStations[i][0]];
    });
    const end = fStations[fStations.length - 1];
    const tip = [side * 0.69, end[5] - 0.008, -1.75];
    const last = rings[rings.length - 1];
    for (let j = 0; j < 4; j++) {
      const k = (j + 1) % 4;
      pushTri(
        pos,
        wgt,
        tip,
        last[k],
        last[j],
        [1.15, 3.0, side, 1.0],
        [1.1, 3.0, side, 0.94],
        [1.1, 3.0, side, 0.94],
      );
    }
  }

  return finalizeGeom(pos, wgt);
}

// ---------------------------------------------------------------------------
// 2. Submerged Eagle Ray Geometry (graceful gliding lagoon bonus)
// ---------------------------------------------------------------------------
function buildRayGeometry() {
  const pos = [];
  const wgt = [];
  const uN = 6;
  const vN = 3;
  const span = 1.65;

  function pt(side, u, v, top) {
    const x = side * u * span;
    const zLead = 0.68 * (1 - u * 0.72) - 0.52 * u * u;
    const zTrail = -0.68 * (1 - u * 0.55) - 0.16 * u;
    const z = lerp(zLead, zTrail, v);
    const body = Math.exp(-u * u * 12) * sin(v * PI);
    const thick =
      (top ? 0.09 : -0.04) * body +
      (top ? 0.025 : -0.015) * sin(v * PI) * (1 - u * 0.8);
    return [x, thick, z];
  }

  for (const side of [-1, 1]) {
    for (let i = 0; i < uN; i++) {
      const u0 = i / uN,
        u1 = (i + 1) / uN;
      for (let j = 0; j < vN; j++) {
        const v0 = j / vN,
          v1 = (j + 1) / vN;
        const t00 = pt(side, u0, v0, true),
          t10 = pt(side, u1, v0, true);
        const t11 = pt(side, u1, v1, true),
          t01 = pt(side, u0, v1, true);
        const w00 = [side * u0, 1 - v0, 0, u0],
          w10 = [side * u1, 1 - v0, 0, u1];
        const w11 = [side * u1, 1 - v1, 0, u1],
          w01 = [side * u0, 1 - v1, 0, u0];
        if (side > 0) {
          pushQuad(pos, wgt, t00, t10, t11, t01, w00, w10, w11, w01);
        } else {
          pushQuad(pos, wgt, t00, t01, t11, t10, w00, w01, w11, w10);
        }
      }
    }
  }
  // Slender whip tail (upward-facing +Y normal).
  const t0 = [-0.045, 0.02, -0.58],
    t1 = [0.045, 0.02, -0.58],
    t2 = [0.0, 0.0, -2.55];
  pushTri(pos, wgt, t0, t1, t2, [0, 0, 0.0, 0], [0, 0, 0.0, 0], [0, 0, 1.0, 1]);
  return finalizeGeom(pos, wgt);
}

// ---------------------------------------------------------------------------
// 3. Tiny Darting Flying Fish Geometry
// ---------------------------------------------------------------------------
function buildFishGeometry() {
  const pos = [];
  const wgt = [];
  const stations = [
    [0.34, 0.008, 0.012],
    [0.16, 0.046, 0.056],
    [-0.08, 0.042, 0.05],
    [-0.3, 0.018, 0.028],
    [-0.42, 0.008, 0.018],
  ];
  const rings = stations.map(([z, rx, ry]) => [
    [rx, 0, z],
    [0, ry, z],
    [-rx, 0, z],
    [0, -ry, z],
  ]);
  addLoft(pos, wgt, rings, (p) => [clamp((0.1 - p[2]) / 0.55, 0, 1), 0, 0, 0]);
  const tip = [0, 0, 0.4];
  for (let j = 0; j < 4; j++) {
    const k = (j + 1) % 4;
    pushTri(
      pos,
      wgt,
      tip,
      rings[0][j],
      rings[0][k],
      [0, 0, 0, 0],
      [0, 0, 0, 0],
      [0, 0, 0, 0],
    );
  }
  // Forked vertical tail fin + swept silver pectoral glide wings.
  pushTri(
    pos,
    wgt,
    [0, 0, -0.36],
    [0, 0.13, -0.56],
    [0, 0.0, -0.47],
    [1, 0, 0, 1],
    [1, 0, 0, 1],
    [1, 0, 0, 1],
  );
  pushTri(
    pos,
    wgt,
    [0, 0, -0.36],
    [0, 0.0, -0.47],
    [0, -0.14, -0.58],
    [1, 0, 0, 1],
    [1, 0, 0, 1],
    [1, 0, 0, 1],
  );
  for (const side of [-1, 1]) {
    const a = [side * 0.04, 0.01, 0.12];
    const b = [side * 0.34, 0.05, -0.06];
    const c = [side * 0.24, 0.01, -0.18];
    const d = [side * 0.04, 0.005, -0.02];
    const wa = [0, 1, side, 0],
      wb = [0, 1, side, 1],
      wc = [0, 1, side, 0.9],
      wd = [0, 1, side, 0];
    if (side > 0) pushQuad(pos, wgt, a, b, c, d, wa, wb, wc, wd);
    else pushQuad(pos, wgt, a, d, c, b, wa, wd, wc, wb);
  }
  return finalizeGeom(pos, wgt);
}

// ---------------------------------------------------------------------------
// 4. Sculpted Water Teardrop Splash Geometry
// ---------------------------------------------------------------------------
function buildDropGeometry() {
  const g = new T.OctahedronGeometry(0.11, 0);
  const p = g.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i),
      y = p.getY(i),
      z = p.getZ(i);
    // Elongate gently along velocity (+Z) into a sparkling droplet.
    const taper = z > 0 ? 0.72 : 1.08;
    p.setXYZ(i, x * taper, y * taper, z * (z > 0 ? 1.55 : 2.35));
  }
  g.computeVertexNormals();
  return g;
}

// ---------------------------------------------------------------------------
// Materials (Custom GLSL — Wet Clearcoat Highlights, Countershading, Foam)
// ---------------------------------------------------------------------------

function makeSharedUniforms() {
  return {
    uFogColor: { value: new T.Color(0x91e8ff) },
    uFogDensity: { value: 0.0066 },
    uSunDir: { value: new T.Vector3(-0.56, 0.77, 0.31).normalize() },
    uSunColor: { value: new T.Color(0xfff5e0) },
    uRimColor: { value: new T.Color(0xdaf9ff) },
    uTime: { value: 0 },
  };
}

function createDolphinMaterial(uniforms) {
  return new T.ShaderMaterial({
    uniforms,
    vertexShader: /* glsl */ `
      attribute vec4 aWeight; // x: spineFlex, y: part(0 body,1 dorsal,2 pec,3 fluke), z: side, w: finTip
      attribute vec4 aAnim;   // x: tailPhase, y: archFlex, z: wetness, w: colorVar
      varying vec3 vLocal;
      varying vec3 vNormalW;
      varying vec3 vViewPos;
      varying vec4 vAnim;
      varying vec2 vPartTip;
      varying float vFogDepth;

      void main() {
        vec3 p = position;
        vec3 n = normal;
        float flex = aWeight.x;
        float part = aWeight.y;
        float phase = aAnim.x;
        float arch = aAnim.y;

        // Anatomically believable dorsoventral spine wave (up-down, not side-to-side).
        float waveArg = phase - flex * 2.1;
        float beatAmp = 0.27;
        // Positive arch bows the mid-back UP while curling nose & tail gracefully DOWN.
        float archBody = arch * (0.15 - flex * 0.44);
        float dy = sin(waveArg) * beatAmp * flex + archBody;
        // Pitch flukes cleanly with the traveling spine slope.
        float dSlope = -2.1 * cos(waveArg) * beatAmp * flex * 0.65 - arch * 0.34;
        if (part > 2.5) {
          float flukeLag = sin(waveArg - 0.65) * 0.075 * aWeight.w;
          p.y += flukeLag;
        }
        p.y += dy;
        // Subtle head nod counter-balance + convex nose curl over leap apex.
        if (p.z > 0.35) {
          float frontF = clamp((p.z - 0.35) / 1.35, 0.0, 1.0);
          p.y -= sin(phase) * 0.036 * frontF * frontF + arch * 0.22 * frontF * frontF;
        }
        // Subtle dynamic pectoral trim when banking/leaping.
        if (part > 1.5 && part < 2.5) {
          p.y += sin(phase * 0.5) * 0.032 * aWeight.w;
        }
        // Keep normals accurate through vertical wave slope.
        n = normalize(vec3(n.x, n.y, n.z - dSlope * n.y * 0.85));

        vec4 wp = modelMatrix * instanceMatrix * vec4(p, 1.0);
        vec4 vp = viewMatrix * wp;
        vViewPos = -vp.xyz;
        vFogDepth = length(vViewPos);
        vNormalW = normalize(mat3(modelMatrix) * mat3(instanceMatrix) * n);
        vLocal = position;
        vAnim = aAnim;
        vPartTip = vec2(part, aWeight.w);
        gl_Position = projectionMatrix * vp;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform vec3 uFogColor;
      uniform float uFogDensity;
      uniform vec3 uSunDir;
      uniform vec3 uSunColor;
      uniform vec3 uRimColor;
      uniform float uTime;
      varying vec3 vLocal;
      varying vec3 vNormalW;
      varying vec3 vViewPos;
      varying vec4 vAnim;
      varying vec2 vPartTip;
      varying float vFogDepth;

      void main() {
        vec3 N = normalize(vNormalW);
        vec3 V = normalize(vViewPos);
        vec3 L = normalize(uSunDir);
        vec3 H = normalize(L + V);

        float ndl = max(dot(N, L), 0.0);
        float ndv = max(dot(N, V), 0.0);
        float ndh = max(dot(N, H), 0.0);
        float part = vPartTip.x;
        float finTip = vPartTip.y;
        float wetness = vAnim.z;
        float cVar = vAnim.w;

        // Expressive bottlenose countershading tailored to Whale Lagoon turquoise palette.
        vec3 dorsalBase = mix(vec3(0.009, 0.046, 0.18), vec3(0.025, 0.107, 0.295), cVar);
        vec3 flankBlue  = mix(vec3(0.28, 0.56, 0.70), vec3(0.36, 0.63, 0.74), cVar);
        vec3 bellyPearl = vec3(0.86, 0.94, 0.95);
        vec3 finEdge    = vec3(0.06, 0.19, 0.33);

        // Graceful sweeping flank cape boundary (higher near chest, swooping under eye).
        float capeCurve = 0.04 + 0.075 * sin(vLocal.z * 1.65 + 0.35) - 0.05 * smoothstep(0.6, 1.5, vLocal.z);
        float flankBand = smoothstep(capeCurve - 0.17, capeCurve + 0.08, vLocal.y);
        float bellyMask = 1. - smoothstep(capeCurve - 0.24, capeCurve - 0.06, vLocal.y);

        vec3 albedo = mix(flankBlue, dorsalBase, flankBand);
        albedo = mix(albedo, bellyPearl, bellyMask * smoothstep(-1.15, 0.9, vLocal.z + 0.35));

        // Subtle rostrum tip & fin edge darkening for crisp readable silhouette.
        if (part > 0.5) {
          albedo = mix(dorsalBase, finEdge, smoothstep(0.2, 0.98, finTip));
        } else {
          float snoutTip = smoothstep(1.38, 1.72, vLocal.z);
          albedo = mix(albedo, finEdge * 1.15, snoutTip * 0.45);
          // Delicate joyful smile line along both sides of the rostrum.
          float smileY = -0.058 + 0.04 * pow(max(0.0, 1.38 - vLocal.z) / 0.34, 2.0);
          float smile = (1.0 - smoothstep(0.005, 0.017, abs(vLocal.y - smileY)))
            * smoothstep(1.12, 1.24, vLocal.z)
            * (1.0 - smoothstep(1.62, 1.70, vLocal.z));
          albedo = mix(albedo, vec3(0.04, 0.10, 0.19), smile * 0.65);

          // Glossy dark expressive eye with crisp tiny highlight dot.
          vec3 eyePos = vec3(abs(vLocal.x), vLocal.y, vLocal.z);
          float dEye = length((eyePos - vec3(0.185, 0.018, 1.08)) * vec3(1.4, 1.0, 0.92));
          float eyeMask = 1.0 - smoothstep(0.022, 0.036, dEye);
          albedo = mix(albedo, vec3(0.015, 0.035, 0.065), eyeMask);
          float dGlint = length(eyePos - vec3(0.20, 0.032, 1.095));
          float eyeGlint = (1.0 - smoothstep(0.006, 0.015, dGlint)) * eyeMask;
          albedo = mix(albedo, vec3(1.0), eyeGlint * 0.9);

          // Subtle blowhole crescent hint atop melon.
          float dBlow = length((vLocal.xz - vec2(0.0, 0.72)) * vec2(1.0, 2.1));
          float blowMask = (1.0 - smoothstep(0.025, 0.048, dBlow)) * smoothstep(0.20, 0.30, vLocal.y);
          albedo = mix(albedo, vec3(0.03, 0.09, 0.16), blowMask * 0.7);
        }

        // Lighting: sunny sky top + vibrant turquoise lagoon bounce underneath!
        float hemi = N.y * 0.5 + 0.5;
        vec3 bounceCol = vec3(0.14, 0.78, 0.82); // sunlit lagoon water bounce
        vec3 skyCol    = vec3(0.66, 0.90, 1.00);
        vec3 ambient   = mix(bounceCol * 0.56, skyCol * 0.62, hemi);

        // Animated faint caustic shimmer dancing on underside from water below.
        float caus = pow(0.5 + 0.5 * sin(vLocal.z * 9.0 + uTime * 4.2 + sin(vLocal.x * 11.0 - uTime * 2.7)), 4.0);
        vec3 causticBounce = vec3(0.35, 0.96, 1.0) * caus * (1.0 - hemi) * 0.28;

        // Dual-lobe wet clearcoat specular highlights (crisp sun glint + wet sheen).
        float specTight = pow(ndh, 96.0) * (1.05 + 0.55 * wetness);
        float specBroad = pow(ndh, 18.0) * (0.28 + 0.18 * wetness);
        // Grazing Fresnel sky-aqua wet rim so silhouette pops brightly over sea.
        float fresnel = pow(max(0.0, 1.0 - ndv), 2.8) * (0.48 + 0.22 * wetness);
        // Backlit rim from behind/above.
        float backRim = pow(max(0.0, dot(V, -L)), 2.5) * (0.35 + 0.65 * (1.0 - ndv)) * 0.22;

        vec3 col = albedo * (ambient + uSunColor * ndl * 0.92) + causticBounce;
        col += uSunColor * (specTight * 0.95 + specBroad * 0.45);
        col += uRimColor * (fresnel * 0.28 + backRim);

        // Gentle atmospheric distance blend matching Whale Lagoon fog.
        float fogF = 1.0 - exp(-uFogDensity * uFogDensity * vFogDepth * vFogDepth);
        col = mix(col, uFogColor, clamp(fogF * 0.72, 0.0, 0.85));

        gl_FragColor = vec4(col, 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }
    `,
  });
}

// Translucent underwater silhouette / leap shadow drawn right over water surface.
function createShadowMaterial(uniforms) {
  return new T.ShaderMaterial({
    uniforms,
    transparent: true,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -2,
    vertexShader: /* glsl */ `
      attribute vec4 aInfo; // x: opacity, y: phase, z: depthBlur, w: isRay
      varying vec2 vUv;
      varying vec4 vInfo;
      varying float vFogDepth;
      void main() {
        vUv = uv;
        vInfo = aInfo;
        vec4 wp = modelMatrix * instanceMatrix * vec4(position, 1.0);
        vec4 vp = viewMatrix * wp;
        vFogDepth = length(vp.xyz);
        gl_Position = projectionMatrix * vp;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform vec3 uFogColor;
      uniform float uFogDensity;
      uniform float uTime;
      varying vec2 vUv;
      varying vec4 vInfo;
      varying float vFogDepth;
      void main() {
        vec2 p = vUv * 2.0 - 1.0; // y: +1 nose, -1 tail
        // Subtle swimming wiggle matching dolphin spine.
        float tailBend = max(0.0, -p.y) * sin(vInfo.y - max(0.0, -p.y) * 2.8) * 0.08;
        float px = p.x - tailBend;
        // Soft tapered dolphin silhouette + hint of pectoral & fluke spread.
        float bodyW = mix(0.26, 0.06, smoothstep(-0.15, 0.92, -p.y)) * smoothstep(1.0, 0.58, p.y);
        float pec = exp(-pow((p.y - 0.16) * 4.5, 2.0)) * 0.34;
        float fluke = exp(-pow((p.y + 0.80) * 6.0, 2.0)) * 0.28;
        float halfW = max(bodyW, max(pec, fluke));
        float blur = mix(0.11, 0.32, vInfo.z);
        float mask = (1.0 - smoothstep(halfW - blur * 0.4, halfW + blur, abs(px)))
          * smoothstep(-1.0, -0.78, p.y)
          * (1.0 - smoothstep(0.75, 0.98, p.y));

        // Delicate bright aqua caustic shimmer along shallow submerged back.
        float caus = 0.5 + 0.5 * sin(p.y * 12.0 + uTime * 3.8 + px * 7.0);
        vec3 col = mix(vec3(0.02, 0.22, 0.36), vec3(0.08, 0.55, 0.68), caus * 0.35);
        float fogF = 1.0 - exp(-uFogDensity * uFogDensity * vFogDepth * vFogDepth);
        float alpha = mask * vInfo.x * (1.0 - fogF * 0.85);
        if (alpha < 0.01) discard;
        gl_FragColor = vec4(col, alpha);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }
    `,
  });
}

// Expanding concentric takeoff/entry foam circles + dorsal V-wake ripples.
function createRingMaterial(uniforms) {
  return new T.ShaderMaterial({
    uniforms,
    transparent: true,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -3,
    vertexShader: /* glsl */ `
      attribute vec4 aRing; // x: progress(0..1), y: alpha, z: mode(0=ring, 1=wake), w: seed
      varying vec2 vUv;
      varying vec4 vRing;
      varying float vFogDepth;
      void main() {
        vUv = uv;
        vRing = aRing;
        vec4 wp = modelMatrix * instanceMatrix * vec4(position, 1.0);
        vec4 vp = viewMatrix * wp;
        vFogDepth = length(vp.xyz);
        gl_Position = projectionMatrix * vp;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform vec3 uFogColor;
      uniform float uFogDensity;
      uniform float uTime;
      varying vec2 vUv;
      varying vec4 vRing;
      varying float vFogDepth;
      void main() {
        vec2 p = vUv * 2.0 - 1.0;
        float r = length(p);
        float ang = atan(p.y, p.x);
        float prog = vRing.x;
        float baseAlpha = vRing.y;
        float mode = vRing.z;
        float seed = vRing.w;

        float alpha = 0.0;
        vec3 col = vec3(0.95, 1.0, 1.0);

        if (mode < 0.5) {
          // Expanding double concentric froth rings on takeoff / entry.
          float breakNoise = 0.78 + 0.22 * sin(ang * 7.0 + seed * 19.0 + prog * 3.0)
            + 0.14 * cos(ang * 13.0 - seed * 11.0);
          float rOut = mix(0.24, 0.90, prog);
          float wOut = mix(0.11, 0.055, prog);
          float ring1 = exp(-pow((r - rOut) / wOut, 2.0));

          float rIn = mix(0.08, 0.58, prog);
          float wIn = mix(0.09, 0.045, prog);
          float ring2 = exp(-pow((r - rIn) / wIn, 2.0)) * 0.72;

          // Bright bubbling core burst right at crossing instant.
          float core = (1.0 - smoothstep(0.0, mix(0.45, 0.18, prog), r)) * (1.0 - smoothstep(0.0, 0.36, prog));

          float fade = (1.0 - smoothstep(0.15, 1.0, prog)) * smoothstep(0.0, 0.04, prog + 0.04);
          col = mix(vec3(0.76, 0.98, 1.0), vec3(1.0), clamp(ring1 * 1.1 + core, 0.0, 1.0));
          alpha = (ring1 * breakNoise + ring2 + core * 0.85) * fade * baseAlpha;
        } else {
          // Elongated graceful V-wake chevron behind a skimming dolphin.
          float dy = p.y; // +1 ahead, -1 trailing
          float spread = mix(0.08, 0.72, clamp((0.8 - dy) * 0.56, 0.0, 1.0));
          float arm = exp(-pow((abs(p.x) - spread) / 0.12, 2.0));
          float trailFade = smoothstep(-1.0, -0.15, dy) * (1.0 - smoothstep(0.55, 0.95, dy));
          float sparkle = 0.78 + 0.22 * sin(dy * 14.0 - uTime * 7.0 + seed * 9.0);
          col = mix(vec3(0.68, 0.97, 1.0), vec3(1.0), arm * 0.8);
          alpha = arm * trailFade * sparkle * baseAlpha;
        }

        float fogF = 1.0 - exp(-uFogDensity * uFogDensity * vFogDepth * vFogDepth);
        alpha *= 1.0 - fogF * 0.78;
        if (alpha < 0.015) discard;
        gl_FragColor = vec4(col, clamp(alpha, 0.0, 0.95));
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }
    `,
  });
}

function createSplashMaterial(uniforms) {
  return new T.ShaderMaterial({
    uniforms,
    transparent: true,
    depthWrite: false,
    vertexShader: /* glsl */ `
      attribute vec2 aDrop; // x: alpha, y: foamMix
      varying vec2 vDrop;
      varying float vFogDepth;
      void main() {
        vDrop = aDrop;
        vec4 wp = modelMatrix * instanceMatrix * vec4(position, 1.0);
        vec4 vp = viewMatrix * wp;
        vFogDepth = length(vp.xyz);
        gl_Position = projectionMatrix * vp;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform vec3 uFogColor;
      uniform float uFogDensity;
      varying vec2 vDrop;
      varying float vFogDepth;
      void main() {
        vec3 col = mix(vec3(0.74, 0.97, 1.0), vec3(1.0), vDrop.y);
        float fogF = 1.0 - exp(-uFogDensity * uFogDensity * vFogDepth * vFogDepth);
        float a = vDrop.x * (1.0 - fogF * 0.8);
        if (a < 0.02) discard;
        gl_FragColor = vec4(col, a);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }
    `,
  });
}

// Translucent submerged spotted eagle ray sliding smoothly under shallow lagoon glass.
function createRayMaterial(uniforms) {
  return new T.ShaderMaterial({
    uniforms,
    transparent: true,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -1,
    vertexShader: /* glsl */ `
      attribute vec4 aWeight; // x: signedSpan, y: chord, z: tail, w: absSpan
      attribute vec2 aAnim;   // x: phase, y: opacity
      varying vec4 vWeight;
      varying vec2 vAnim;
      varying vec3 vLocal;
      varying float vFogDepth;
      void main() {
        vec3 p = position;
        float ph = aAnim.x;
        if (aWeight.z > 0.01) {
          p.x += sin(ph - aWeight.z * 3.8) * 0.24 * aWeight.z;
        } else {
          // Gentle gliding manta/eagle-ray wing wave.
          p.y += sin(ph - aWeight.w * 2.2 + aWeight.y * 0.9) * 0.045 * aWeight.w;
        }
        vec4 wp = modelMatrix * instanceMatrix * vec4(p, 1.0);
        vec4 vp = viewMatrix * wp;
        vFogDepth = length(vp.xyz);
        vWeight = aWeight;
        vAnim = aAnim;
        vLocal = position;
        gl_Position = projectionMatrix * vp;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uFogDensity;
      uniform float uTime;
      varying vec4 vWeight;
      varying vec2 vAnim;
      varying vec3 vLocal;
      varying float vFogDepth;
      void main() {
        vec2 cell = floor(vLocal.xz * 7.5);
        vec2 f = fract(vLocal.xz * 7.5) - 0.5;
        float r = fract(sin(dot(cell, vec2(12.98, 78.23))) * 43758.54);
        float spot = (1.0 - smoothstep(0.12, 0.26, length(f))) * step(0.56, r) * (1.0 - vWeight.z);
        float caus = 0.5 + 0.5 * sin(vLocal.z * 8.0 + uTime * 3.2 + vLocal.x * 6.0);
        vec3 base = vec3(0.03, 0.25, 0.42);
        vec3 col = mix(base, vec3(0.32, 0.88, 0.96), spot * 0.52 + caus * 0.14);
        float fogF = 1.0 - exp(-uFogDensity * uFogDensity * vFogDepth * vFogDepth);
        float a = vAnim.y * (1.0 - fogF * 0.84);
        if (a < 0.02) discard;
        gl_FragColor = vec4(col, a);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }
    `,
  });
}

function createFishMaterial(uniforms) {
  return new T.ShaderMaterial({
    uniforms,
    side: T.DoubleSide,
    vertexShader: /* glsl */ `
      attribute vec4 aWeight; // x: tailFlex, y: fin, z: side, w: tip
      attribute vec2 aAnim;   // x: phase, y: shimmer
      varying vec3 vNormalW;
      varying vec3 vViewPos;
      varying vec2 vAnim;
      varying float vFin;
      varying float vFogDepth;
      void main() {
        vec3 p = position;
        // Quick crisp lateral tail wiggle for fish!
        p.x += sin(aAnim.x - aWeight.x * 2.4) * 0.05 * aWeight.x;
        if (aWeight.y > 0.5) {
          p.y += sin(aAnim.x * 0.5) * 0.02 * aWeight.w;
        }
        vec4 wp = modelMatrix * instanceMatrix * vec4(p, 1.0);
        vec4 vp = viewMatrix * wp;
        vViewPos = -vp.xyz;
        vFogDepth = length(vViewPos);
        vNormalW = normalize(mat3(modelMatrix) * mat3(instanceMatrix) * normal);
        vAnim = aAnim;
        vFin = aWeight.y;
        gl_Position = projectionMatrix * vp;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform vec3 uFogColor;
      uniform float uFogDensity;
      uniform vec3 uSunDir;
      varying vec3 vNormalW;
      varying vec3 vViewPos;
      varying vec2 vAnim;
      varying float vFin;
      varying float vFogDepth;
      void main() {
        vec3 N = normalize(vNormalW);
        vec3 V = normalize(vViewPos);
        vec3 H = normalize(normalize(uSunDir) + V);
        float spec = pow(max(dot(N, H), 0.0), 42.0);
        float hemi = N.y * 0.5 + 0.5;
        vec3 bodyCol = mix(vec3(0.76, 0.96, 1.0), vec3(0.14, 0.68, 0.86), hemi);
        bodyCol = mix(bodyCol, vec3(0.95, 0.98, 1.0), vFin * 0.6);
        vec3 col = bodyCol * (0.72 + 0.42 * hemi) + vec3(1.0, 0.96, 0.82) * spec * (0.9 + 0.5 * vAnim.y);
        float fogF = 1.0 - exp(-uFogDensity * uFogDensity * vFogDepth * vFogDepth);
        col = mix(col, uFogColor, clamp(fogF * 0.72, 0.0, 0.85));
        gl_FragColor = vec4(col, 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }
    `,
  });
}

// ---------------------------------------------------------------------------
// Main Factory
// ---------------------------------------------------------------------------
export function createDolphins(scene) {
  const uniforms = makeSharedUniforms();

  // 1. Dolphins (merged sculptural body, dorsal, pectorals, flukes)
  const dolphinGeom = buildDolphinGeometry();
  const dolphinAnim = new Float32Array(POD_COUNT * 4);
  dolphinGeom.setAttribute(
    "aAnim",
    new T.InstancedBufferAttribute(dolphinAnim, 4),
  );
  const dolphins = new T.InstancedMesh(
    dolphinGeom,
    createDolphinMaterial(uniforms),
    POD_COUNT,
  );
  dolphins.frustumCulled = false;
  dolphins.castShadow = false;
  dolphins.receiveShadow = false;
  dolphins.count = 0;

  // 2. Underwater silhouettes / contact shadows drawn over opaque water surface
  const shadowGeom = new T.PlaneGeometry(1.65, 3.6);
  shadowGeom.rotateX(-PI / 2);
  const shadowInfo = new Float32Array(POD_COUNT * 4);
  shadowGeom.setAttribute(
    "aInfo",
    new T.InstancedBufferAttribute(shadowInfo, 4),
  );
  const shadows = new T.InstancedMesh(
    shadowGeom,
    createShadowMaterial(uniforms),
    POD_COUNT,
  );
  shadows.frustumCulled = false;
  shadows.renderOrder = 2;
  shadows.count = 0;

  // 3. Expanding takeoff/entry foam rings + surface V-wake ripples
  const ringGeom = new T.PlaneGeometry(1, 1);
  ringGeom.rotateX(-PI / 2);
  const ringAttr = new Float32Array(RING_COUNT * 4);
  ringGeom.setAttribute("aRing", new T.InstancedBufferAttribute(ringAttr, 4));
  const rings = new T.InstancedMesh(
    ringGeom,
    createRingMaterial(uniforms),
    RING_COUNT,
  );
  rings.frustumCulled = false;
  rings.renderOrder = 3;
  rings.count = 0;

  // 4. Ballistic takeoff/entry splash droplets
  const dropGeom = buildDropGeometry();
  const dropAttr = new Float32Array(SPLASH_COUNT * 2);
  dropGeom.setAttribute("aDrop", new T.InstancedBufferAttribute(dropAttr, 2));
  const splashes = new T.InstancedMesh(
    dropGeom,
    createSplashMaterial(uniforms),
    SPLASH_COUNT,
  );
  splashes.frustumCulled = false;
  splashes.renderOrder = 4;
  splashes.count = 0;

  // 5. Submerged lagoon eagle rays (open bowl / wide flats bonus)
  const rayGeom = buildRayGeometry();
  const rayAnim = new Float32Array(RAY_COUNT * 2);
  rayGeom.setAttribute("aAnim", new T.InstancedBufferAttribute(rayAnim, 2));
  const rays = new T.InstancedMesh(
    rayGeom,
    createRayMaterial(uniforms),
    RAY_COUNT,
  );
  rays.frustumCulled = false;
  rays.renderOrder = 1;
  rays.count = 0;

  // 6. Darting silver flying fish (playful bursts ahead in open lagoon)
  const fishGeom = buildFishGeometry();
  const fishAnim = new Float32Array(FISH_COUNT * 2);
  fishGeom.setAttribute("aAnim", new T.InstancedBufferAttribute(fishAnim, 2));
  const fish = new T.InstancedMesh(
    fishGeom,
    createFishMaterial(uniforms),
    FISH_COUNT,
  );
  fish.frustumCulled = false;
  fish.count = 0;

  const root = new T.Group();
  root.name = "dolphins";
  root.visible = false;
  root.add(rays, shadows, rings, dolphins, splashes, fish);
  scene.add(root);

  // Reusable temporaries (zero per-frame allocations)
  const _pos = new T.Vector3();
  const _dir = new T.Vector3();
  const _right = new T.Vector3();
  const _up = new T.Vector3();
  const _rot = new T.Matrix4();
  const _q = new T.Quaternion();
  const _qRoll = new T.Quaternion();
  const _scale = new T.Vector3();
  const _mat = new T.Matrix4();
  const _worldUp = new T.Vector3(0, 1, 0);
  const _fwdZ = new T.Vector3(0, 0, 1);

  // Per-dolphin smoothed lateral offsets & yield dive factor
  const smoothLat = new Float32Array(POD_COUNT);
  const smoothDive = new Float32Array(POD_COUNT);
  let hasState = false;
  let lastS = 0;
  let lastSpeed = 0;

  function setOrientedMatrix(
    mesh,
    idx,
    px,
    py,
    pz,
    dx,
    dy,
    dz,
    roll,
    sx,
    sy,
    sz,
  ) {
    _dir.set(dx, dy, dz);
    const len = _dir.length();
    if (len < 1e-4) _dir.set(0, 0, -1);
    else _dir.multiplyScalar(1 / len);

    _right.crossVectors(_worldUp, _dir);
    if (_right.lengthSq() < 1e-5) _right.set(1, 0, 0);
    else _right.normalize();
    _up.crossVectors(_dir, _right).normalize();

    _rot.makeBasis(_right, _up, _dir);
    _q.setFromRotationMatrix(_rot);
    if (abs(roll) > 1e-4) {
      _qRoll.setFromAxisAngle(_fwdZ, roll);
      _q.multiply(_qRoll);
    }
    _pos.set(px, py, pz);
    _scale.set(sx, sy, sz);
    _mat.compose(_pos, _q, _scale);
    mesh.setMatrixAt(idx, _mat);
  }

  function setFlatMatrix(mesh, idx, px, py, pz, yawAngle, sx, sz) {
    _q.setFromAxisAngle(_worldUp, yawAngle);
    _pos.set(px, py, pz);
    _scale.set(sx, 1, sz);
    _mat.compose(_pos, _q, _scale);
    mesh.setMatrixAt(idx, _mat);
  }

  // Distance-based whale exclusion factor: 0 = completely clear, 1 = whale breaching here!
  // World.js spawns breaching whales at step = 42 m (q=1, d=16) and step = 172 m (q=6, d=16).
  function whaleYieldAt(d) {
    if (part(d) === 1) return 0;
    const st = chapterStep(d);
    const near42 = 1 - smoothstep(14, 24, abs(st - 42));
    const near172 = 1 - smoothstep(14, 24, abs(st - 172));
    return part(d) === 0 ? near42 : near172;
  }

  // Select-moment excitement curve across Whale Lagoon's three 208 m chapters:
  //   0..208 (Approach): hero launch greet, fork escort, SURGE crest leap at 148 m!
  //   208..416 (Open Bowl): full 4-dolphin wide ocean ballet + rays & darting fish.
  //   416..624 (Finale): energetic fork flanks + finale SURGE launch + graceful exit dive.
  function momentActivity(d, menu) {
    if (menu) return 1.0;
    const loc = local(d);
    const st = chapterStep(d);
    const p = part(d);
    if (p === 1) return 1.0; // Open bowl: continuous hero show!
    if (loc < 32) return 1.0; // Immediate post-menu / entry escort
    const surgeBoost =
      smoothstep(130, 142, st) * (1 - smoothstep(152, 162, st));
    const forkBoost =
      smoothstep(60, 74, st) * (1 - smoothstep(126, 136, st)) * 0.85;
    const finaleBoost =
      p === 2
        ? smoothstep(596, 608, loc) * (1 - smoothstep(616, 624, loc)) * 0.7
        : 0.78;
    return clamp(max(0.76, surgeBoost, forkBoost, finaleBoost), 0, 1);
  }

  function reset() {
    hasState = false;
    lastS = 0;
    lastSpeed = 0;
    for (let i = 0; i < POD_COUNT; i++) {
      smoothLat[i] = POD[i].menuLat;
      smoothDive[i] = 0;
    }
    dolphins.count = 0;
    shadows.count = 0;
    rings.count = 0;
    splashes.count = 0;
    rays.count = 0;
    fish.count = 0;
    root.visible = false;
  }

  function emitSplashBurst(
    slotStart,
    originX,
    originY,
    originZ,
    age,
    dur,
    tall,
    seed,
  ) {
    if (age < 0 || age > dur) {
      for (let j = 0; j < SPLASH_PER_DOLPHIN / 2; j++) {
        const idx = slotStart + j;
        _mat.makeScale(0, 0, 0);
        splashes.setMatrixAt(idx, _mat);
        dropAttr[idx * 2] = 0;
        dropAttr[idx * 2 + 1] = 0;
      }
      return;
    }
    const u = age / dur;
    const n = SPLASH_PER_DOLPHIN / 2;
    const g = 14.2;
    for (let j = 0; j < n; j++) {
      const idx = slotStart + j;
      const r1 = hash1(seed * 13.7 + j * 4.3);
      const r2 = hash1(seed * 29.1 + j * 7.9);
      const ang = (j / n) * TAU + (r1 - 0.5) * 0.36;
      const radSpd = (1.6 + r2 * 2.9) * (tall ? 1.18 : 0.92);
      const vx = cos(ang) * radSpd;
      const vz = sin(ang) * radSpd * 0.85 + (tall ? 0.35 : -0.35);
      const vy0 = (tall ? 4.3 : 3.2) + r1 * (tall ? 3.2 : 2.1);

      const px = originX + vx * age;
      const py = originY + vy0 * age - 0.5 * g * age * age;
      const pz = originZ + vz * age;
      const vy = vy0 - g * age;

      const fade =
        (1 - smoothstep(0.55, 1.0, u)) * (py > originY - 0.35 ? 1 : 0);
      const sc = (0.65 + r2 * 0.85) * (1 - u * 0.55) * (fade > 0.01 ? 1 : 0);
      if (sc <= 0.01) {
        _mat.makeScale(0, 0, 0);
        splashes.setMatrixAt(idx, _mat);
        dropAttr[idx * 2] = 0;
      } else {
        setOrientedMatrix(
          splashes,
          idx,
          px,
          max(originY - 0.08, py),
          pz,
          vx,
          vy,
          vz,
          0,
          sc,
          sc,
          sc,
        );
        dropAttr[idx * 2] = fade * 0.9;
        dropAttr[idx * 2 + 1] = 0.45 + 0.55 * r1;
      }
    }
  }

  function update(s = 0, t = 0, dt = 0, x = 0, menu = false) {
    // Only render when Whale Lagoon (zone 2) is visible or transitioning in/out.
    const lagoonBlend = blend(s, 2);
    const inLagoon = zone(s) === 2;
    if (lagoonBlend < 0.005 && !(menu && inLagoon)) {
      root.visible = false;
      hasState = false;
      return;
    }
    root.visible = true;

    // Sync scene fog so dolphins blend seamlessly with atmosphere.
    if (scene && scene.fog) {
      uniforms.uFogColor.value.copy(scene.fog.color);
      uniforms.uFogDensity.value = scene.fog.density || 0.0066;
    }
    uniforms.uTime.value = t;

    const safeDt = clamp(dt || 0, 0, 0.08);
    const jumped = !hasState || abs(s - lastS) > 25;
    if (safeDt > 1e-4 && !jumped) {
      lastSpeed = lerp(
        lastSpeed,
        clamp((s - lastS) / safeDt, 0, 42),
        1 - Math.exp(-safeDt * 6),
      );
    } else if (jumped) {
      lastSpeed = menu ? 0 : 15;
    }
    const rs = road(s);
    const gs = grade(s);
    const effSpeed = menu ? 4.2 : lastSpeed; // subtle forward wake drift even on menu

    // Smooth entry/exit fade when transitioning between biomes (stay full at Lagoon menu start).
    const biomeVis =
      menu && inLagoon ? 1.0 : smoothstep(0.18, 0.72, lagoonBlend);

    let ringCursor = 0;
    let wakeCursor = 8;

    for (let i = 0; i < POD_COUNT; i++) {
      const cfg = POD[i];

      // Course distance ahead of player (always in foreground just ahead).
      // Swing in toward the wake on takeoff, then bank out at the surface.
      const cycleAngle =
        (t / cfg.cycleDur + (menu ? cfg.menuU0 : cfg.playPhase)) * TAU;
      const sweep = 0.24 - cycleAngle;
      const dBase = menu
        ? cfg.menuDist + 0.65 * sin(t * 0.6 + i * 1.4)
        : cfg.playDist + 1.3 * sin(t * 0.55 + i * 1.85);
      const d = s + dBase;
      const wHalf = edge(d);
      const fVal = fork(d);
      const wBowl = wide(d);
      const st = chapterStep(d);

      // Desired lateral offset: strictly offset to sides, never blocking center or fork islands.
      let targetLat;
      if (menu) {
        targetLat = cfg.menuLat + 0.35 * sin(t * 0.68 + i * 1.7);
      } else {
        // Wider playful carving sweeps inside the open ocean bowl!
        const bowlSpread = wBowl * (i < 2 ? 0.63 : 2.9);
        const weave = cfg.side * (1.48 + wBowl * 1.42) * cos(sweep);
        const raw = cfg.playLat + cfg.side * bowlSpread + weave;
        // Clear center corridor (|lat| >= 3.6) and keep wide outside fork tracks/islands (96m, 110m).
        const forkClear =
          fVal > 0.12
            ? lerp(
                3.6,
                6.75 + (i >= 2 ? 1.1 : 0.0),
                smoothstep(0.12, 0.45, fVal),
              )
            : 3.65;
        const maxLat = max(forkClear + 0.4, wHalf - 1.55);
        targetLat = cfg.side * clamp(abs(raw), forkClear, maxLat);

        // Gently push away if player steers close to this dolphin's lane.
        const distToPlayerX = targetLat - x;
        if (abs(distToPlayerX) < 2.95) {
          const pushSign = distToPlayerX >= 0 ? 1 : -1;
          // Prefer pushing outward toward the flank edge, never across the player's nose.
          const pushed = x + cfg.side * 3.15;
          if (abs(pushed) <= maxLat && abs(pushed) >= forkClear - 0.3) {
            targetLat = pushed;
          } else {
            targetLat =
              cfg.side * clamp(abs(x + pushSign * 3.15), forkClear, maxLat);
          }
        }
      }

      if (jumped) smoothLat[i] = targetLat;
      else
        smoothLat[i] = lerp(
          smoothLat[i],
          targetLat,
          1 - Math.exp(-safeDt * 4.2),
        );
      const lat = smoothLat[i];

      // Whale avoidance & select-moment depth control.
      const yieldFactor = menu ? 0.0 : whaleYieldAt(d);
      const act = momentActivity(d, menu);
      const targetDive = clamp(
        yieldFactor + (1 - biomeVis) * 1.2 + (1 - act) * 0.45,
        0,
        1,
      );
      if (jumped) smoothDive[i] = targetDive;
      else
        smoothDive[i] = lerp(
          smoothDive[i],
          targetDive,
          1 - Math.exp(-safeDt * 3.8),
        );
      const dive = smoothDive[i];

      // Water surface right beneath this dolphin (live bank() call!).
      const waterY = bank(d, lat);
      const waterAhead = bank(d + 1.0, lat);
      const waterSlope = atan2(waterAhead - waterY, 1.0);

      // Boost leap height slightly when cresting the Whale Lagoon SURGE wave (step ~ 148 m).
      const surgeWave = !menu ? 1 - smoothstep(4, 15, abs(st - 148)) : 0;

      // Analytic cycle phase u in [0, 1):
      //   [0, airFrac)   -> joyful leaping parabolic arc above water
      //   [airFrac, 1.0) -> sleek shallow surface cruise / underwater glide
      const cycleDur = cfg.cycleDur;
      const uOffset = menu ? cfg.menuU0 : cfg.playPhase;
      const rawU = (t / cycleDur + uOffset) % 1;
      const u = rawU < 0 ? rawU + 1 : rawU;
      const airF = cfg.airFrac;

      const peakH =
        (cfg.leapH + surgeWave * 1.25 + wBowl * 0.38) * (1 - dive * 0.92);
      const depthCruise = 0.56 + dive * 1.15;

      let relY;
      let vertVel;
      let archFlex;
      let wetness = 0.65;
      let roll = 0;

      if (u < airF) {
        // Parabolic airborne arc: crosses y=0 cleanly at u=0 (takeoff) and u=airF (entry).
        const q = u / airF; // 0..1 inside leap
        relY = 4.0 * peakH * q * (1.0 - q) - 0.14;
        vertVel = (4.0 * peakH * (1.0 - 2.0 * q)) / (airF * cycleDur);
        // Arch flex: proud convex bow near apex, tucked entry dive head-first.
        archFlex = sin(q * PI) * 0.62 - (q > 0.62 ? (q - 0.62) * 0.5 : 0.0);
        wetness = 1.0 - q * 0.3;
        // Expressive bank into the pod center + playful acrobat tilt at apex.
        const bankPeak = sin(q * PI);
        roll =
          cfg.side * (cfg.bankBias * bankPeak + cfg.rollSpin * sin(q * TAU));
      } else {
        // Smooth shallow porpoising glide / underwater return sweep.
        const q = (u - airF) / (1.0 - airF);
        relY = -sin(q * PI) * depthCruise - 0.14;
        vertVel = (-cos(q * PI) * depthCruise * PI) / ((1.0 - airF) * cycleDur);
        archFlex = -sin(q * PI) * 0.25;
        wetness = 0.5;
        roll = cfg.side * 0.12 * sin(q * PI);
      }

      // Dive completely underwater smoothly when yielding to whales or leaving Lagoon.
      const diveOffset = dive * 2.55;
      const localY = waterY + relY - diveOffset;

      // Scene position
      const px = road(d) - rs + lat;
      const py = grade(d) - gs + localY;
      const pz = s - d;

      // Tangent velocity vector for natural swimming pitch & slight lateral bank.
      const fwdSpd = menu ? 7.6 : max(9.5, effSpeed * 0.72 + 4.2);
      const latVel = menu
        ? 0.24 * cos(t * 0.68 + i * 1.7)
        : (targetLat - lat) * 1.6;
      const bankTurn = cfg.side * sin(sweep) * (menu ? 0.62 : 0.93);
      const dx =
        (road(d + 0.8) - road(d)) * (fwdSpd / 0.8) + latVel + fwdSpd * bankTurn;
      const dy = vertVel + waterSlope * fwdSpd * 0.45;
      const dz = -fwdSpd;

      // Subtle roll coupled to horizontal steering too (verified right-hand rule).
      roll += clamp(latVel * 0.08, -0.45, 0.45);

      const sc = cfg.scale;
      setOrientedMatrix(dolphins, i, px, py, pz, dx, dy, dz, roll, sc, sc, sc);

      const o4 = i * 4;
      dolphinAnim[o4] = t * cfg.swimFreq + i * 2.1;
      dolphinAnim[o4 + 1] = archFlex;
      dolphinAnim[o4 + 2] = wetness;
      dolphinAnim[o4 + 3] = cfg.colorVar;

      // Soft translucent underwater silhouette / leap contact shadow at bank(d, lat) + 0.045.
      // Remains faintly visible even when dolphin dives beneath whales, proving continuous pod presence!
      const heightAbove = max(0, localY - waterY);
      const depthBelow = max(0, waterY - localY);
      const shadowScale = sc * (1.0 + clamp(heightAbove * 0.14, 0, 0.55));
      const shadowAlpha =
        biomeVis *
        (localY >= waterY
          ? lerp(0.36, 0.11, clamp(heightAbove / 2.8, 0, 1))
          : lerp(0.42, 0.1, clamp(depthBelow / 2.5, 0, 1)));
      // PlaneGeometry.rotateX(-PI/2) puts local +V (nose) at -Z, so yaw = atan2(-dx, -dz).
      const yaw = atan2(-dx, -dz);
      setFlatMatrix(
        shadows,
        i,
        px,
        grade(d) - gs + waterY + 0.045,
        pz,
        yaw,
        shadowScale,
        shadowScale,
      );
      shadowInfo[o4] = shadowAlpha;
      shadowInfo[o4 + 1] = dolphinAnim[o4];
      shadowInfo[o4 + 2] = clamp((heightAbove + depthBelow * 0.65) / 2.6, 0, 1);
      shadowInfo[o4 + 3] = 0;

      // --- Exact Analytic Takeoff & Entry Foam Rings + Splash Plumes ---
      // Active only when the dolphin is actually breaching (not deep underwater yielding to whale).
      const splashActive = dive < 0.48 && biomeVis > 0.25;
      const takeAge = u * cycleDur;
      const entryAge = ((u - airF + 1.0) % 1.0) * cycleDur;
      const ringDur = 0.92;
      const splashDur = 0.72;
      const waterSceneY = grade(d) - gs + waterY + 0.055;
      const ringDrift = menu ? 1.85 : clamp(effSpeed * 0.34, 1.4, 7.5);
      const takeX = px - dx * 0.04 * takeAge;
      const takeZ = pz + ringDrift * takeAge;
      const entryX = px - dx * 0.04 * entryAge;
      const entryZ = pz + ringDrift * entryAge;

      // Takeoff foam circle (slot 0..3)
      {
        const idx = ringCursor++;
        if (splashActive && takeAge >= 0 && takeAge < ringDur) {
          const rp = takeAge / ringDur;
          const rSize = lerp(1.15, 4.1, smoothstep(0, 1, rp)) * sc;
          setFlatMatrix(rings, idx, takeX, waterSceneY, takeZ, 0, rSize, rSize);
          ringAttr[idx * 4] = rp;
          ringAttr[idx * 4 + 1] = 0.92 * biomeVis * (1 - dive * 1.6);
          ringAttr[idx * 4 + 2] = 0.0; // ring mode
          ringAttr[idx * 4 + 3] = i * 3.1 + 0.4;
        } else {
          _mat.makeScale(0, 0, 0);
          rings.setMatrixAt(idx, _mat);
          ringAttr[idx * 4 + 1] = 0;
        }
      }
      // Entry foam circle (slot 4..7)
      {
        const idx = ringCursor++;
        if (splashActive && entryAge >= 0 && entryAge < ringDur) {
          const rp = entryAge / ringDur;
          const rSize = lerp(1.25, 4.65, smoothstep(0, 1, rp)) * sc;
          setFlatMatrix(
            rings,
            idx,
            entryX,
            waterSceneY,
            entryZ,
            0,
            rSize,
            rSize,
          );
          ringAttr[idx * 4] = rp;
          ringAttr[idx * 4 + 1] = 0.98 * biomeVis * (1 - dive * 1.6);
          ringAttr[idx * 4 + 2] = 0.0;
          ringAttr[idx * 4 + 3] = i * 5.7 + 1.9;
        } else {
          _mat.makeScale(0, 0, 0);
          rings.setMatrixAt(idx, _mat);
          ringAttr[idx * 4 + 1] = 0;
        }
      }

      // Surface V-wake trailing behind shallow-skimming dolphin (slot 8..15).
      {
        const idx = wakeCursor++;
        const nearSurface = abs(localY - waterY) < 0.72 && dive < 0.65;
        if (nearSurface) {
          setFlatMatrix(
            rings,
            idx,
            px,
            waterSceneY - 0.005,
            pz + 1.45 * sc,
            yaw,
            2.2 * sc,
            3.6 * sc,
          );
          ringAttr[idx * 4] = 0.5;
          ringAttr[idx * 4 + 1] =
            (1 - abs(localY - waterY) / 0.72) * 0.55 * biomeVis;
          ringAttr[idx * 4 + 2] = 1.0; // wake mode
          ringAttr[idx * 4 + 3] = i * 2.3;
        } else {
          _mat.makeScale(0, 0, 0);
          rings.setMatrixAt(idx, _mat);
          ringAttr[idx * 4 + 1] = 0;
        }
      }

      // Timed ballistic splash droplets pinned concentrically to takeoff & entry rings.
      const sBase = i * SPLASH_PER_DOLPHIN;
      emitSplashBurst(
        sBase,
        takeX,
        waterSceneY,
        takeZ,
        splashActive ? takeAge : -1,
        splashDur * 0.9,
        false,
        i * 11 + 1,
      );
      emitSplashBurst(
        sBase + SPLASH_PER_DOLPHIN / 2,
        entryX,
        waterSceneY,
        entryZ,
        splashActive ? entryAge : -1,
        splashDur * 1.08,
        true,
        i * 17 + 7,
      );
    }

    // Clear unused wake slots.
    for (let k = wakeCursor; k < RING_COUNT; k++) {
      _mat.makeScale(0, 0, 0);
      rings.setMatrixAt(k, _mat);
      ringAttr[k * 4 + 1] = 0;
    }

    // --- Bonus Lagoon Spotted Eagle Rays (open bowl & calm wide flanks) ---
    let rCount = 0;
    if (!menu && biomeVis > 0.4) {
      const bowl = wide(s + 18);
      if (bowl > 0.15) {
        for (let r = 0; r < RAY_COUNT; r++) {
          const rd = s + 14 + r * 11 + 4 * sin(t * 0.35 + r * 2.2);
          const side = r % 2 === 0 ? 1 : -1;
          const rw = edge(rd);
          const rLat =
            side *
            clamp(8.2 + r * 1.45 + 1.4 * sin(t * 0.5 + r * 1.9), 6.5, rw - 2.2);
          const wy = bank(rd, rLat);
          const rpx = road(rd) - rs + rLat;
          const rpy = grade(rd) - gs + wy + 0.042;
          const rpz = s - rd;
          const rScale = 0.85 + r * 0.22;
          const rdx = 0.7 * cos(t * 0.5 + r * 1.9);
          setOrientedMatrix(
            rays,
            rCount,
            rpx,
            rpy,
            rpz,
            rdx,
            0,
            -1,
            0,
            rScale,
            1,
            rScale,
          );
          rayAnim[rCount * 2] = t * 2.6 + r * 1.8;
          rayAnim[rCount * 2 + 1] = 0.36 * bowl * biomeVis;
          rCount++;
        }
      }
    }

    // --- Bonus Darting Silver Flying Fish (joyful skims ahead of pod in open lagoon) ---
    let fCount = 0;
    if (!menu && biomeVis > 0.5 && wide(s + 16) > 0.25) {
      const schoolPhase = (t * 0.48) % 1;
      const side = floor(t * 0.48) % 2 === 0 ? 1 : -1;
      const baseD = s + 15.5;
      const baseW = edge(baseD);
      const baseLat = side * clamp(7.2, 5.2, baseW - 2.5);
      for (let j = 0; j < FISH_COUNT; j++) {
        const fu = (schoolPhase + j * 0.026) % 1;
        const arcOn = fu < 0.62;
        if (!arcOn) continue;
        const fq = fu / 0.62;
        const fLat = baseLat + side * (fq * 2.6 + (hash1(j * 3.7) - 0.5) * 1.4);
        const fd = baseD + (j % 5) * 0.85 - fq * 2.2;
        const wy = bank(fd, fLat);
        const fy =
          wy + 4 * (0.65 + 0.45 * hash1(j * 9.1)) * fq * (1 - fq) - 0.05;
        const fpx = road(fd) - rs + fLat;
        const fpy = grade(fd) - gs + fy;
        const fpz = s - fd;
        const fScale = 0.72 + 0.35 * hash1(j * 5.3);
        const fvy = 2.6 * (1 - 2 * fq);
        setOrientedMatrix(
          fish,
          fCount,
          fpx,
          fpy,
          fpz,
          side * 1.5,
          fvy,
          -4.5,
          side * -0.18,
          fScale,
          fScale,
          fScale,
        );
        fishAnim[fCount * 2] = t * 18.0 + j * 1.3;
        fishAnim[fCount * 2 + 1] = 0.5 + 0.5 * sin(t * 7.0 + j);
        fCount++;
      }
    }

    dolphins.count = POD_COUNT;
    dolphins.instanceMatrix.needsUpdate = true;
    dolphinGeom.attributes.aAnim.needsUpdate = true;

    shadows.count = POD_COUNT;
    shadows.instanceMatrix.needsUpdate = true;
    shadowGeom.attributes.aInfo.needsUpdate = true;

    rings.count = RING_COUNT;
    rings.instanceMatrix.needsUpdate = true;
    ringGeom.attributes.aRing.needsUpdate = true;

    splashes.count = SPLASH_COUNT;
    splashes.instanceMatrix.needsUpdate = true;
    dropGeom.attributes.aDrop.needsUpdate = true;

    rays.count = rCount;
    if (rCount > 0) {
      rays.instanceMatrix.needsUpdate = true;
      rayGeom.attributes.aAnim.needsUpdate = true;
    }

    fish.count = fCount;
    if (fCount > 0) {
      fish.instanceMatrix.needsUpdate = true;
      fishGeom.attributes.aAnim.needsUpdate = true;
    }

    hasState = true;
    lastS = s;
  }

  return { update, reset };
}
