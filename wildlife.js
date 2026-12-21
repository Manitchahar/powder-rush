import * as T from "three";
import { zone, road, grade, bank, edge } from "./terrain.js";

const MAX_BIRDS = 144;
const MAX_MANTAS = 18;
const MAX_BUTTERFLIES = 56;
const MAX_DRAGONFLIES = 32;
const MAX_MOTES = 184;

const { sin, cos, abs, min, max, floor, atan2, sqrt, PI } = Math;
const TAU = PI * 2;

const clamp = (v, lo, hi) => (v < lo ? lo : v > hi ? hi : v);
const smoothstep = (e0, e1, v) => {
  const k = clamp((v - e0) / (e1 - e0), 0, 1);
  return k * k * (3 - 2 * k);
};
const hash1 = (n) => {
  const x = sin(n * 127.1 + 311.7) * 43758.5453123;
  return x - floor(x);
};
const hash2 = (a, b) => hash1(a * 17.31 + b * 91.73 + 5.1);

function pushTri(pos, col, wgt, a, b, c, ca, cb, cc, wa, wb, wc) {
  pos.push(a[0], a[1], a[2], b[0], b[1], b[2], c[0], c[1], c[2]);
  col.push(
    ca.r,
    ca.g,
    ca.b,
    cb.r,
    cb.g,
    cb.b,
    cc.r,
    cc.g,
    cc.b,
  );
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

function pushQuad(pos, col, wgt, a, b, c, d, ca, cb, cc, cd, wa, wb, wc, wd) {
  pushTri(pos, col, wgt, a, b, c, ca, cb, cc, wa, wb, wc);
  pushTri(pos, col, wgt, a, c, d, ca, cc, cd, wa, wc, wd);
}

// Closed volumetric tube loft along Z for sleek sculpted silhouettes.
function addLoft(pos, col, wgt, rings, colorFn, weightFn) {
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
        col,
        wgt,
        a,
        d,
        c,
        b,
        colorFn(a, i, j),
        colorFn(d, i + 1, j),
        colorFn(c, i + 1, k),
        colorFn(b, i, k),
        weightFn(a, i, j),
        weightFn(d, i + 1, j),
        weightFn(c, i + 1, k),
        weightFn(b, i, k),
      );
    }
  }
}

function makeGeom(pos, col, wgt) {
  const g = new T.BufferGeometry();
  g.setAttribute("position", new T.Float32BufferAttribute(pos, 3));
  g.setAttribute("color", new T.Float32BufferAttribute(col, 3));
  g.setAttribute("aWeight", new T.Float32BufferAttribute(wgt, 4));
  g.computeVertexNormals();
  return g;
}

// ---------------------------------------------------------------------------
// 1. Sculpted Bird Geometry: crisp white plumage, black wingtips & tail band,
//    swept gull "M"-arch airfoil wings with closed volumetric cross-section.
//    Local forward = +Z.
// ---------------------------------------------------------------------------
function buildBirdGeometry() {
  const pos = [],
    col = [],
    wgt = [];
  const cWhite = new T.Color(0xf8fbff);
  const cPearl = new T.Color(0xe1ebf6);
  const cBelly = new T.Color(0xd2dfef);
  const cBlack = new T.Color(0x131924);
  const cTailTip = new T.Color(0x192230);
  const cBeak = new T.Color(0xf2a530);

  // Body loft from beak tip (+Z) to tail base (-Z).
  const bodyStations = [
    { z: 0.62, y: 0.03, rx: 0.012, ry: 0.012, c: cBeak },
    { z: 0.47, y: 0.04, rx: 0.042, ry: 0.04, c: cBeak },
    { z: 0.4, y: 0.06, rx: 0.072, ry: 0.068, c: cWhite },
    { z: 0.27, y: 0.055, rx: 0.095, ry: 0.088, c: cWhite },
    { z: 0.08, y: 0.02, rx: 0.132, ry: 0.105, c: cWhite },
    { z: -0.14, y: 0.01, rx: 0.098, ry: 0.075, c: cPearl },
    { z: -0.32, y: 0.015, rx: 0.056, ry: 0.036, c: cPearl },
  ];
  const segs = 8;
  const bodyRings = bodyStations.map((st) => {
    const ring = [];
    for (let j = 0; j < segs; j++) {
      const a = (j / segs) * TAU;
      ring.push([cos(a) * st.rx, st.y + sin(a) * st.ry, st.z]);
    }
    return ring;
  });
  addLoft(
    pos,
    col,
    wgt,
    bodyRings,
    (p, i) => {
      if (i <= 1) return cBeak;
      return p[1] < 0.01 ? cBelly : bodyStations[i].c;
    },
    (p) => [0, 0, 0, p[2] < -0.18 ? 0.3 : 0],
  );
  // Close beak tip & rear cap smoothly.
  const frontTip = [0, 0.03, 0.65];
  for (let j = 0; j < segs; j++) {
    const k = (j + 1) % segs;
    pushTri(
      pos,
      col,
      wgt,
      frontTip,
      bodyRings[0][j],
      bodyRings[0][k],
      cBeak,
      cBeak,
      cBeak,
      [0, 0, 0, 0],
      [0, 0, 0, 0],
      [0, 0, 0, 0],
    );
  }

  // Fanned notched tail with crisp dark tip band.
  const tL = [-0.24, 0.02, -0.68];
  const tLM = [-0.11, 0.03, -0.64];
  const tMid = [0, 0.035, -0.57];
  const tRM = [0.11, 0.03, -0.64];
  const tR = [0.24, 0.02, -0.68];
  const rL = [-0.06, 0.02, -0.28];
  const rM = [0, 0.03, -0.28];
  const rR = [0.06, 0.02, -0.28];
  const rLb = [-0.06, -0.005, -0.28];
  const rMb = [0, 0.0, -0.28];
  const rRb = [0.06, -0.005, -0.28];
  const tLb = [-0.24, 0.005, -0.68];
  const tLMb = [-0.11, 0.015, -0.64];
  const tMidb = [0, 0.02, -0.57];
  const tRMb = [0.11, 0.015, -0.64];
  const tRb = [0.24, 0.005, -0.68];

  const wtRoot = [0, 0, 0, 0.25];
  const wtTip = [0, 0, 0, 1.0];
  // Top tail fan
  pushQuad(pos, col, wgt, rL, rM, tLM, tL, cPearl, cPearl, cTailTip, cTailTip, wtRoot, wtRoot, wtTip, wtTip);
  pushTri(pos, col, wgt, rM, tMid, tLM, cPearl, cTailTip, cTailTip, wtRoot, wtTip, wtTip);
  pushTri(pos, col, wgt, rM, tRM, tMid, cPearl, cTailTip, cTailTip, wtRoot, wtTip, wtTip);
  pushQuad(pos, col, wgt, rM, rR, tR, tRM, cPearl, cPearl, cTailTip, cTailTip, wtRoot, wtRoot, wtTip, wtTip);
  // Bottom tail fan
  pushQuad(pos, col, wgt, rLb, tLb, tLMb, rMb, cBelly, cTailTip, cTailTip, cBelly, wtRoot, wtTip, wtTip, wtRoot);
  pushTri(pos, col, wgt, rMb, tLMb, tMidb, cBelly, cTailTip, cTailTip, wtRoot, wtTip, wtTip);
  pushTri(pos, col, wgt, rMb, tMidb, tRMb, cBelly, cTailTip, cTailTip, wtRoot, wtTip, wtTip);
  pushQuad(pos, col, wgt, rMb, tRMb, tRb, rRb, cBelly, cTailTip, cTailTip, cBelly, wtRoot, wtTip, wtTip, wtRoot);

  // Swept gull wings (both sides) — closed 6-point airfoil cross-section.
  const wingStations = [
    { x: 0.08, zL: 0.2, zT: -0.22, y: 0.04, h: 0.046 },
    { x: 0.3, zL: 0.24, zT: -0.19, y: 0.085, h: 0.036 },
    { x: 0.56, zL: 0.28, zT: -0.11, y: 0.125, h: 0.028 },
    { x: 0.78, zL: 0.17, zT: -0.16, y: 0.072, h: 0.02 },
    { x: 0.98, zL: 0.01, zT: -0.24, y: 0.008, h: 0.013 },
    { x: 1.18, zL: -0.19, zT: -0.32, y: -0.045, h: 0.006 },
  ];

  for (const side of [-1, 1]) {
    const rings = wingStations.map((st) => {
      const zC = st.zL * 0.62 + st.zT * 0.38;
      const sx = side * st.x;
      // Ordered consistently around the cross-section.
      const pts = [
        [sx, st.y, st.zL], // 0 leading edge
        [sx, st.y + st.h, zC], // 1 upper crest
        [sx, st.y + st.h * 0.35, st.zT * 0.6 + zC * 0.4], // 2 upper rear
        [sx, st.y, st.zT], // 3 trailing edge
        [sx, st.y - st.h * 0.28, st.zT * 0.5 + zC * 0.5], // 4 lower rear
        [sx, st.y - st.h * 0.58, zC], // 5 lower belly
      ];
      return side > 0 ? pts : pts.reverse();
    });
    addLoft(
      pos,
      col,
      wgt,
      rings,
      (p, i) => {
        const ax = abs(p[0]);
        const isBlackTip =
          i >= 4 || (i === 3 && p[2] < -0.02) || ax > 0.84;
        if (isBlackTip) return cBlack;
        if (i === 3) return p[1] > wingStations[i].y ? cPearl : cBelly;
        return p[1] >= wingStations[i].y ? cWhite : cPearl;
      },
      (p, i) => {
        const st = wingStations[i];
        const span = clamp((abs(p[0]) - 0.08) / 1.1, 0, 1);
        const outer = smoothstep(0.32, 1.0, span);
        const trail = clamp((st.zL - p[2]) / max(0.01, st.zL - st.zT), 0, 1);
        return [side * span, outer, trail, 0];
      },
    );
    // Cap wingtip cleanly
    const last = rings[rings.length - 1];
    const stEnd = wingStations[wingStations.length - 1];
    const tip = [
      side * 1.24,
      stEnd.y - 0.02,
      (stEnd.zL + stEnd.zT) * 0.5 - 0.03,
    ];
    for (let j = 0; j < last.length; j++) {
      const k = (j + 1) % last.length;
      pushTri(
        pos,
        col,
        wgt,
        tip,
        last[k],
        last[j],
        cBlack,
        cBlack,
        cBlack,
        [side, 1, 0.5, 0],
        [side, 1, 0.5, 0],
        [side, 1, 0.5, 0],
      );
    }
  }

  return makeGeom(pos, col, wgt);
}

// ---------------------------------------------------------------------------
// 2. Sculpted Sky Manta Geometry: broad crescent pectoral wings, raised torso,
//    cephalic horn lobes flanking the front mouth, long flowing ribbon tail.
//    Local forward = +Z.
// ---------------------------------------------------------------------------
function buildMantaGeometry() {
  const pos = [],
    col = [],
    wgt = [];
  const cDummy = new T.Color(0xffffff);

  // Build symmetric wing surface via spanwise grid (u in [0, 1] per side, v in [0, 1] front->back).
  const uN = 10;
  const vN = 5;
  const halfSpan = 2.65;

  function wingPoint(side, u, v, isTop) {
    const x = side * u * halfSpan;
    // Graceful swept diamond-crescent leading edge & scalloped trailing edge.
    const zLead =
      1.18 * (1 - u * 0.34) -
      1.68 * Math.pow(u, 1.85) +
      0.16 * sin(u * PI);
    const zTrail =
      -1.28 * (1 - u * 0.45) -
      0.26 * Math.pow(u, 1.2) +
      0.28 * sin(u * PI * 1.12);
    const z = zLead + (zTrail - zLead) * v;

    // Thick muscular torso tapering smoothly into graceful swept thin wings.
    const bodyBump = Math.exp(-u * u * 16.0) * sin(clamp(v, 0, 1) * PI);
    const wingCam = Math.sin(clamp(v, 0, 1) * PI) * (1 - u * 0.85);
    const archY = 0.08 * sin(u * PI * 0.9) - 0.14 * Math.pow(u, 2.2);
    const thickness =
      (isTop ? 0.34 : -0.18) * bodyBump +
      (isTop ? 0.075 : -0.045) * wingCam;
    const y = archY + thickness;
    return [x, y, z];
  }

  function wingWeight(side, u, v) {
    const edgeRim = max(
      smoothstep(0.68, 1.0, u),
      max(smoothstep(0.84, 1.0, v), 1 - smoothstep(0.0, 0.18, v)),
    );
    return [side * u, 1 - v, 0, edgeRim];
  }

  for (const side of [-1, 1]) {
    for (let i = 0; i < uN; i++) {
      const u0 = i / uN;
      const u1 = (i + 1) / uN;
      for (let j = 0; j < vN; j++) {
        const v0 = j / vN;
        const v1 = (j + 1) / vN;
        const t00 = wingPoint(side, u0, v0, true);
        const t10 = wingPoint(side, u1, v0, true);
        const t11 = wingPoint(side, u1, v1, true);
        const t01 = wingPoint(side, u0, v1, true);
        const b00 = wingPoint(side, u0, v0, false);
        const b10 = wingPoint(side, u1, v0, false);
        const b11 = wingPoint(side, u1, v1, false);
        const b01 = wingPoint(side, u0, v1, false);
        const w00 = wingWeight(side, u0, v0);
        const w10 = wingWeight(side, u1, v0);
        const w11 = wingWeight(side, u1, v1);
        const w01 = wingWeight(side, u0, v1);

        if (side > 0) {
          pushQuad(pos, col, wgt, t00, t10, t11, t01, cDummy, cDummy, cDummy, cDummy, w00, w10, w11, w01);
          pushQuad(pos, col, wgt, b00, b01, b11, b10, cDummy, cDummy, cDummy, cDummy, w00, w01, w11, w10);
        } else {
          pushQuad(pos, col, wgt, t00, t01, t11, t10, cDummy, cDummy, cDummy, cDummy, w00, w01, w11, w10);
          pushQuad(pos, col, wgt, b00, b10, b11, b01, cDummy, cDummy, cDummy, cDummy, w00, w10, w11, w01);
        }
      }
    }
    // Iconic forward cephalic horn lobes flanking the mouth.
    const hBase0 = [side * 0.25, 0.05, 1.08];
    const hBase1 = [side * 0.56, 0.03, 0.96];
    const hBase2 = [side * 0.38, -0.06, 1.0];
    const hTip = [side * 0.42, 0.02, 1.66];
    const wB = [side * 0.14, 1.0, 0, 0.6];
    const wT = [side * 0.16, 1.15, 0, 1.0];
    if (side > 0) {
      pushTri(pos, col, wgt, hBase0, hTip, hBase1, cDummy, cDummy, cDummy, wB, wT, wB);
      pushTri(pos, col, wgt, hBase1, hTip, hBase2, cDummy, cDummy, cDummy, wB, wT, wB);
      pushTri(pos, col, wgt, hBase2, hTip, hBase0, cDummy, cDummy, cDummy, wB, wT, wB);
    } else {
      pushTri(pos, col, wgt, hBase0, hBase1, hTip, cDummy, cDummy, cDummy, wB, wB, wT);
      pushTri(pos, col, wgt, hBase1, hBase2, hTip, cDummy, cDummy, cDummy, wB, wB, wT);
      pushTri(pos, col, wgt, hBase2, hBase0, hTip, cDummy, cDummy, cDummy, wB, wB, wT);
    }
  }

  // Long sinuous whip tail (-Z).
  const tailSegs = 12;
  const tailLen = 4.6;
  const tRings = [];
  for (let i = 0; i <= tailSegs; i++) {
    const f = i / tailSegs;
    const z = -1.05 - f * tailLen;
    const rx = 0.13 * Math.pow(1 - f, 1.45) + 0.008;
    const ry = 0.11 * Math.pow(1 - f, 1.35) + 0.012;
    const ring = [
      [0, ry, z],
      [-rx, 0, z],
      [0, -ry * 0.8, z],
      [rx, 0, z],
    ];
    tRings.push(ring);
  }
  addLoft(
    pos,
    col,
    wgt,
    tRings,
    () => cDummy,
    (p, i) => {
      const f = i / tailSegs;
      return [0, 0, f, 0.45 + 0.55 * f];
    },
  );

  // Dorsal tail fin crest near base for iconic profile.
  const f0 = [0, 0.12, -1.05],
    f1 = [0, 0.34, -1.35],
    f2 = [0, 0.07, -1.62];
  pushTri(pos, col, wgt, f0, f1, f2, cDummy, cDummy, cDummy, [0, 0, 0.02, 0.6], [0, 0, 0.08, 1.0], [0, 0, 0.14, 0.55]);
  pushTri(pos, col, wgt, f0, f2, f1, cDummy, cDummy, cDummy, [0, 0, 0.02, 0.6], [0, 0, 0.14, 0.55], [0, 0, 0.08, 1.0]);

  return makeGeom(pos, col, wgt);
}

// ---------------------------------------------------------------------------
// 3. Glowcap Butterfly Geometry (twin sculpted scalloped wings + slender body)
// ---------------------------------------------------------------------------
function buildButterflyGeometry() {
  const pos = [],
    col = [],
    wgt = [];
  const cBody = new T.Color(0x1b1530);
  const cWing = new T.Color(0xffffff);

  // Slender thorax/abdomen diamond tube
  const b0 = [0, 0, 0.28];
  const b1 = [0, 0, -0.34];
  const mR = [0.04, 0.025, 0.02];
  const mL = [-0.04, 0.025, 0.02];
  const mD = [0, -0.035, 0.02];
  const w0 = [0, 0, 0, 0];
  pushTri(pos, col, wgt, b0, mR, mD, cBody, cBody, cBody, w0, w0, w0);
  pushTri(pos, col, wgt, b0, mD, mL, cBody, cBody, cBody, w0, w0, w0);
  pushTri(pos, col, wgt, b1, mD, mR, cBody, cBody, cBody, w0, w0, w0);
  pushTri(pos, col, wgt, b1, mL, mD, cBody, cBody, cBody, w0, w0, w0);

  for (const side of [-1, 1]) {
    // Upper broad sweeping forewing
    const fRoot = [side * 0.03, 0.02, 0.12];
    const fRootB = [side * 0.03, 0.015, -0.06];
    const fLead = [side * 0.42, 0.07, 0.38];
    const fTip = [side * 0.62, 0.05, 0.16];
    const fOut = [side * 0.46, 0.02, -0.08];
    pushTri(pos, col, wgt, fRoot, fLead, fTip, cWing, cWing, cWing, [side * 0.05, 0.1, 0, 0], [side * 0.68, 0.85, 0, 0.6], [side * 1.0, 1.0, 0, 1.0]);
    pushTri(pos, col, wgt, fRoot, fTip, fOut, cWing, cWing, cWing, [side * 0.05, 0.1, 0, 0], [side * 1.0, 1.0, 0, 1.0], [side * 0.74, 0.55, 0, 0.8]);
    pushTri(pos, col, wgt, fRoot, fOut, fRootB, cWing, cWing, cWing, [side * 0.05, 0.1, 0, 0], [side * 0.74, 0.55, 0, 0.8], [side * 0.05, 0.0, 0, 0]);

    // Lower scalloped hindwing with delicate swallowtail notch
    const hRoot = [side * 0.03, 0.01, -0.04];
    const hRootB = [side * 0.02, 0.0, -0.22];
    const hOut = [side * 0.44, 0.0, -0.14];
    const hTail = [side * 0.31, -0.02, -0.44];
    const hMid = [side * 0.15, -0.01, -0.34];
    pushTri(pos, col, wgt, hRoot, hOut, hTail, cWing, cWing, cWing, [side * 0.05, 0.0, 1, 0], [side * 0.72, 0.65, 1, 0.8], [side * 0.55, 0.95, 1, 1.0]);
    pushTri(pos, col, wgt, hRoot, hTail, hMid, cWing, cWing, cWing, [side * 0.05, 0.0, 1, 0], [side * 0.55, 0.95, 1, 1.0], [side * 0.28, 0.6, 1, 0.7]);
    pushTri(pos, col, wgt, hRoot, hMid, hRootB, cWing, cWing, cWing, [side * 0.05, 0.0, 1, 0], [side * 0.28, 0.6, 1, 0.7], [side * 0.04, 0.0, 1, 0]);
  }
  return makeGeom(pos, col, wgt);
}

// ---------------------------------------------------------------------------
// 4. Glowcap Dragonfly Geometry (long segmented tail + 4 offset swept wings)
// ---------------------------------------------------------------------------
function buildDragonflyGeometry() {
  const pos = [],
    col = [],
    wgt = [];
  const cBody = new T.Color(0xffffff);
  const cWing = new T.Color(0xd8fbff);

  // Sleek head -> thorax -> long segmented tail along -Z
  const stations = [
    { z: 0.42, rx: 0.055, ry: 0.05 },
    { z: 0.28, rx: 0.048, ry: 0.045 },
    { z: 0.12, rx: 0.068, ry: 0.062 },
    { z: -0.08, rx: 0.045, ry: 0.04 },
    { z: -0.45, rx: 0.028, ry: 0.026 },
    { z: -0.92, rx: 0.018, ry: 0.018 },
  ];
  const rings = stations.map((st) => [
    [0, st.ry, st.z],
    [-st.rx, 0, st.z],
    [0, -st.ry, st.z],
    [st.rx, 0, st.z],
  ]);
  addLoft(
    pos,
    col,
    wgt,
    rings,
    () => cBody,
    (p, i) => [0, 0, 0, i >= 3 ? (i - 2) / 3 : 0],
  );
  // Head cap
  const hTip = [0, 0, 0.49];
  for (let j = 0; j < 4; j++) {
    const k = (j + 1) % 4;
    pushTri(pos, col, wgt, hTip, rings[0][k], rings[0][j], cBody, cBody, cBody, [0, 0, 0, 0], [0, 0, 0, 0], [0, 0, 0, 0]);
  }

  // Four narrow translucent wings (fore pair: z=0.14, hind pair: z=-0.02)
  for (const side of [-1, 1]) {
    for (const pair of [0, 1]) {
      const zRoot = pair === 0 ? 0.15 : 0.0;
      const span = pair === 0 ? 0.82 : 0.72;
      const sweep = pair === 0 ? 0.14 : -0.06;
      const width = pair === 0 ? 0.11 : 0.095;
      const r0 = [side * 0.05, 0.035, zRoot + width * 0.5];
      const r1 = [side * 0.05, 0.035, zRoot - width * 0.5];
      const t0 = [side * span, 0.06, zRoot + sweep + width * 0.34];
      const t1 = [side * span, 0.06, zRoot + sweep - width * 0.42];
      const wR = [side * 0.06, 0.1, pair + 1, 0.0];
      const wT = [side * 1.0, 1.0, pair + 1, 1.0];
      pushQuad(pos, col, wgt, r0, t0, t1, r1, cWing, cWing, cWing, cWing, wR, wT, wT, wR);
    }
  }
  return makeGeom(pos, col, wgt);
}

// ---------------------------------------------------------------------------
// Custom Shader Materials (fog-matched linear space + crisp silhouettes)
// ---------------------------------------------------------------------------
function makeFogUniforms() {
  return {
    uFogColor: { value: new T.Color(0xc5e7ff) },
    uFogDensity: { value: 0.0066 },
    uSunColor: { value: new T.Color(0xfff2da) },
    uSkyColor: { value: new T.Color(0xdbeeff) },
    uTime: { value: 0 },
  };
}

function createBirdMaterial(uniforms) {
  return new T.ShaderMaterial({
    uniforms,
    vertexColors: true,
    vertexShader: /* glsl */ `
      attribute vec4 aWeight; // x: signed span, y: outer bend, z: trail, w: tail
      attribute vec4 aAnim;   // x: phase, y: flapAmp, z: dihedral, w: warmth
      varying vec3 vColor;
      varying vec3 vNormalW;
      varying vec3 vViewPos;
      varying float vFogDepth;
      varying float vWarmth;
      varying float vTip;
      void main() {
        vec3 p = position;
        float sSpan = aWeight.x;
        float aSpan = abs(sSpan);
        float side = sSpan >= 0.0 ? 1.0 : -1.0;
        float phase = aAnim.x;
        float amp = aAnim.y;
        float dih = aAnim.z;

        vec3 n = normal;
        if (aSpan > 0.001) {
          float pivot = side * 0.08;
          float dx = p.x - pivot;
          // Two-segment articulated wingbeat with outer primary feather lag.
          float ang1 = sin(phase) * amp + dih;
          float ang2 = sin(phase - 0.72) * amp * 0.56 * aWeight.y;
          float total = ang1 + ang2;
          float ct = cos(total), st = sin(total);
          float dy = p.y - 0.04;
          p.x = pivot + dx * ct - side * dy * st;
          p.y = 0.04 + side * dx * st + dy * ct;
          // Subtle aerodynamic feather twist on downstroke.
          p.y -= cos(phase) * amp * 0.085 * aWeight.y * (aWeight.z - 0.35);
          // Rotate normal consistently around Z wing hinge.
          n.xy = vec2(n.x * ct - side * n.y * st, side * n.x * st + n.y * ct);
        }
        // Subtle body counter-heave & tail pitch trim.
        p.y -= sin(phase) * amp * 0.055 * (1.0 - aSpan);
        p.y += sin(phase - 1.1) * amp * 0.03 * aWeight.w;

        vec4 wp = modelMatrix * instanceMatrix * vec4(p, 1.0);
        vec4 vp = viewMatrix * wp;
        vViewPos = -vp.xyz;
        vFogDepth = length(vViewPos);
        vNormalW = normalize(mat3(modelMatrix) * mat3(instanceMatrix) * n);
        vColor = color;
        vWarmth = aAnim.w;
        vTip = aSpan;
        gl_Position = projectionMatrix * vp;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform vec3 uFogColor;
      uniform float uFogDensity;
      uniform vec3 uSunColor;
      uniform vec3 uSkyColor;
      varying vec3 vColor;
      varying vec3 vNormalW;
      varying vec3 vViewPos;
      varying float vFogDepth;
      varying float vWarmth;
      varying float vTip;
      void main() {
        vec3 N = normalize(vNormalW);
        vec3 V = normalize(vViewPos);
        vec3 sunDir = normalize(vec3(-0.55, 0.78, 0.32));
        float ndl = max(dot(N, sunDir), 0.0);
        float hemi = N.y * 0.5 + 0.5;
        float rim = pow(max(0.0, 1.0 - max(dot(N, V), 0.0)), 2.5);

        vec3 tint = mix(vec3(1.0), vec3(1.0, 0.94, 0.88), vWarmth * 0.35);
        vec3 lit = vColor * tint * (
          uSkyColor * mix(0.46, 0.76, hemi) +
          uSunColor * ndl * 0.95
        );
        // Subtle backlit contour on white wings only so black tips stay razor sharp.
        float luma = dot(vColor, vec3(0.3, 0.59, 0.11));
        lit += uSunColor * rim * 0.22 * smoothstep(0.25, 0.8, luma);

        float fogF = 1.0 - exp(-uFogDensity * uFogDensity * vFogDepth * vFogDepth);
        // Preserve crisp readable silhouette slightly farther into haze.
        vec3 outCol = mix(lit, uFogColor, clamp(fogF * 0.86, 0.0, 1.0));
        gl_FragColor = vec4(outCol, 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }
    `,
  });
}

function createMantaMaterial(uniforms) {
  return new T.ShaderMaterial({
    uniforms,
    vertexShader: /* glsl */ `
      attribute vec4 aWeight; // x: signed span, y: chord(1=lead..0=trail), z: tail(0..1), w: rim
      attribute vec4 aAnim;   // x: phase, y: amp, z: glowPulse, w: biome(0=aurora, 1=ember)
      varying vec4 vWeight;
      varying vec3 vNormalW;
      varying vec3 vViewPos;
      varying float vFogDepth;
      varying float vBiome;
      varying float vPulse;
      void main() {
        vec3 p = position;
        vec3 n = normal;
        float aSpan = abs(aWeight.x);
        float phase = aAnim.x;
        float amp = aAnim.y;
        float tail = aWeight.z;

        if (tail > 0.001) {
          // Graceful dual-axis flowing whip tail.
          float sway = sin(phase - tail * 4.4) * 0.62 * pow(tail, 1.35);
          float lift = cos(phase * 0.86 - tail * 3.6) * 0.34 * tail;
          p.x += sway;
          p.y += lift;
        } else {
          // Iconic traveling-wave manta pectoral undulation.
          float wArg = phase - aSpan * 2.15 + aWeight.y * 1.15;
          float wave = sin(wArg) * amp * pow(aSpan, 1.24);
          float dWave = -2.15 * cos(wArg) * amp * 1.24 * pow(max(aSpan, 0.05), 0.24);
          p.y += wave;
          p.z -= abs(wave) * 0.09;
          float side = aWeight.x >= 0.0 ? 1.0 : -1.0;
          n = normalize(n + vec3(-side * dWave * 0.32, 0.0, 0.0));
        }

        vec4 wp = modelMatrix * instanceMatrix * vec4(p, 1.0);
        vec4 vp = viewMatrix * wp;
        vViewPos = -vp.xyz;
        vFogDepth = length(vViewPos);
        vNormalW = normalize(mat3(modelMatrix) * mat3(instanceMatrix) * n);
        vWeight = aWeight;
        vBiome = aAnim.w;
        vPulse = aAnim.z;
        gl_Position = projectionMatrix * vp;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform vec3 uFogColor;
      uniform float uFogDensity;
      uniform float uTime;
      varying vec4 vWeight;
      varying vec3 vNormalW;
      varying vec3 vViewPos;
      varying float vFogDepth;
      varying float vBiome;
      varying float vPulse;
      void main() {
        vec3 N = normalize(vNormalW);
        vec3 V = normalize(vViewPos);
        float aSpan = abs(vWeight.x);
        float chord = vWeight.y;
        float tail = vWeight.z;
        float rimEdge = vWeight.w;
        float fres = pow(max(0.0, 1.0 - abs(dot(N, V))), 1.9);

        // Animated luminous chevrons sweeping gracefully across the wing membrane.
        float flow = sin(aSpan * 15.0 - uTime * 2.8 + chord * 5.0 + vPulse * 6.28);
        float veins = pow(max(0.0, flow * 0.5 + 0.5), 7.0) * smoothstep(0.08, 0.72, aSpan);
        float rib = pow(max(0.0, sin((chord * 6.5 - aSpan * 2.2) * 3.14159)), 8.0) * (1.0 - tail) * 0.45;
        float pulse = 0.78 + 0.22 * sin(uTime * 1.9 + vPulse * 6.283);

        // Aurora Rift palette: deep midnight-indigo core, bio-cyan & aurora-violet glow.
        vec3 aCore = vec3(0.035, 0.085, 0.22);
        vec3 aRim  = mix(vec3(0.09, 0.96, 0.85), vec3(0.58, 0.26, 1.0), smoothstep(0.25, 0.92, aSpan));
        vec3 aCol  = aCore * (0.85 + 0.35 * (N.y * 0.5 + 0.5));
        aCol += aRim * (rimEdge * 1.05 + veins * 0.88 + rib * 0.55 + fres * 0.85) * pulse;
        aCol += vec3(0.22, 1.0, 0.92) * tail * (0.55 + 0.55 * sin(tail * 9.0 - uTime * 4.5));

        // Ember Caldera palette: obsidian-plum core, incandescent gold & molten ember glow.
        vec3 eCore = vec3(0.09, 0.035, 0.075);
        vec3 eRim  = mix(vec3(1.0, 0.24, 0.05), vec3(1.0, 0.76, 0.19), smoothstep(0.32, 0.95, aSpan));
        vec3 eCol  = eCore * (0.8 + 0.4 * (N.y * 0.5 + 0.5));
        eCol += eRim * (rimEdge * 1.15 + veins * 0.95 + rib * 0.62 + fres * 0.9) * pulse;
        eCol += vec3(1.0, 0.55, 0.12) * tail * (0.65 + 0.55 * sin(tail * 10.0 - uTime * 5.0));

        vec3 col = mix(aCol, eCol, vBiome);
        // Gentle atmospheric blend keeps luminous mantas readable across the canyon.
        float fogF = 1.0 - exp(-uFogDensity * uFogDensity * vFogDepth * vFogDepth);
        col = mix(col, uFogColor, clamp(fogF * 0.56, 0.0, 0.72));
        gl_FragColor = vec4(col, 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }
    `,
  });
}

function createButterflyMaterial(uniforms) {
  return new T.ShaderMaterial({
    uniforms,
    side: T.DoubleSide,
    vertexShader: /* glsl */ `
      attribute vec4 aWeight; // x: signed span, y: rad, z: hind, w: edge
      attribute vec4 aAnim;   // x: phase, y: flapAmp, z: hueIdx(0..1), w: shimmer
      varying vec4 vWeight;
      varying float vHue;
      varying float vShimmer;
      varying float vFogDepth;
      void main() {
        vec3 p = position;
        float side = aWeight.x >= 0.0 ? 1.0 : -1.0;
        if (abs(aWeight.x) > 0.01) {
          float ang = sin(aAnim.x - aWeight.z * 0.25) * aAnim.y + 0.22;
          float ct = cos(ang), st = sin(ang);
          float dx = p.x;
          float dy = p.y - 0.015;
          p.x = dx * ct - side * dy * st;
          p.y = 0.015 + side * dx * st + dy * ct;
        }
        vec4 wp = modelMatrix * instanceMatrix * vec4(p, 1.0);
        vec4 vp = viewMatrix * wp;
        vFogDepth = length(vp.xyz);
        vWeight = aWeight;
        vHue = aAnim.z;
        vShimmer = aAnim.w;
        gl_Position = projectionMatrix * vp;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform vec3 uFogColor;
      uniform float uFogDensity;
      uniform float uTime;
      varying vec4 vWeight;
      varying float vHue;
      varying float vShimmer;
      varying float vFogDepth;
      void main() {
        float isWing = step(0.01, abs(vWeight.x));
        vec3 c1 = mix(vec3(0.08, 1.0, 0.78), vec3(1.0, 0.28, 0.85), smoothstep(0.0, 0.55, vHue));
        c1 = mix(c1, vec3(1.0, 0.82, 0.26), smoothstep(0.65, 1.0, vHue));
        vec3 cDeep = c1 * 0.26;
        float spot = 1.0 - smoothstep(0.12, 0.28, abs(vWeight.y - 0.62));
        float rim = smoothstep(0.7, 1.0, vWeight.w);
        float pulse = 0.78 + 0.22 * sin(uTime * 4.5 + vShimmer * 12.0);
        vec3 wingCol = mix(cDeep, c1 * 1.15, max(rim * 0.95, spot * 0.78 + (1.0 - vWeight.w) * 0.35)) * pulse;
        vec3 col = mix(vec3(0.06, 0.03, 0.14), wingCol, isWing);
        float fogF = 1.0 - exp(-uFogDensity * uFogDensity * vFogDepth * vFogDepth);
        col = mix(col, uFogColor, clamp(fogF * 0.72, 0.0, 1.0));
        gl_FragColor = vec4(col, 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }
    `,
  });
}

function createDragonflyMaterial(uniforms) {
  return new T.ShaderMaterial({
    uniforms,
    side: T.DoubleSide,
    vertexShader: /* glsl */ `
      attribute vec4 aWeight; // x: signed span, y: rad, z: pair(0=body,1=fore,2=hind), w: edge/tail
      attribute vec4 aAnim;   // x: phase, y: flapAmp, z: hueIdx(0..1), w: shimmer
      varying vec4 vWeight;
      varying float vHue;
      varying float vShimmer;
      varying float vFogDepth;
      void main() {
        vec3 p = position;
        if (aWeight.z > 0.5) {
          float side = aWeight.x >= 0.0 ? 1.0 : -1.0;
          float phaseOff = aWeight.z > 1.5 ? 1.45 : 0.0;
          float ang = sin(aAnim.x + phaseOff) * aAnim.y;
          float ct = cos(ang), st = sin(ang);
          float dx = p.x - side * 0.05;
          float dy = p.y - 0.035;
          p.x = side * 0.05 + dx * ct - side * dy * st;
          p.y = 0.035 + side * dx * st + dy * ct;
        }
        vec4 wp = modelMatrix * instanceMatrix * vec4(p, 1.0);
        vec4 vp = viewMatrix * wp;
        vFogDepth = length(vp.xyz);
        vWeight = aWeight;
        vHue = aAnim.z;
        vShimmer = aAnim.w;
        gl_Position = projectionMatrix * vp;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform vec3 uFogColor;
      uniform float uFogDensity;
      uniform float uTime;
      varying vec4 vWeight;
      varying float vHue;
      varying float vShimmer;
      varying float vFogDepth;
      void main() {
        vec3 tint = mix(vec3(0.14, 0.95, 1.0), vec3(0.32, 1.0, 0.65), smoothstep(0.0, 0.5, vHue));
        tint = mix(tint, vec3(0.86, 0.42, 1.0), smoothstep(0.6, 1.0, vHue));
        float pulse = 0.8 + 0.2 * sin(uTime * 6.0 + vShimmer * 14.0);
        vec3 col;
        if (vWeight.z < 0.5) {
          float segs = 0.6 + 0.4 * step(0.45, fract(vWeight.w * 5.0));
          col = tint * segs * 1.08 * pulse;
        } else {
          col = mix(tint * 0.48, vec3(0.92, 1.0, 1.0), vWeight.w * 0.82) * pulse;
        }
        float fogF = 1.0 - exp(-uFogDensity * uFogDensity * vFogDepth * vFogDepth);
        col = mix(col, uFogColor, clamp(fogF * 0.72, 0.0, 1.0));
        gl_FragColor = vec4(col, 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }
    `,
  });
}

function createMoteMaterial(uniforms) {
  return new T.ShaderMaterial({
    uniforms,
    transparent: true,
    depthWrite: false,
    blending: T.AdditiveBlending,
    vertexShader: /* glsl */ `
      attribute float aSize;
      attribute vec3 aColor;
      varying vec3 vColor;
      varying float vAlpha;
      void main() {
        vec4 mv = modelViewMatrix * vec4(position, 1.0);
        float dist = max(1.5, -mv.z);
        gl_PointSize = clamp(aSize * (340.0 / dist), 1.5, 28.0);
        vColor = aColor;
        vAlpha = smoothstep(2.5, 11.0, dist) * (1.0 - smoothstep(135.0, 225.0, dist));
        gl_Position = projectionMatrix * mv;
      }
    `,
    fragmentShader: /* glsl */ `
      varying vec3 vColor;
      varying float vAlpha;
      void main() {
        vec2 d = gl_PointCoord - 0.5;
        float r = length(d) * 2.0;
        if (r > 1.0) discard;
        float glow = pow(1.0 - r, 2.1);
        gl_FragColor = vec4(vColor * glow * 1.25, glow * vAlpha * 0.9);
      }
    `,
  });
}

// ---------------------------------------------------------------------------
// Main Export
// ---------------------------------------------------------------------------
export function createWildlife(scene) {
  const uniforms = makeFogUniforms();

  const birdGeom = buildBirdGeometry();
  const birdMat = createBirdMaterial(uniforms);
  const birdAnim = new Float32Array(MAX_BIRDS * 4);
  birdGeom.setAttribute("aAnim", new T.InstancedBufferAttribute(birdAnim, 4));
  const birds = new T.InstancedMesh(birdGeom, birdMat, MAX_BIRDS);
  birds.frustumCulled = false;
  birds.count = 0;

  const mantaGeom = buildMantaGeometry();
  const mantaMat = createMantaMaterial(uniforms);
  const mantaAnim = new Float32Array(MAX_MANTAS * 4);
  mantaGeom.setAttribute("aAnim", new T.InstancedBufferAttribute(mantaAnim, 4));
  const mantas = new T.InstancedMesh(mantaGeom, mantaMat, MAX_MANTAS);
  mantas.frustumCulled = false;
  mantas.count = 0;

  const bflyGeom = buildButterflyGeometry();
  const bflyMat = createButterflyMaterial(uniforms);
  const bflyAnim = new Float32Array(MAX_BUTTERFLIES * 4);
  bflyGeom.setAttribute("aAnim", new T.InstancedBufferAttribute(bflyAnim, 4));
  const butterflies = new T.InstancedMesh(bflyGeom, bflyMat, MAX_BUTTERFLIES);
  butterflies.frustumCulled = false;
  butterflies.count = 0;

  const dflyGeom = buildDragonflyGeometry();
  const dflyMat = createDragonflyMaterial(uniforms);
  const dflyAnim = new Float32Array(MAX_DRAGONFLIES * 4);
  dflyGeom.setAttribute("aAnim", new T.InstancedBufferAttribute(dflyAnim, 4));
  const dragonflies = new T.InstancedMesh(dflyGeom, dflyMat, MAX_DRAGONFLIES);
  dragonflies.frustumCulled = false;
  dragonflies.count = 0;

  const moteGeom = new T.BufferGeometry();
  const motePos = new Float32Array(MAX_MOTES * 3);
  const moteSize = new Float32Array(MAX_MOTES);
  const moteCol = new Float32Array(MAX_MOTES * 3);
  moteGeom.setAttribute("position", new T.BufferAttribute(motePos, 3));
  moteGeom.setAttribute("aSize", new T.BufferAttribute(moteSize, 1));
  moteGeom.setAttribute("aColor", new T.BufferAttribute(moteCol, 3));
  moteGeom.setDrawRange(0, 0);
  const moteMat = createMoteMaterial(uniforms);
  const motes = new T.Points(moteGeom, moteMat);
  motes.frustumCulled = false;

  const root = new T.Group();
  root.name = "wildlife";
  root.add(birds, mantas, butterflies, dragonflies, motes);
  scene.add(root);

  // Reusable math temporaries (zero per-frame allocations)
  const _pos = new T.Vector3();
  const _dir = new T.Vector3();
  const _right = new T.Vector3();
  const _up = new T.Vector3();
  const _rot = new T.Matrix4();
  const _q = new T.Quaternion();
  const _qBank = new T.Quaternion();
  const _scale = new T.Vector3();
  const _mat = new T.Matrix4();
  const _worldUp = new T.Vector3(0, 1, 0);
  const _fwdZ = new T.Vector3(0, 0, 1);

  // Scatter state map: key -> { startS, age, side, fleeSign }
  const scatters = new Map();
  let lastS = 0;

  function placeMatrix(mesh, idx, px, py, pz, dx, dy, dz, roll, scale) {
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
      _qBank.setFromAxisAngle(_fwdZ, roll);
      _q.multiply(_qBank);
    }
    _pos.set(px, py, pz);
    _scale.setScalar(scale);
    _mat.compose(_pos, _q, _scale);
    mesh.setMatrixAt(idx, _mat);
  }

  function reset() {
    scatters.clear();
    lastS = 0;
  }

  // Shoulder resting height & safe lateral placement per bird-world.
  function perchSpot(d, side, j, k) {
    const e = edge(d);
    const r = hash2(d * 0.13 + side * 7, j * 3.1 + k);
    if (k === 0) {
      // Pine Valley: snowy bank inside fence/tree edge
      const lat = side * (e + 0.35 + r * 1.35);
      return { lat, h: bank(d, lat) + 0.14 };
    }
    if (k === 1) {
      // Sunken Dunes: warm dune ridge shoulders
      const lat = side * (e - 0.35 + r * 3.1);
      return { lat, h: bank(d, lat) + 0.16 };
    }
    if (k === 2) {
      // Whale Lagoon: skimming just above turquoise shore water
      const lat = side * (e - 0.8 + r * 4.4);
      return { lat, h: bank(d, lat) + 0.55 + r * 0.9 };
    }
    // Old Town: rooftop parapet ledges
    const lat = side * (e + 0.55 + r * 0.72);
    return { lat, h: 0.25 };
  }

  function syncSceneEnvironment(t) {
    uniforms.uTime.value = t;
    if (scene.fog) {
      uniforms.uFogColor.value.copy(scene.fog.color);
      uniforms.uFogDensity.value = scene.fog.density ?? 0.0066;
    }
    // Match ambient lighting cues smoothly from scene lights if present.
    let foundSun = false,
      foundHemi = false;
    for (const c of scene.children) {
      if (c.isDirectionalLight && !foundSun && c.castShadow) {
        uniforms.uSunColor.value.copy(c.color).multiplyScalar(clamp(c.intensity * 0.52, 0.45, 1.35));
        foundSun = true;
      } else if (c.isHemisphereLight && !foundHemi) {
        uniforms.uSkyColor.value.copy(c.color).multiplyScalar(clamp(c.intensity * 0.65, 0.45, 1.25));
        foundHemi = true;
      }
      if (foundSun && foundHemi) break;
    }
  }

  // =========================================================================
  // BIRDS: V-formations, soaring banks, thermal spirals, shoulder scatter
  // Worlds: 0 Pine Valley, 1 Sunken Dunes, 2 Whale Lagoon, 3 Old Town
  // =========================================================================
  function updateBirds(s, t, dt, sledX, menu, rs, gs) {
    let count = 0;
    const isBirdZone = (k) => k >= 0 && k <= 3;

    const addBird = (d, lat, h, dx, dy, dz, roll, scale, phase, amp, dih, warmth) => {
      if (count >= MAX_BIRDS) return;
      const sx = road(d) - rs + lat;
      const sy = grade(d) - gs + h;
      const sz = s - d;
      // Camera lens clearance safeguard
      if (sz > -7.5 && abs(lat - sledX) < 5.2 && h < 5.8) return;
      placeMatrix(birds, count, sx, sy, sz, dx, dy, dz, roll, scale);
      const o = count * 4;
      birdAnim[o] = phase;
      birdAnim[o + 1] = amp;
      birdAnim[o + 2] = dih;
      birdAnim[o + 3] = warmth;
      count++;
    };

    // 1. Opening Hero V-formation & depth bank (always visible on first menu frame!)
    if (s < 140 && isBirdZone(zone(48))) {
      const k0 = zone(48);
      const drift = menu ? sin(t * 0.24) * 3.8 : 0;
      const leadD = 48 + (menu ? 0 : s * 0.48) + sin(t * 0.22) * 3.2;
      const leadLat = (k0 === 3 ? -3.0 : -1.5) + drift + sin(t * 0.31) * 5.0;
      const leadH = (k0 === 3 ? 12.2 : 12.8) + sin(t * 0.42) * 1.4;
      // 9-bird sweeping V-formation facing diagonally forward/right
      const bankRoll = 0.22 * cos(t * 0.31) - 0.08;
      for (let i = 0; i < 9; i++) {
        const rank = Math.ceil(i / 2);
        const side = i === 0 ? 0 : i % 2 === 1 ? -1 : 1;
        const dOff = rank * 3.0 + sin(t * 0.9 + i) * 0.25;
        const lOff = side * rank * 2.55;
        const hOff = -rank * 0.35 + sin(t * 1.3 + i * 1.7) * 0.35;
        const gliding = sin(t * 0.5 + i * 1.9) > 0.2;
        addBird(
          leadD + dOff,
          leadLat + lOff,
          leadH + hOff,
          0.32 + 0.16 * cos(t * 0.31),
          0.04 * cos(t * 0.42),
          0.92,
          bankRoll,
          0.95 + (i === 0 ? 0.14 : hash1(i + 3) * 0.18),
          t * (gliding ? 3.2 : 7.8) + i * 1.63,
          gliding ? 0.14 : 0.62,
          gliding ? 0.14 : 0.04,
          k0 === 1 || k0 === 3 ? 0.85 : 0.15,
        );
      }

      // Secondary high distant bank for cinematic sky layering
      const d2 = 96 + (menu ? 0 : s * 0.38);
      const l2 = 12 - sin(t * 0.21 + 1.2) * 14;
      const h2 = 21 + sin(t * 0.33) * 2.0;
      for (let i = 0; i < 7; i++) {
        const rank = Math.ceil(i / 2);
        const side = i === 0 ? 0 : i % 2 === 1 ? -1 : 1;
        addBird(
          d2 + rank * 3.6,
          l2 + side * rank * 3.0,
          h2 + sin(t * 1.1 + i * 2.1) * 0.45,
          -0.62,
          0.03,
          -0.78,
          -0.28,
          0.88 + hash1(i + 19) * 0.22,
          t * 6.8 + i * 2.05,
          i % 3 === 0 ? 0.13 : 0.56,
          0.11,
          k0 === 1 || k0 === 3 ? 0.9 : 0.2,
        );
      }

      // Close graceful swooping pair sweeping above the horizon framing the menu
      for (let p = 0; p < 2; p++) {
        const ph = t * 0.36 + p * 3.1;
        const px = sin(ph) * (13 + p * 3.5);
        const py = 9.2 + p * 2.4 + cos(ph * 1.4) * 1.2;
        const pd = 30 + p * 9 + cos(ph) * 4.5;
        const vx = cos(ph) * (13 + p * 3.5) * 0.36;
        const vz = -sin(ph) * 4.5 * 0.36;
        const gliding = sin(ph * 1.7) > 0.1;
        addBird(
          pd,
          px,
          py,
          vx,
          -sin(ph * 1.4) * 0.3,
          -vz,
          clamp(-vx * 0.08, -0.52, 0.52),
          0.85 + p * 0.12,
          t * (gliding ? 2.8 : 8.4) + p * 2.7,
          gliding ? 0.12 : 0.68,
          0.12,
          k0 === 1 || k0 === 3 ? 0.75 : 0.1,
        );
      }
    }

    // 2. Staggered Rolling Sky Flocks (V-formations, sweeping arcs, thermals)
    const flockStep = 76;
    const fStart = max(1, floor((s + 10) / flockStep));
    const fEnd = floor((s + 215) / flockStep);
    for (let slot = fStart; slot <= fEnd; slot++) {
      const baseD = slot * flockStep + hash1(slot * 5.3) * 18;
      const k = zone(baseD);
      if (!isBirdZone(k)) continue;
      if (baseD < s - 16 || baseD > s + 225) continue;

      const style = slot % 3; // 0: V-formation, 1: banking river flock, 2: circling thermal
      const sideSign = slot % 2 === 0 ? 1 : -1;
      const warmth = k === 1 || k === 3 ? 0.85 : 0.15;

      if (style === 0) {
        // Classic V-formation crossing slowly across the canyon
        const n = 7 + (slot % 3);
        const speedCross = 0.24 + hash1(slot * 3.1) * 0.1;
        const phaseT = t * speedCross + slot * 1.9;
        const cLat = sin(phaseT) * 20;
        const cH = 13.5 + hash1(slot * 7.7) * 8.5 + sin(t * 0.4 + slot) * 1.6;
        const vx = cos(phaseT) * 20 * speedCross;
        const vz = sideSign * 2.6;
        const roll = clamp(-vx * 0.055, -0.42, 0.42);
        for (let i = 0; i < n; i++) {
          const rank = Math.ceil(i / 2);
          const sSide = i === 0 ? 0 : i % 2 === 1 ? -1 : 1;
          const gliding = sin(t * 0.48 + slot + i * 1.4) > 0.18;
          addBird(
            baseD + rank * 2.9 * sideSign,
            cLat + sSide * rank * 2.4,
            cH - rank * 0.35 + sin(t * 1.4 + i) * 0.3,
            vx,
            cos(t * 0.4 + slot) * 0.25,
            -vz,
            roll,
            0.9 + hash2(slot, i) * 0.26,
            t * (gliding ? 2.6 : 7.6) + i * 1.7 + slot,
            gliding ? 0.14 : 0.64,
            gliding ? 0.14 : 0.05,
            warmth,
          );
        }
      } else if (style === 1) {
        // Sweeping banked flock arcing smoothly across the valley
        const n = 9;
        const sweep = (t * 0.17 + hash1(slot * 9.3)) % 1;
        const leadAng = (sweep * 2 - 1) * 1.15 * sideSign;
        for (let i = 0; i < n; i++) {
          const lag = i * 0.065 * sideSign;
          const a = leadAng - lag;
          const lat = sin(a) * 26;
          const d = baseD + (1 - cos(a)) * 18 + (i % 3 - 1) * 2.2;
          const h = 11.5 + hash2(slot, i) * 4.5 + sin(a * 2.0 + i * 0.7) * 1.8;
          const vx = cos(a) * 26 * sideSign;
          const vd = sin(a) * 18 * sideSign;
          const gliding = (i + floor(t * 0.6)) % 3 === 0;
          addBird(
            d,
            lat,
            h,
            vx,
            cos(a * 2.0 + i * 0.7) * 0.5,
            -vd,
            -0.36 * sideSign,
            0.84 + hash2(slot + 2, i) * 0.25,
            t * (gliding ? 2.4 : 8.2) + i * 1.9 + slot,
            gliding ? 0.13 : 0.68,
            0.12,
            warmth,
          );
        }
      } else {
        // Soaring thermal spiral over the open flank
        const n = 5;
        const radius = 10 + hash1(slot * 11.7) * 6;
        const centerLat = sideSign * (15 + hash1(slot * 2.9) * 11);
        const baseH = 16.5 + hash1(slot * 6.3) * 8;
        for (let i = 0; i < n; i++) {
          const a = t * 0.42 + (i / n) * TAU + slot;
          const r = radius + sin(a * 2 + i) * 1.4;
          const lat = centerLat + cos(a) * r;
          const d = baseD + sin(a) * r * 0.85;
          const h = baseH + i * 1.2 + sin(t * 0.55 + i) * 1.1;
          const vx = -sin(a) * r;
          const vd = cos(a) * r * 0.85;
          addBird(
            d,
            lat,
            h,
            vx,
            0.08,
            -vd,
            0.34,
            1.02 + hash2(slot, i) * 0.28,
            t * 2.4 + i * 2.2,
            0.09,
            0.16,
            warmth,
          );
        }
      }
    }

    // 3. Interactive Shoulder Scatter Flocks (perched/skimming, explode into flight as you approach!)
    const perchStep = 46;
    const pStart = max(0, floor((s - 8) / perchStep));
    const pEnd = floor((s + 135) / perchStep);

    // Prune stale scatter states far behind sled
    for (const [key, st] of scatters) {
      if (st.d < s - 32) scatters.delete(key);
    }

    for (let slot = pStart; slot <= pEnd; slot++) {
      const slotD = slot === 0 ? 22 : slot * perchStep + 6 + hash1(slot * 13.7) * 16;
      const k = zone(slotD);
      if (!isBirdZone(k)) continue;
      if (slotD > s + 138) continue;

      const sides = slot === 0 ? [-1, 1] : slot % 3 === 0 ? [-1, 1] : [slot % 2 === 0 ? 1 : -1];
      const warmth = k === 1 || k === 3 ? 0.8 : 0.12;

      for (const side of sides) {
        const flockN = k === 2 ? 5 : slot === 0 ? 4 : 5;
        for (let j = 0; j < flockN; j++) {
          const d0 = slotD + j * 1.9 + hash2(slot + side, j) * 1.6;
          const spot = perchSpot(d0, side, j, k);
          const key = `${slot}:${side}:${j}`;
          let st = scatters.get(key);

          // React when sled closes in (closer if sled steers toward that shoulder)
          const prox = abs(sledX - spot.lat) < 7 ? 45 : 37;
          const dist = d0 - s;
          if (!st && !menu && dist < prox && dist > -6) {
            st = {
              d: d0,
              age: -hash2(slot * 3, j + side) * 0.28, // staggered takeoff reaction!
              side,
              fleeDir: hash2(slot + 7, j) > 0.28 ? side : -side,
              lift: 7.2 + hash2(slot, j + 11) * 4.4,
              spd: 11.5 + hash2(slot + 4, j) * 6.5,
              climb: 0.45 + hash2(slot + 9, j) * 0.3,
            };
            scatters.set(key, st);
          }

          if (st) {
            st.age += dt;
            if (st.age < 0) {
              // Brief startled pre-hop crouch
              addBird(
                d0,
                spot.lat,
                spot.h + 0.08,
                -side * 0.6,
                0.25,
                0.75,
                0,
                0.78,
                t * 11 + j * 1.9,
                0.28,
                0.18,
                warmth,
              );
              continue;
            }
            const age = st.age;
            const dFlight = d0 + age * (4.2 + st.climb * 5.0);
            const curve = 1 - Math.exp(-age * 1.25);
            const latFlight =
              spot.lat +
              st.fleeDir * (age * st.spd * 0.65 + curve * 5.5) +
              sin(age * 2.4 + j) * 0.8;
            const hFlight =
              spot.h +
              age * st.lift * 0.72 +
              curve * 3.8 +
              sin(age * 5.2 + j) * 0.18;
            const vx = st.fleeDir * (st.spd * 0.65 + 5.5 * 1.25 * Math.exp(-age * 1.25));
            const vy = st.lift * 0.72 + 3.8 * 1.25 * Math.exp(-age * 1.25);
            const vd = 4.2 + st.climb * 5.0;
            const scramble = clamp(1 - age * 0.35, 0, 1);
            addBird(
              dFlight,
              latFlight,
              hFlight,
              vx,
              vy,
              -vd,
              clamp(-st.fleeDir * (0.48 - age * 0.08), -0.62, 0.62),
              0.76 + hash2(slot, j) * 0.18,
              age * (15.5 + scramble * 4.0) + j * 1.4,
              0.68 + scramble * 0.42,
              0.08,
              warmth,
            );
          } else if (d0 > s - 4) {
            // Perched / gently bobbing shoulder birds (visible from menu & approach!)
            if (k === 2) {
              // Whale Lagoon: gracefully gliding/skimming low above the turquoise shore
              const sway = sin(t * 0.9 + j * 1.7 + slot) * 1.8;
              const bob = sin(t * 1.8 + j) * 0.25;
              addBird(
                d0 + sin(t * 0.4 + j) * 2.5,
                spot.lat + sway,
                spot.h + bob,
                cos(t * 0.9 + j * 1.7 + slot) * 0.45,
                cos(t * 1.8 + j) * 0.08,
                -0.88,
                -cos(t * 0.9 + j * 1.7) * 0.25,
                0.78 + hash2(slot, j) * 0.16,
                t * 6.5 + j * 1.9,
                0.48,
                0.1,
                warmth,
              );
            } else {
              // Perched shoulder flock with subtle idle breath & wing rustle
              const turn = -side * 0.55 + sin(t * 0.7 + j * 2.3 + slot) * 0.35;
              const rustle = hash2(floor(t * 0.8), slot * 7 + j) > 0.86 ? 0.26 : 0.04;
              addBird(
                d0,
                spot.lat,
                spot.h,
                sin(turn),
                0.08,
                cos(turn),
                0,
                0.74 + hash2(slot, j) * 0.14,
                t * 2.2 + j * 1.9,
                rustle,
                0.28 + rustle * 0.5,
                warmth,
              );
            }
          }
        }
      }
    }

    birds.count = count;
    birds.instanceMatrix.needsUpdate = true;
    birdGeom.attributes.aAnim.needsUpdate = true;
  }

  // =========================================================================
  // LUMINOUS SKY MANTAS: sinuous paths, trailing energy motes
  // Worlds: 4 Aurora Rift, 5 Ember Caldera
  // =========================================================================
  function updateMantas(s, t, rs, gs, addMote) {
    let count = 0;
    const isMantaZone = (k) => k === 4 || k === 5;

    const placeManta = (d0, ampLat, freq, phase, baseH, ampH, scale, biome, isHero = false) => {
      if (count >= MAX_MANTAS) return;
      const wArg = t * freq + phase;
      const wArg2 = t * (freq * 0.73) + phase * 1.41;

      const lat = sin(wArg) * ampLat + sin(wArg * 2.1 + phase) * 2.4;
      const d = d0 + cos(wArg2) * (isHero ? 5.5 : 8.5);
      const h = baseH + sin(wArg2 * 1.15) * ampH + cos(wArg * 0.6) * 1.4;

      // Analytical velocity tangent for silky banking turns
      const vx = cos(wArg) * ampLat * freq + cos(wArg * 2.1 + phase) * 2.4 * 2.1 * freq;
      const vd = -sin(wArg2) * (isHero ? 5.5 : 8.5) * (freq * 0.73);
      const vy = cos(wArg2 * 1.15) * ampH * (freq * 0.84);

      const sx = road(d) - rs + lat;
      const sy = grade(d) - gs + h;
      const sz = s - d;
      if (sz > -8.5 && abs(lat) < 7 && h < 7) return;

      // Local forward is +Z, so velocity in scene coords is (vx, vy, -vd)
      const bankRoll = clamp(-vx * 0.095, -0.56, 0.56);
      placeMatrix(mantas, count, sx, sy, sz, vx, vy, -vd, bankRoll, scale);

      const o = count * 4;
      mantaAnim[o] = t * 1.55 + phase * 2.3;
      mantaAnim[o + 1] = 0.52 + 0.14 * sin(phase);
      mantaAnim[o + 2] = hash1(phase * 3.7);
      mantaAnim[o + 3] = biome;
      count++;

      // Luminous wingtip & tail stardust/ember motes trailing behind each manta
      const mColor = biome < 0.5
        ? [0.16, 0.96, 0.92]
        : [1.0, 0.56, 0.16];
      const mAlt = biome < 0.5
        ? [0.66, 0.34, 1.0]
        : [1.0, 0.24, 0.08];
      const fLen = max(0.01, sqrt(vx * vx + vy * vy + vd * vd));
      const bx = -vx / fLen,
        by = -vy / fLen,
        bz = vd / fLen;
      const rx = -bz,
        rz = bx;
      const rLen = max(0.01, sqrt(rx * rx + rz * rz));
      for (let m = 0; m < 6; m++) {
        const wingSide = m % 2 === 0 ? -1 : 1;
        const trail = 1.6 + m * 1.8 + ((t * 4.2 + m * 1.3 + phase) % 3.4);
        const spanOff = wingSide * (scale * 2.15) * (m < 4 ? 1 : 0.06);
        const waveY = sin(t * 1.55 + phase * 2.3 - 2.15) * (0.52 * scale) * (m < 4 ? 1 : 0.3);
        const col = m % 3 === 0 ? mAlt : mColor;
        addMote(
          sx + bx * trail + (rx / rLen) * spanOff + sin(t * 2 + m + phase) * 0.45,
          sy + by * trail + waveY + cos(t * 1.7 + m) * 0.38,
          sz + bz * trail + (rz / rLen) * spanOff,
          scale * (m < 4 ? 1.05 : 1.3) * (1.0 - m * 0.08),
          col[0],
          col[1],
          col[2],
        );
      }
    };

    // Hero opening sky mantas visible immediately from menu frame in Aurora / Ember!
    const kMenu = zone(40);
    if (s < 110 && isMantaZone(kMenu)) {
      const b0 = kMenu === 5 ? 1.0 : 0.0;
      // Monumental central sky leviathan sweeping across upper menu sky
      placeManta(46, 15.5, 0.24, 0.5, 13.8, 2.2, 2.05, b0, true);
      // Graceful flanking companions
      placeManta(68, 22.0, 0.19, 2.7, 19.2, 2.8, 1.45, b0, true);
      placeManta(34, 13.0, 0.28, 4.1, 10.6, 1.6, 0.96, b0, true);
    }

    // Continuous staggered sinuous mantas across the entire visible canyon
    const step = 30;
    const mStart = max(1, floor((s - 8) / step));
    const mEnd = floor((s + 240) / step);
    for (let slot = mStart; slot <= mEnd; slot++) {
      const d0 = slot * step + 14 + hash1(slot * 7.1) * 10;
      const k = zone(d0);
      if (!isMantaZone(k)) continue;
      if (d0 < s - 14 || d0 > s + 245) continue;

      const isTitan = slot % 3 === 0;
      const ampLat = isTitan ? 20 + hash1(slot * 2.3) * 10 : 14 + hash1(slot * 4.1) * 12;
      const baseH = isTitan ? 16 + hash1(slot * 5.7) * 10 : 10.5 + hash1(slot * 9.1) * 8;
      const scale = isTitan ? 1.65 + hash1(slot * 3.9) * 0.65 : 0.9 + hash1(slot * 8.3) * 0.42;
      const freq = isTitan ? 0.18 + hash1(slot) * 0.06 : 0.26 + hash1(slot * 1.7) * 0.09;
      placeManta(d0, ampLat, freq, slot * 2.13, baseH, isTitan ? 3.2 : 2.1, scale, k === 5 ? 1.0 : 0.0, false);
    }

    mantas.count = count;
    mantas.instanceMatrix.needsUpdate = true;
    mantaGeom.attributes.aAnim.needsUpdate = true;
  }

  // =========================================================================
  // GLOWCAP FOREST: Luminous Butterflies, Hover-Dart Dragonflies, Spore Motes
  // World: 6 Glowcap Forest
  // =========================================================================
  function updateGlowcap(s, t, rs, gs, addMote) {
    let bCount = 0;
    let dCount = 0;

    // Fluttering butterflies in staggered luminous clusters along shoulders & arching overhead
    const bStep = 18;
    const bStart = max(0, floor((s - 6) / bStep));
    const bEnd = floor((s + 135) / bStep);
    for (let slot = bStart; slot <= bEnd; slot++) {
      const baseD = slot === 0 ? 18 : slot * bStep + hash1(slot * 4.3) * 7;
      if (zone(baseD) !== 6) continue;
      const perCluster = slot === 0 ? 7 : 5;
      const clusterSide = slot % 2 === 0 ? 1 : -1;
      for (let j = 0; j < perCluster; j++) {
        if (bCount >= MAX_BUTTERFLIES) break;
        const r1 = hash2(slot, j);
        const r2 = hash2(slot + 11, j * 3);
        const side = j % 3 === 0 ? -clusterSide : clusterSide;
        const d0 = baseD + (r1 - 0.5) * 11;
        if (d0 < s - 6 || d0 > s + 138) continue;
        const e = edge(d0);
        const ph = t * (0.65 + r2 * 0.45) + slot * 1.9 + j * 2.3;
        // High arch crossers occasionally drift gracefully over the track
        const arch = j === 0 && slot % 2 === 0;
        const lat = arch
          ? sin(ph * 0.55) * (e * 0.95)
          : side * (e * 0.48 + 1.2 + r1 * 8.5) + sin(ph) * 2.3;
        const h =
          (arch ? 5.6 + abs(cos(ph * 0.55)) * 3.0 : 1.7 + r2 * 5.8) +
          sin(ph * 2.1) * 0.55 +
          bank(d0, lat);
        const sz = s - d0;
        if (sz > -7 && abs(lat) < 4 && h < 3.4) continue;

        const d = d0 + cos(ph * 0.8) * 1.8;
        const vx = cos(ph) * 1.9;
        const vy = cos(ph * 2.1) * 0.9;
        const vz = sin(ph * 0.8) * 1.4;
        placeMatrix(
          butterflies,
          bCount,
          road(d) - rs + lat,
          grade(d) - gs + h,
          s - d,
          vx,
          vy,
          vz,
          clamp(-vx * 0.14, -0.4, 0.4),
          0.5 + r2 * 0.36,
        );
        const o = bCount * 4;
        bflyAnim[o] = t * (10.5 + r1 * 4.5) + j * 1.7 + slot;
        bflyAnim[o + 1] = 0.82 + r2 * 0.28;
        bflyAnim[o + 2] = hash2(slot * 3, j + 5);
        bflyAnim[o + 3] = r1;
        bCount++;
      }
    }

    // Agile Glowcap dragonflies with authentic hover-dart-hover flight bursts
    const dStep = 22;
    const dStart = max(0, floor((s - 6) / dStep));
    const dEnd = floor((s + 150) / dStep);
    for (let slot = dStart; slot <= dEnd; slot++) {
      const baseD = slot === 0 ? 24 : slot * dStep + hash1(slot * 8.9) * 8;
      if (zone(baseD) !== 6) continue;
      const perCluster = slot === 0 ? 4 : 3;
      for (let j = 0; j < perCluster; j++) {
        if (dCount >= MAX_DRAGONFLIES) break;
        const r1 = hash2(slot + 3, j);
        const r2 = hash2(slot + 17, j * 2);
        const side = (slot + j) % 2 === 0 ? 1 : -1;
        // Hover-dart-hover time warp
        const raw = t * 0.55 + r1 * 6.28 + slot;
        const dart = raw - sin(raw * 2.0) * 0.44;
        const e = edge(baseD);
        const lat = side * (e * 0.52 + 1.5 + r2 * 9.5) + sin(dart * 1.3) * 4.2;
        const d = baseD + cos(dart * 0.9) * 5.2;
        if (d < s - 6 || d > s + 152) continue;
        const h = 2.4 + r1 * 6.6 + sin(dart * 2.1 + j) * 1.1 + bank(d, lat);
        const sz = s - d;
        if (sz > -7.5 && abs(lat) < 4 && h < 3.6) continue;

        const vx = cos(dart * 1.3) * 5.4;
        const vy = cos(dart * 2.1 + j) * 1.2;
        const vd = -sin(dart * 0.9) * 4.7;
        placeMatrix(
          dragonflies,
          dCount,
          road(d) - rs + lat,
          grade(d) - gs + h,
          sz,
          vx,
          vy,
          -vd,
          clamp(-vx * 0.06, -0.35, 0.35),
          0.54 + r2 * 0.32,
        );
        const o = dCount * 4;
        dflyAnim[o] = t * (28.0 + r1 * 10.0) + j * 2.1;
        dflyAnim[o + 1] = 0.52;
        dflyAnim[o + 2] = hash2(slot * 5, j + 9);
        dflyAnim[o + 3] = r2;
        dCount++;
      }
    }

    // Floating bioluminescent pollen / spore fireflies
    const pStep = 5.2;
    const pStart = max(1, floor((s + 4) / pStep));
    const pEnd = floor((s + 128) / pStep);
    for (let slot = pStart; slot <= pEnd; slot++) {
      const baseD = slot * pStep;
      if (zone(baseD) !== 6) continue;
      for (let m = 0; m < 3; m++) {
        const r1 = hash2(slot, m);
        const r2 = hash2(slot + 23, m * 5);
        const side = m === 2 ? (slot % 2 ? 1 : -1) : m === 0 ? -1 : 1;
        const e = edge(baseD);
        const lat = side * (e * 0.45 + 1.0 + r1 * 15) + sin(t * 0.55 + slot + m * 2) * 1.6;
        const h = 1.1 + r2 * 10.5 + sin(t * 0.8 + slot * 0.7 + m) * 0.9 + bank(baseD, lat);
        const cPick = hash2(slot + 41, m);
        const cr = cPick > 0.68 ? 1.0 : cPick > 0.34 ? 0.14 : 0.62;
        const cg = cPick > 0.68 ? 0.32 : cPick > 0.34 ? 1.0 : 0.42;
        const cb = cPick > 0.68 ? 0.9 : cPick > 0.34 ? 0.78 : 1.0;
        addMote(
          road(baseD) - rs + lat,
          grade(baseD) - gs + h,
          s - baseD,
          0.75 + r1 * 1.1,
          cr,
          cg,
          cb,
        );
      }
    }

    butterflies.count = bCount;
    butterflies.instanceMatrix.needsUpdate = true;
    bflyGeom.attributes.aAnim.needsUpdate = true;
    dragonflies.count = dCount;
    dragonflies.instanceMatrix.needsUpdate = true;
    dflyGeom.attributes.aAnim.needsUpdate = true;
  }

  function update(s = 0, t = 0, dt = 0, x = 0, menu = false) {
    // Handle sudden warps / test seeks cleanly
    if (abs(s - lastS) > 35) scatters.clear();
    lastS = s;

    syncSceneEnvironment(t);
    const rs = road(s);
    const gs = grade(s);

    let mCount = 0;
    const addMote = (px, py, pz, size, r, g, b) => {
      if (mCount >= MAX_MOTES) return;
      const o = mCount * 3;
      motePos[o] = px;
      motePos[o + 1] = py;
      motePos[o + 2] = pz;
      moteSize[mCount] = size;
      moteCol[o] = r;
      moteCol[o + 1] = g;
      moteCol[o + 2] = b;
      mCount++;
    };

    updateBirds(s, t, dt, x, menu, rs, gs);
    updateMantas(s, t, rs, gs, addMote);
    updateGlowcap(s, t, rs, gs, addMote);

    moteGeom.setDrawRange(0, mCount);
    moteGeom.attributes.position.needsUpdate = true;
    moteGeom.attributes.aSize.needsUpdate = true;
    moteGeom.attributes.aColor.needsUpdate = true;
  }

  return { update, reset };
}
