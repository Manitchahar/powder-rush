import * as T from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";

// Five self-contained 208 m side-route fun rides for Powder Rush.
// Local space: forward is -Z (z = 0..-208), ground is Y = 0, road center X = 0.
// Parent owns the road (-6..6), clear lane (-4.52..4.52 + 1 m rider radius),
// coins, obstacles, fog, sky, and camera (7 m behind, y = 4).
// All solid side props stay outside |x| >= 6.4; all overhead crossings stay
// at y >= 13.4 so headroom exceeds the 12 m requirement everywhere.

const { PI, sin, cos, abs, max, min, sqrt, floor, atan2 } = Math;
const TAU = PI * 2;
const LEN = 208;
const clamp = T.MathUtils.clamp;
const lerp = T.MathUtils.lerp;
const smoothstep = T.MathUtils.smoothstep;

/* ---------- deterministic rng ---------- */
function makeRng(seed) {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

/* ---------- resource tracker ---------- */
function makeTracker() {
  const geos = new Set();
  const mats = new Set();
  const texs = new Set();
  return {
    geo(g) {
      if (g) geos.add(g);
      return g;
    },
    mat(m) {
      if (m) mats.add(m);
      return m;
    },
    tex(t) {
      if (t) texs.add(t);
      return t;
    },
    dispose() {
      for (const g of geos) g.dispose();
      for (const m of mats) m.dispose();
      for (const t of texs) t.dispose();
      geos.clear();
      mats.clear();
      texs.clear();
    },
  };
}

/* ---------- shared batched geometry kit ---------- */
const BUCKETS = ["matte", "gloss", "metal", "glow", "alpha"];

function createPalette(tracker, opts = {}) {
  const mats = {
    matte: tracker.mat(
      new T.MeshStandardMaterial({
        vertexColors: true,
        roughness: opts.matteRough ?? 0.88,
        metalness: opts.matteMetal ?? 0.04,
      }),
    ),
    gloss: tracker.mat(
      new T.MeshStandardMaterial({
        vertexColors: true,
        roughness: opts.glossRough ?? 0.22,
        metalness: opts.glossMetal ?? 0.14,
      }),
    ),
    metal: tracker.mat(
      new T.MeshStandardMaterial({
        vertexColors: true,
        roughness: opts.metalRough ?? 0.28,
        metalness: opts.metalMetal ?? 0.74,
      }),
    ),
    glow: tracker.mat(
      new T.MeshBasicMaterial({
        vertexColors: true,
      }),
    ),
    alpha: tracker.mat(
      new T.MeshStandardMaterial({
        vertexColors: true,
        transparent: true,
        opacity: opts.alphaOpacity ?? 0.56,
        roughness: 0.16,
        metalness: 0.06,
        depthWrite: false,
        side: opts.alphaDouble ? T.DoubleSide : T.FrontSide,
      }),
    ),
  };
  return mats;
}

function makeKit(palette, tracker) {
  const lists = { matte: [], gloss: [], metal: [], glow: [], alpha: [] };
  const col = new T.Color();

  function push(raw, hex, bucket = "matte", x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0, sx = 1, sy = 1, sz = 1) {
    let g = raw.index ? raw.toNonIndexed() : raw;
    if (g !== raw) raw.dispose();
    if (sx !== 1 || sy !== 1 || sz !== 1) g.scale(sx, sy, sz);
    if (rx) g.rotateX(rx);
    if (rz) g.rotateZ(rz);
    if (ry) g.rotateY(ry);
    if (x || y || z) g.translate(x, y, z);
    if (!g.attributes.normal) g.computeVertexNormals();
    if (g.attributes.uv) g.deleteAttribute("uv");
    const count = g.attributes.position.count;
    const arr = new Float32Array(count * 3);
    col.set(hex);
    for (let i = 0; i < arr.length; i += 3) {
      arr[i] = col.r;
      arr[i + 1] = col.g;
      arr[i + 2] = col.b;
    }
    g.setAttribute("color", new T.BufferAttribute(arr, 3));
    lists[bucket].push(g);
  }

  function box(c, b, w, h, d, x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0) {
    push(new T.BoxGeometry(w, h, d), c, b, x, y, z, rx, ry, rz);
  }
  function cyl(c, b, rt, rb, h, seg, x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0) {
    push(new T.CylinderGeometry(rt, rb, h, seg > 6 ? max(5, Math.round(seg * 0.62)) : seg), c, b, x, y, z, rx, ry, rz);
  }
  function cone(c, b, r, h, seg, x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0) {
    push(new T.ConeGeometry(r, h, seg > 5 ? max(4, Math.round(seg * 0.62)) : seg), c, b, x, y, z, rx, ry, rz);
  }
  function sphere(c, b, r, wSeg, hSeg, x = 0, y = 0, z = 0, sx = 1, sy = 1, sz = 1, rx = 0, ry = 0, rz = 0) {
    push(
      new T.SphereGeometry(
        r,
        wSeg > 6 ? max(6, Math.round(wSeg * 0.58)) : wSeg,
        hSeg > 5 ? max(4, Math.round(hSeg * 0.58)) : hSeg,
      ),
      c,
      b,
      x,
      y,
      z,
      rx,
      ry,
      rz,
      sx,
      sy,
      sz,
    );
  }
  function ico(c, b, r, detail, x = 0, y = 0, z = 0, sx = 1, sy = 1, sz = 1, ry = 0) {
    push(new T.IcosahedronGeometry(r, r < 3 && detail > 0 ? detail - 1 : detail), c, b, x, y, z, 0, ry, 0, sx, sy, sz);
  }
  function torus(c, b, r, tube, rs, ts, arc, x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0) {
    push(
      new T.TorusGeometry(
        r,
        tube,
        rs > 5 ? max(4, Math.round(rs * 0.68)) : rs,
        ts > 10 ? max(8, Math.round(ts * 0.58)) : ts,
        arc,
      ),
      c,
      b,
      x,
      y,
      z,
      rx,
      ry,
      rz,
    );
  }
  function lathe(c, b, pts, seg, x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0) {
    const v = pts.map(([px, py]) => new T.Vector2(px, py));
    push(new T.LatheGeometry(v, seg > 8 ? max(6, Math.round(seg * 0.58)) : seg), c, b, x, y, z, rx, ry, rz);
  }
  function extrude(c, b, shape, depth, curveSeg, x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0) {
    push(
      new T.ExtrudeGeometry(shape, { depth, bevelEnabled: false, curveSegments: min(curveSeg, 3) }),
      c,
      b,
      x,
      y,
      z,
      rx,
      ry,
      rz,
    );
  }
  function tube(c, b, curve, tSeg, r, rSeg = 6, closed = false) {
    push(new T.TubeGeometry(curve, max(10, Math.round(tSeg * 0.58)), r, max(4, rSeg - 1), closed), c, b);
  }
  function beamBetween(c, b, ax, ay, az, bx, by, bz, r, seg = 6) {
    const dx = bx - ax, dy = by - ay, dz = bz - az;
    const len = sqrt(dx * dx + dy * dy + dz * dz);
    if (len < 0.01) return;
    const g = new T.CylinderGeometry(r, r, len, seg);
    const dir = new T.Vector3(dx / len, dy / len, dz / len);
    const q = new T.Quaternion().setFromUnitVectors(new T.Vector3(0, 1, 0), dir);
    g.applyQuaternion(q);
    g.translate((ax + bx) * 0.5, (ay + by) * 0.5, (az + bz) * 0.5);
    push(g, c, b);
  }

  function flush(target, castShadow = false, receiveShadow = false) {
    const created = [];
    for (const key of BUCKETS) {
      const list = lists[key];
      if (!list.length) continue;
      const merged = mergeGeometries(list, false);
      for (const g of list) g.dispose();
      list.length = 0;
      if (!merged) continue;
      tracker.geo(merged);
      const mesh = new T.Mesh(merged, palette[key]);
      mesh.castShadow = castShadow && key !== "glow" && key !== "alpha" && key !== "matte";
      mesh.receiveShadow = receiveShadow && key !== "glow";
      if (key === "alpha") mesh.renderOrder = 2;
      target.add(mesh);
      created.push(mesh);
    }
    return created;
  }

  return {
    push,
    box,
    cyl,
    cone,
    sphere,
    ico,
    torus,
    lathe,
    extrude,
    tube,
    beamBetween,
    flush,
  };
}

/* ---------- procedural canvas textures ---------- */
function makeCanvasTex(tracker, w, h, draw, repX = 1, repY = 1) {
  const c = document.createElement("canvas");
  c.width = w;
  c.height = h;
  const ctx = c.getContext("2d");
  draw(ctx, w, h);
  const tex = new T.CanvasTexture(c);
  tex.colorSpace = T.SRGBColorSpace;
  tex.wrapS = T.RepeatWrapping;
  tex.wrapT = T.RepeatWrapping;
  tex.repeat.set(repX, repY);
  return tracker.tex(tex);
}

function addSidePlane(parent, tracker, xInner, width, zLen, y, mat, side) {
  const g = tracker.geo(new T.PlaneGeometry(width, zLen));
  g.rotateX(-PI / 2);
  const m = new T.Mesh(g, mat);
  m.position.set(side * (xInner + width * 0.5), y, -zLen * 0.5);
  m.receiveShadow = true;
  parent.add(m);
  return m;
}

function makeInstanced(parent, tracker, geo, mat, count, castShadow = false) {
  tracker.geo(geo);
  tracker.mat(mat);
  const im = new T.InstancedMesh(geo, mat, count);
  im.instanceMatrix.setUsage(T.DynamicDrawUsage);
  im.castShadow = castShadow;
  im.frustumCulled = false;
  parent.add(im);
  return im;
}

// Reusable scratch objects (zero per-frame allocations)
const _obj = new T.Object3D();
const _vA = new T.Vector3();
const _vB = new T.Vector3();
const _vC = new T.Vector3();
const _up = new T.Vector3(0, 1, 0);
const _col = new T.Color();
const _m4 = new T.Matrix4();

function setInst(im, idx, x, y, z, rx = 0, ry = 0, rz = 0, sx = 1, sy = 1, sz = 1) {
  _obj.position.set(x, y, z);
  _obj.rotation.set(rx, ry, rz);
  _obj.scale.set(sx, sy, sz);
  _obj.updateMatrix();
  im.setMatrixAt(idx, _obj.matrix);
}

function makeHorizonHills(kit, colorA, colorB, rng, yScale = 1, count = 18) {
  // Distant rolling silhouettes around both sides & flanking exit beyond |x| > 28
  for (let side of [-1, 1]) {
    for (let i = 0; i < count / 2; i++) {
      const z = -10 - rng() * 260;
      const dist = 78 + rng() * 145;
      const x = side * dist;
      const r = (26 + rng() * 44);
      const h = (16 + rng() * 34) * yScale;
      kit.ico(i % 2 ? colorA : colorB, "matte", 1, 1, x, h * 0.25 - 4, z, r, h, r * (0.9 + rng() * 0.5), rng() * PI);
    }
    // Exit flanking hills keeping |x| < 52 completely clear for the route exit
    for (let i = 0; i < 3; i++) {
      const r = 34 + rng() * 28;
      const x = side * (56 + r + i * 42 + rng() * 14);
      const z = -238 - rng() * 75;
      const h = (24 + rng() * 26) * yScale;
      kit.ico(i % 2 ? colorB : colorA, "matte", 1, 1, x, h * 0.28 - 4, z, r, h, r * 0.9, rng() * PI);
    }
  }
}

/* ==========================================================================
   0. AMUSEMENT PARK — Racing Looping Rollercoaster!
   ========================================================================== */
function buildAmusementPark(group, tracker) {
  const rng = makeRng(104729);
  const pal = createPalette(tracker, { glossRough: 0.18, metalRough: 0.26, metalMetal: 0.78 });
  const kit = makeKit(pal, tracker);
  const updates = [];
  const resets = [];

  const RED = 0xe63946,
    GOLD = 0xffbe0b,
    CREAM = 0xfff3d6,
    TEAL = 0x16b4b8,
    COBALT = 0x26489a,
    PINK = 0xff70a6,
    MINT = 0x52d1a0,
    WHITE = 0xffffff,
    GRASS = 0x3b9d59,
    WOOD = 0xb57c4b,
    STEEL = 0xcad6e8,
    DARK = 0x2a3147;

  // --- Side Ground: boardwalk apron + lush fairground grass to horizon ---
  const boardTex = makeCanvasTex(tracker, 256, 256, (ctx, w, h) => {
    ctx.fillStyle = "#c08552";
    ctx.fillRect(0, 0, w, h);
    for (let y = 0; y < h; y += 32) {
      ctx.fillStyle = y % 64 ? "#b47644" : "#ca8e59";
      ctx.fillRect(0, y, w, 30);
      ctx.fillStyle = "rgba(50,25,10,0.22)";
      ctx.fillRect(0, y + 30, w, 2);
    }
    for (let i = 0; i < 60; i++) {
      ctx.fillStyle = "rgba(255,235,200,0.08)";
      ctx.fillRect(rng() * w, rng() * h, 18 + rng() * 40, 2);
    }
  }, 1, 18);
  const boardMat = tracker.mat(new T.MeshStandardMaterial({ map: boardTex, roughness: 0.82 }));
  const grassMat = tracker.mat(new T.MeshStandardMaterial({ color: GRASS, roughness: 0.96 }));
  for (const s of [-1, 1]) {
    addSidePlane(group, tracker, 6, 9, LEN, -0.02, boardMat, s);
    addSidePlane(group, tracker, 15, 365, LEN, -0.03, grassMat, s);
    // Striped midway curb right outside road (-6..6)
    for (let z = -2; z > -LEN; z -= 8) {
      const c = floor(abs(z) / 8) % 2 ? RED : CREAM;
      kit.box(c, "gloss", 0.55, 0.34, 7.8, s * 6.45, 0.17, z - 4);
    }
  }
  makeHorizonHills(kit, 0x359150, 0x4fb16b, rng, 0.95, 16);

  // --- Entrance Midway Arch (z = -3) & Finish Exit Arch (z = -204) ---
  function buildParkArch(z, isExit) {
    const colA = isExit ? COBALT : RED;
    const colB = isExit ? GOLD : CREAM;
    for (const s of [-1, 1]) {
      const x = s * 8.6;
      kit.box(colA, "gloss", 2.4, 1.4, 2.4, x, 0.7, z);
      for (let k = 0; k < 7; k++) {
        kit.cyl(k % 2 ? colB : colA, "gloss", 0.92, 0.98, 2.0, 12, x, 2.4 + k * 2.0, z);
      }
      kit.cone(GOLD, "metal", 1.55, 3.2, 12, x, 17.8, z);
      kit.sphere(colA, "gloss", 0.42, 8, 8, x, 19.6, z);
      // Pennant mast
      kit.cyl(WHITE, "metal", 0.08, 0.1, 4.2, 6, x, 20.4, z);
      kit.cone(isExit ? TEAL : GOLD, "gloss", 0.75, 2.4, 3, x + s * 0.95, 21.8, z, 0, 0, -s * PI * 0.5);
    }
    // Overhead span strictly above y = 14.5
    kit.torus(colA, "gloss", 8.6, 0.72, 8, 28, PI, 0, 14.8, z);
    kit.torus(GOLD, "metal", 8.6, 0.24, 6, 28, PI, 0, 14.0, z);
    kit.box(colB, "gloss", 11.4, 2.0, 0.9, 0, 16.0, z);
    kit.box(colA, "gloss", 10.8, 1.45, 1.05, 0, 16.0, z);
    // Decorative scalloped banners under arch corners (still >= 13.5 over lane)
    if (isExit) {
      for (let k = -5; k <= 5; k++) {
        kit.box(k % 2 ? WHITE : DARK, "gloss", 0.95, 0.9, 1.15, k * 1.0, 16.0, z);
      }
    } else {
      for (let k = -3; k <= 3; k++) {
        kit.sphere(k % 2 ? GOLD : TEAL, "glow", 0.34, 8, 8, k * 1.5, 16.0, z + 0.62);
      }
    }
    // Star crown at peak
    kit.ico(GOLD, "metal", 1.35, 0, 0, 24.4, z, 1, 1, 0.45);
  }
  buildParkArch(-3, false);
  buildParkArch(-204, true);

  // --- Animated Marquee Chase Bulbs (entrance, exit & stalls) ---
  const bulbCoords = [];
  for (let i = 0; i <= 22; i++) {
    const a = (i / 22) * PI;
    bulbCoords.push([cos(a) * 8.6, 14.8 + sin(a) * 8.6, -2.25]);
    bulbCoords.push([cos(a) * 8.6, 14.8 + sin(a) * 8.6, -203.25]);
  }
  for (let z = -14; z > -196; z -= 16) {
    bulbCoords.push([-7.4, 5.4, z], [7.4, 5.4, z]);
  }
  const bulbs = makeInstanced(
    group,
    tracker,
    new T.IcosahedronGeometry(0.26, 0),
    new T.MeshBasicMaterial({ color: 0xffffff }),
    bulbCoords.length,
  );
  const bulbCols = [0xffe066, 0xff5e7e, 0x56f0ff, 0xffffff];
  for (let i = 0; i < bulbCoords.length; i++) {
    const [bx, by, bz] = bulbCoords[i];
    setInst(bulbs, i, bx, by, bz, 0, 0, 0, 1, 1, 1);
    bulbs.setColorAt(i, _col.set(bulbCols[i % bulbCols.length]));
  }
  bulbs.instanceMatrix.needsUpdate = true;
  if (bulbs.instanceColor) bulbs.instanceColor.needsUpdate = true;

  // --- Midway Lamps, Carnival Tents & Stalls along both sides ---
  const stallColors = [RED, TEAL, PINK, COBALT, GOLD, MINT];
  for (let z = -14, idx = 0; z > -196; z -= 16, idx++) {
    for (const s of [-1, 1]) {
      // Vintage boardwalk lamp post at |x| = 7.4
      kit.cyl(DARK, "metal", 0.12, 0.22, 5.0, 8, s * 7.4, 2.5, z);
      kit.sphere(CREAM, "glow", 0.34, 8, 8, s * 7.4, 5.2, z);
      kit.cone(RED, "gloss", 0.48, 0.35, 8, s * 7.4, 5.55, z);
      // Skip close booths where coaster stations/carousel sit
      const sx = s * (16 + (idx % 2) * 3.5);
      if (s === 1 && z < -30 && z > -56) continue;
      if (s === -1 && z < -70 && z > -112) continue;
      const sc = stallColors[(idx + (s > 0 ? 2 : 0)) % stallColors.length];
      if (idx % 3 === 0) {
        // Striped big-top tent
        kit.cyl(CREAM, "matte", 4.6, 5.0, 4.2, 10, sx, 2.1, z);
        for (let k = 0; k < 10; k++) {
          const a = (k / 10) * TAU;
          const a2 = ((k + 1) / 10) * TAU;
          const tri = new T.BufferGeometry();
          const p = new Float32Array([
            0, 8.6, 0,
            cos(a2) * 5.2, 4.1, sin(a2) * 5.2,
            cos(a) * 5.2, 4.1, sin(a) * 5.2,
          ]);
          tri.setAttribute("position", new T.BufferAttribute(p, 3));
          tri.computeVertexNormals();
          kit.push(tri, k % 2 ? CREAM : sc, "gloss", sx, 0, z);
        }
        kit.cyl(GOLD, "metal", 0.08, 0.12, 2.2, 6, sx, 9.4, z);
        kit.sphere(RED, "gloss", 0.35, 8, 8, sx, 10.6, z);
      } else {
        // Classic game booth / popcorn stand
        kit.box(CREAM, "matte", 4.6, 2.6, 5.6, sx, 1.3, z);
        kit.box(sc, "gloss", 5.2, 0.65, 6.2, sx, 2.75, z);
        kit.cone(sc, "gloss", 4.4, 2.3, 4, sx, 4.8, z, 0, PI * 0.25, 0);
        // Striped awning facing track
        kit.box(RED, "gloss", 1.8, 0.2, 5.2, sx - s * 2.5, 3.35, z, 0, 0, s * 0.35);
        kit.box(CREAM, "gloss", 1.75, 0.22, 2.4, sx - s * 2.5, 3.36, z - 1.2, 0, 0, s * 0.35);
      }
    }
  }

  // --- Giant Hero Rollercoaster Track (left camelback -> real forward 360° loop -> overhead crossover -> right drop!) ---
  const heroPts = [
    [-12.2, 4.4, -2],
    [-11.4, 4.2, -16],
    [-11.0, 9.8, -34],
    [-11.0, 4.0, -52],
    [-11.8, 5.2, -68],
  ];
  // Real forward vertical clothoid loop (centered x = -14.8..-12.6, y = 19.0, z = -88, r = 11.8)
  const loopSegs = 20;
  for (let i = 0; i <= loopSegs; i++) {
    const u = i / loopSegs;
    const a = -PI * 0.5 + u * TAU;
    const lx = -16.8 + u * 4.4;
    const ly = 19.0 + sin(a) * 11.8;
    const lz = -88.0 - cos(a) * 11.8;
    heroPts.push([lx, ly, lz]);
  }
  heroPts.push(
    [-12.0, 11.2, -104],
    [-7.5, 19.6, -112],
    [0.0, 23.0, -118],
    [7.5, 19.6, -124],
    [12.0, 11.8, -133],
    [11.4, 5.0, -148],
    [11.2, 12.6, -170],
    [11.2, 4.6, -190],
    [12.4, 6.2, -206],
  );
  const heroCurve = new T.CatmullRomCurve3(
    heroPts.map(([x, y, z]) => new T.Vector3(x, y, z)),
    false,
    "catmullrom",
    0.5,
  );

  // Build smooth twist-free parallel-transport frames so cars genuinely invert through the vertical loop!
  function buildFrames(curve, count) {
    const pts = curve.getSpacedPoints(count);
    const tans = [];
    const rights = [];
    const ups = [];
    const worldUp = new T.Vector3(0, 1, 0);
    for (let i = 0; i <= count; i++) {
      const t = curve.getTangentAt(i / count).normalize();
      tans.push(t);
      if (i === 0) {
        const r = new T.Vector3().crossVectors(t, worldUp).normalize();
        const u = new T.Vector3().crossVectors(r, t).normalize();
        rights.push(r);
        ups.push(u);
      } else {
        // Rotate previous frame minimally from previous tangent to new tangent
        const q = new T.Quaternion().setFromUnitVectors(tans[i - 1], t);
        const r = rights[i - 1].clone().applyQuaternion(q).normalize();
        const u = new T.Vector3().crossVectors(r, t).normalize();
        rights.push(r);
        ups.push(u);
      }
    }
    return { pts, tans, rights, ups };
  }
  const heroFrames = buildFrames(heroCurve, 220);

  function buildTrackFromFrames(frames, railHex, tieHex, supportHex, gauge = 0.92, withSupports = true) {
    const { pts, rights, ups } = frames;
    const samples = pts.length - 1;
    const leftPts = [], rightPts = [], spinePts = [];
    for (let i = 0; i <= samples; i++) {
      const p = pts[i], right = rights[i], up = ups[i];
      leftPts.push(p.clone().addScaledVector(right, -gauge));
      rightPts.push(p.clone().addScaledVector(right, gauge));
      spinePts.push(p.clone().addScaledVector(up, -0.58));

      if (i % 4 === 0) {
        kit.beamBetween(tieHex, "metal",
          leftPts[i].x, leftPts[i].y, leftPts[i].z,
          rightPts[i].x, rightPts[i].y, rightPts[i].z, 0.14, 5);
        kit.beamBetween(tieHex, "metal",
          leftPts[i].x, leftPts[i].y, leftPts[i].z,
          spinePts[i].x, spinePts[i].y, spinePts[i].z, 0.11, 5);
        kit.beamBetween(tieHex, "metal",
          rightPts[i].x, rightPts[i].y, rightPts[i].z,
          spinePts[i].x, spinePts[i].y, spinePts[i].z, 0.11, 5);
      }
      if (withSupports && i % 11 === 0 && abs(p.x) > 7.2 && p.y > 2.2) {
        const s = p.x >= 0 ? 1 : -1;
        kit.beamBetween(supportHex, "metal", p.x, p.y - 0.5, p.z, p.x + s * 1.4, 0, p.z - 0.9, 0.28, 6);
        kit.beamBetween(supportHex, "metal", p.x, p.y - 0.5, p.z, p.x + s * 1.4, 0, p.z + 0.9, 0.28, 6);
        if (p.y > 10) {
          kit.beamBetween(supportHex, "metal", p.x + s * 0.7, p.y * 0.5, p.z - 0.45, p.x + s * 0.7, p.y * 0.5, p.z + 0.45, 0.16, 5);
        }
      }
    }
    kit.tube(railHex, "gloss", new T.CatmullRomCurve3(leftPts), samples, 0.2, 6, false);
    kit.tube(railHex, "gloss", new T.CatmullRomCurve3(rightPts), samples, 0.2, 6, false);
    kit.tube(tieHex, "metal", new T.CatmullRomCurve3(spinePts), samples, 0.34, 7, false);
  }
  buildTrackFromFrames(heroFrames, RED, CREAM, WHITE, 0.92, true);

  // Rival Cobalt Coaster Loop on the right side (x = 16..22, forward vertical loop!)
  const rivalPts = [[17.5, 4.5, -56]];
  for (let i = 0; i <= 14; i++) {
    const u = i / 14;
    const a = -PI * 0.5 + u * TAU;
    rivalPts.push([17.5 + u * 3.8, 16.5 + sin(a) * 10.2, -84.0 - cos(a) * 10.2]);
  }
  rivalPts.push([21.4, 5.2, -104], [20.4, 13.5, -120], [19.6, 5.8, -138]);
  const rivalCurve = new T.CatmullRomCurve3(rivalPts.map(([x, y, z]) => new T.Vector3(x, y, z)), false, "catmullrom", 0.5);
  const rivalFrames = buildFrames(rivalCurve, 120);
  buildTrackFromFrames(rivalFrames, COBALT, GOLD, TEAL, 0.8, true);

  // --- Articulated Coaster Train Builder ---
  function makeCoasterTrain(carCount, bodyHex, trimHex, stripeHex) {
    const cars = [];
    for (let i = 0; i < carCount; i++) {
      const carG = new T.Group();
      const ck = makeKit(pal, tracker);
      const isLead = i === 0;
      ck.box(bodyHex, "gloss", 2.0, 1.05, 2.55, 0, 0.55, 0);
      ck.box(stripeHex, "gloss", 2.08, 0.26, 2.6, 0, 0.48, 0);
      ck.box(trimHex, "metal", 1.8, 0.22, 0.16, 0, 1.18, -0.35);
      // Aerodynamic nose + headlamp on lead car
      if (isLead) {
        ck.cone(bodyHex, "gloss", 1.12, 1.55, 10, 0, 0.6, 1.95, PI * 0.5, 0, 0);
        ck.sphere(0xfff8b5, "glow", 0.28, 8, 8, 0, 0.72, 2.55);
      }
      // Four steel wheel bogies hugging the rails
      for (const sx of [-0.92, 0.92]) {
        for (const sz of [-0.75, 0.75]) {
          ck.cyl(DARK, "metal", 0.28, 0.28, 0.22, 8, sx, 0.08, sz, 0, 0, PI * 0.5);
        }
      }
      // Tiny joyful riders with raised arms
      for (const rx of [-0.46, 0.46]) {
        const shirt = (i + (rx > 0 ? 1 : 0)) % 2 ? TEAL : GOLD;
        ck.box(shirt, "matte", 0.42, 0.52, 0.34, rx, 1.25, -0.2);
        ck.sphere(0xffd7b5, "matte", 0.22, 7, 7, rx, 1.66, -0.2);
        ck.beamBetween(shirt, "matte", rx - 0.2, 1.38, -0.2, rx - 0.34, 2.02, -0.1, 0.07, 5);
        ck.beamBetween(shirt, "matte", rx + 0.2, 1.38, -0.2, rx + 0.34, 2.02, -0.1, 0.07, 5);
      }
      ck.flush(carG, true, false);
      group.add(carG);
      cars.push(carG);
    }
    return cars;
  }
  const heroCars = makeCoasterTrain(6, RED, GOLD, CREAM);
  const rivalCars = makeCoasterTrain(4, COBALT, GOLD, TEAL);

  function placeTrainOnFrames(cars, frames, headU, spacingU) {
    const n = frames.pts.length - 1;
    for (let i = 0; i < cars.length; i++) {
      const u = clamp(headU - i * spacingU, 0.002, 0.998);
      const idx = min(n, floor(u * n));
      const p = frames.pts[idx];
      const tan = frames.tans[idx];
      const right = frames.rights[idx];
      const up = frames.ups[idx];
      cars[i].position.copy(p).addScaledVector(up, 0.28);
      // Local +Z is nose of car, so use right x up x tan (right-handed basis matching forward=+Z)
      _vA.copy(right).negate();
      _m4.makeBasis(_vA, up, tan);
      cars[i].quaternion.setFromRotationMatrix(_m4);
    }
  }

  // Coaster trailing sparkle particles
  const SPARK_N = 90;
  const sparks = makeInstanced(
    group,
    tracker,
    new T.OctahedronGeometry(0.24, 0),
    new T.MeshBasicMaterial({ color: 0xffffff }),
    SPARK_N,
  );
  const sparkCols = [GOLD, 0xff6e9c, 0x5ff4ff, CREAM];
  for (let i = 0; i < SPARK_N; i++) {
    sparks.setColorAt(i, _col.set(sparkCols[i % sparkCols.length]));
  }
  if (sparks.instanceColor) sparks.instanceColor.needsUpdate = true;

  // --- Giant Ferris Wheel (x = -44, z = -132, radius 20, center y = 25) ---
  const ferrisBase = new T.Group();
  ferrisBase.position.set(-44, 0, -132);
  ferrisBase.rotation.y = 0.42;
  group.add(ferrisBase);
  const fBaseKit = makeKit(pal, tracker);
  for (const zs of [-3.4, 3.4]) {
    fBaseKit.beamBetween(WHITE, "metal", -11, 0, zs, 0, 25, zs, 0.72, 8);
    fBaseKit.beamBetween(WHITE, "metal", 11, 0, zs, 0, 25, zs, 0.72, 8);
    fBaseKit.beamBetween(TEAL, "metal", -6, 12, zs, 6, 12, zs, 0.36, 6);
  }
  fBaseKit.box(RED, "gloss", 26, 1.4, 9.6, 0, 0.7, 0);
  fBaseKit.flush(ferrisBase, false, false);

  const ferrisRotor = new T.Group();
  ferrisRotor.position.set(0, 25, 0);
  ferrisBase.add(ferrisRotor);
  const fRotKit = makeKit(pal, tracker);
  for (const zs of [-2.0, 2.0]) {
    fRotKit.torus(WHITE, "metal", 19.5, 0.42, 6, 40, TAU, 0, 0, zs);
    fRotKit.torus(GOLD, "glow", 16.0, 0.2, 5, 32, TAU, 0, 0, zs);
  }
  const GONDOLAS = 14;
  for (let i = 0; i < GONDOLAS; i++) {
    const a = (i / GONDOLAS) * TAU;
    const gx = cos(a) * 19.5, gy = sin(a) * 19.5;
    fRotKit.beamBetween(RED, "metal", 0, 0, -2.0, gx, gy, -2.0, 0.14, 5);
    fRotKit.beamBetween(RED, "metal", 0, 0, 2.0, gx, gy, 2.0, 0.14, 5);
    fRotKit.beamBetween(GOLD, "metal", gx, gy, -2.0, gx, gy, 2.0, 0.18, 5);
  }
  fRotKit.cyl(GOLD, "metal", 1.8, 1.8, 5.4, 14, 0, 0, 0, PI * 0.5, 0, 0);
  fRotKit.flush(ferrisRotor, false, false);

  const gondolas = [];
  const gColors = [RED, TEAL, GOLD, PINK, MINT, COBALT];
  for (let i = 0; i < GONDOLAS; i++) {
    const a = (i / GONDOLAS) * TAU;
    const gg = new T.Group();
    gg.position.set(cos(a) * 19.5, sin(a) * 19.5, 0);
    const gk = makeKit(pal, tracker);
    gk.box(gColors[i % gColors.length], "gloss", 2.3, 2.0, 2.5, 0, -2.1, 0);
    gk.box(CREAM, "gloss", 2.45, 0.35, 2.65, 0, -1.0, 0);
    gk.cyl(DARK, "metal", 0.1, 0.1, 1.3, 5, 0, -0.55, 0);
    gk.flush(gg, false, false);
    ferrisRotor.add(gg);
    gondolas.push(gg);
  }

  // --- Carousel Pavilion (x = 26, z = -42) ---
  const carG = new T.Group();
  carG.position.set(26, 0, -42);
  group.add(carG);
  const ck = makeKit(pal, tracker);
  ck.cyl(CREAM, "matte", 8.6, 9.0, 0.9, 16, 0, 0.45, 0);
  ck.cyl(GOLD, "metal", 1.2, 1.4, 6.2, 12, 0, 3.8, 0);
  for (let i = 0; i < 12; i++) {
    const a = (i / 12) * TAU;
    const a2 = ((i + 1) / 12) * TAU;
    const tri = new T.BufferGeometry();
    tri.setAttribute("position", new T.BufferAttribute(new Float32Array([
      0, 12.2, 0,
      cos(a2) * 9.5, 6.8, sin(a2) * 9.5,
      cos(a) * 9.5, 6.8, sin(a) * 9.5,
    ]), 3));
    tri.computeVertexNormals();
    ck.push(tri, i % 2 ? CREAM : RED, "gloss");
    ck.box(i % 2 ? GOLD : TEAL, "gloss", 5.0, 0.95, 0.4, cos(a + 0.26) * 8.9, 6.45, sin(a + 0.26) * 8.9, 0, -(a + 0.26) + PI * 0.5, 0);
  }
  ck.cone(GOLD, "metal", 0.65, 2.2, 8, 0, 13.2, 0);
  ck.flush(carG, true, false);

  const carSpin = new T.Group();
  carG.add(carSpin);
  const horses = [];
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * TAU;
    const hg = new T.Group();
    hg.position.set(cos(a) * 6.0, 0.9, sin(a) * 6.0);
    hg.rotation.y = -a;
    const hk = makeKit(pal, tracker);
    hk.cyl(GOLD, "metal", 0.08, 0.08, 5.8, 6, 0, 2.9, 0);
    const hc = [WHITE, PINK, GOLD, TEAL][i % 4];
    hk.box(hc, "gloss", 0.72, 0.95, 2.1, 0, 1.85, 0);
    hk.box(hc, "gloss", 0.46, 1.0, 0.65, 0, 2.45, 0.85, 0.4, 0, 0);
    hk.box(RED, "gloss", 0.82, 0.22, 0.9, 0, 2.38, -0.05);
    hk.flush(hg, false, false);
    carSpin.add(hg);
    horses.push(hg);
  }

  // --- Drop Tower (x = 40, z = -158, height 56m) ---
  const dtG = new T.Group();
  dtG.position.set(40, 0, -158);
  group.add(dtG);
  const dtk = makeKit(pal, tracker);
  for (let y = 0; y < 52; y += 5.2) {
    dtk.box(floor(y / 5.2) % 2 ? CREAM : RED, "metal", 3.4, 5.2, 3.4, 0, y + 2.6, 0);
  }
  dtk.cyl(GOLD, "metal", 0.4, 1.9, 6.2, 10, 0, 55.1, 0);
  dtk.sphere(0xffe066, "glow", 0.85, 10, 10, 0, 58.6, 0);
  dtk.flush(dtG, false, false);

  const dropRing = new T.Group();
  const drk = makeKit(pal, tracker);
  drk.torus(COBALT, "gloss", 3.8, 0.7, 8, 18, TAU, 0, 0, 0, PI * 0.5, 0, 0);
  drk.torus(GOLD, "glow", 3.8, 0.18, 6, 18, TAU, 0, 0.65, 0, PI * 0.5, 0, 0);
  drk.flush(dropRing, false, false);
  dtG.add(dropRing);

  // --- Drifting Festival Hot-Air Balloons (distant sky life) ---
  const balloons = [];
  const balCols = [[RED, CREAM], [TEAL, GOLD], [PINK, WHITE], [COBALT, GOLD]];
  for (let i = 0; i < 4; i++) {
    const bg = new T.Group();
    const bk = makeKit(pal, tracker);
    const [c1, c2] = balCols[i];
    bk.sphere(c1, "gloss", 4.6, 14, 12, 0, 4.4, 0, 1, 1.18, 1);
    bk.torus(c2, "gloss", 4.65, 0.35, 6, 18, TAU, 0, 4.6, 0, PI * 0.5, 0, 0);
    bk.box(WOOD, "matte", 2.0, 1.4, 2.0, 0, -1.2, 0);
    bk.beamBetween(DARK, "metal", -0.9, -0.5, -0.9, -1.4, 1.4, -1.4, 0.06, 4);
    bk.beamBetween(DARK, "metal", 0.9, -0.5, 0.9, 1.4, 1.4, 1.4, 0.06, 4);
    bk.flush(bg, false, false);
    const bx = i % 2 ? 48 + i * 10 : -52 - i * 8;
    const bz = -36 - i * 44;
    const by = 26 + (i % 2) * 8;
    bg.position.set(bx, by, bz);
    bg.userData = { by, phase: i * 1.7 };
    group.add(bg);
    balloons.push(bg);
  }

  kit.flush(group, true, true);

  function applyState(d, t) {
    // Coaster races right alongside the rider (d = -20..210) so the hero train loops in full view!
    const riderU = clamp((d + 28) / 238, 0.02, 0.98);
    const cruiseU = 0.08 + ((t * 0.14) % 0.84);
    const blend = smoothstep(d, -55, -5) * (1 - smoothstep(d, 202, 232));
    const heroU = lerp(cruiseU, riderU, blend);
    placeTrainOnFrames(heroCars, heroFrames, heroU, 0.0145);

    const rivalU = (t * 0.24 + 0.15) % 1;
    placeTrainOnFrames(rivalCars, rivalFrames, rivalU, 0.032);

    // Trailing sparkles behind hero coaster lead car
    for (let i = 0; i < SPARK_N; i++) {
      const life = ((t * 2.2 + i / SPARK_N) % 1);
      const trailU = clamp(heroU - life * 0.095, 0.002, 0.998);
      const p = heroCurve.getPointAt(trailU);
      const ang = i * 2.399 + t * 4;
      const spread = 0.5 + life * 2.2;
      const sc = (1 - life) * (0.65 + 0.55 * sin(t * 9 + i));
      setInst(
        sparks,
        i,
        p.x + cos(ang) * spread,
        p.y + sin(ang * 1.3) * spread * 0.8 + life * 1.6,
        p.z + sin(ang) * spread,
        t * 3 + i,
        t * 2,
        0,
        sc,
        sc,
        sc,
      );
    }
    sparks.instanceMatrix.needsUpdate = true;

    // Ferris wheel & upright hanging gondolas
    ferrisRotor.rotation.z = t * 0.2;
    for (let i = 0; i < gondolas.length; i++) {
      gondolas[i].rotation.z = -ferrisRotor.rotation.z + sin(t * 1.4 + i) * 0.06;
    }

    // Carousel rotation & bobbing horses
    carSpin.rotation.y = t * 0.75;
    for (let i = 0; i < horses.length; i++) {
      horses[i].position.y = 0.9 + 0.55 * sin(t * 3.1 + i * 1.57);
    }

    // Drop tower cycle: climb -> suspense hold -> plunge -> bounce brake
    const cyc = (t * 0.16) % 1;
    let dy;
    if (cyc < 0.52) dy = 4 + (cyc / 0.52) * 44;
    else if (cyc < 0.72) dy = 48;
    else if (cyc < 0.82) {
      const f = (cyc - 0.72) / 0.1;
      dy = 48 - f * f * 44;
    } else {
      const b = (cyc - 0.82) / 0.18;
      dy = 4 + sin(b * PI) * 2.2 * (1 - b);
    }
    dropRing.position.y = dy;

    // Marquee chase bulbs twinkle
    for (let i = 0; i < bulbCoords.length; i++) {
      const wave = 0.7 + 0.65 * max(0, sin(t * 8 - i * 0.55));
      const [bx, by, bz] = bulbCoords[i];
      setInst(bulbs, i, bx, by, bz, 0, 0, 0, wave, wave, wave);
    }
    bulbs.instanceMatrix.needsUpdate = true;

    // Balloons bob
    for (const bg of balloons) {
      bg.position.y = bg.userData.by + sin(t * 0.6 + bg.userData.phase) * 2.2;
      bg.rotation.y = sin(t * 0.25 + bg.userData.phase) * 0.2;
    }
  }

  updates.push(applyState);
  resets.push(() => applyState(0, 0));
  applyState(0, 0);
  return { updates, resets };
}

/* ==========================================================================
   1. CHOCOLATE FACTORY — Molten Chocolate & Candy Machines!
   ========================================================================== */
function buildChocolateFactory(group, tracker) {
  const rng = makeRng(219313);
  const pal = createPalette(tracker, { glossRough: 0.14, metalRough: 0.28, metalMetal: 0.82, alphaOpacity: 0.42 });
  const kit = makeKit(pal, tracker);
  const updates = [];
  const resets = [];

  const COCOA = 0x4b2718,
    DARK_CHOC = 0x2f160c,
    CARAMEL = 0xd9822b,
    COPPER = 0xc87243,
    BRASS = 0xe8b347,
    BRICK = 0x844438,
    STRAW = 0xff6f91,
    MINT = 0x7be0be,
    LEMON = 0xffda4a,
    BLUEB = 0x5da9ff,
    CREAM = 0xfff5eb,
    RED = 0xe03e4d;

  // --- Animated Molten Chocolate River + Checkered Factory Walkway ---
  const chocoTex = makeCanvasTex(tracker, 256, 256, (ctx, w, h) => {
    ctx.fillStyle = "#3f1f12";
    ctx.fillRect(0, 0, w, h);
    for (let i = 0; i < 18; i++) {
      const x = (i / 18) * w;
      ctx.strokeStyle = i % 2 ? "rgba(122,64,34,0.65)" : "rgba(217,130,43,0.28)";
      ctx.lineWidth = 8 + (i % 3) * 6;
      ctx.beginPath();
      for (let y = 0; y <= h; y += 16) {
        ctx.lineTo(x + sin((y / h) * TAU + i * 0.9) * 18, y);
      }
      ctx.stroke();
    }
    for (let i = 0; i < 40; i++) {
      ctx.fillStyle = "rgba(255,215,170,0.13)";
      ctx.beginPath();
      ctx.arc(rng() * w, rng() * h, 4 + rng() * 14, 0, TAU);
      ctx.fill();
    }
  }, 1.2, 10);
  const chocoMat = tracker.mat(
    new T.MeshStandardMaterial({
      map: chocoTex,
      roughness: 0.14,
      metalness: 0.18,
      emissive: new T.Color(0x2d1208),
      emissiveIntensity: 0.35,
    }),
  );
  const tileTex = makeCanvasTex(tracker, 256, 256, (ctx, w, h) => {
    const s = 64;
    for (let y = 0; y < h; y += s) {
      for (let x = 0; x < w; x += s) {
        ctx.fillStyle = ((x / s + y / s) % 2) ? "#f3e2d0" : "#704233";
        ctx.fillRect(x, y, s, s);
      }
    }
  }, 24, 16);
  const tileMat = tracker.mat(new T.MeshStandardMaterial({ map: tileTex, roughness: 0.65 }));

  for (const s of [-1, 1]) {
    addSidePlane(group, tracker, 6, 11.5, LEN, -0.05, chocoMat, s);
    addSidePlane(group, tracker, 17.5, 362, LEN, -0.01, tileMat, s);
    // Copper curb rails along road edge and outer river bank
    kit.box(COPPER, "metal", 0.55, 0.42, LEN, s * 6.3, 0.21, -LEN * 0.5);
    kit.box(BRASS, "metal", 0.75, 0.68, LEN, s * 17.5, 0.34, -LEN * 0.5);
    for (let z = -8; z > -LEN; z -= 16) {
      kit.cyl(BRASS, "metal", 0.32, 0.36, 1.35, 8, s * 17.5, 0.68, z);
      kit.sphere(STRAW, "gloss", 0.34, 8, 8, s * 17.5, 1.5, z);
    }
  }
  makeHorizonHills(kit, 0x6b3c2c, 0x8b5239, rng, 0.85, 14);

  // --- Distant Brick Factory Silos & Candy-Cane Chimneys ---
  for (const s of [-1, 1]) {
    for (let i = 0; i < 6; i++) {
      const z = -18 - i * 32 - rng() * 8;
      const x = s * (42 + rng() * 24);
      const h = 24 + rng() * 22;
      kit.box(BRICK, "matte", 18, h, 22, x, h * 0.5, z);
      kit.box(COPPER, "metal", 19.2, 1.8, 23.2, x, h + 0.5, z);
      // Warm arched factory windows
      for (let wz = -6; wz <= 6; wz += 6) {
        kit.box(LEMON, "glow", 0.4, 4.2, 2.8, x - s * 9.05, h * 0.55, z + wz);
      }
      // Tall striped chimney stack
      const cx = x + s * 2, cz = z + 4;
      for (let k = 0; k < 6; k++) {
        kit.cyl(k % 2 ? CREAM : RED, "gloss", 1.85 - k * 0.12, 2.0 - k * 0.12, 3.8, 12, cx, h + 2.5 + k * 3.8, cz);
      }
    }
  }

  // --- Entrance & Exit Chocolate Gear Portals (clear y >= 14.2) ---
  const cogs = [];
  function makeGear(x, y, z, r, teeth, hex, speed, axis = "z") {
    const gg = new T.Group();
    gg.position.set(x, y, z);
    const gk = makeKit(pal, tracker);
    gk.torus(hex, "metal", r, r * 0.18, 6, 20, TAU);
    gk.cyl(BRASS, "metal", r * 0.3, r * 0.3, r * 0.36, 10, 0, 0, 0, PI * 0.5, 0, 0);
    for (let i = 0; i < teeth; i++) {
      const a = (i / teeth) * TAU;
      gk.box(hex, "metal", r * 0.24, r * 0.38, r * 0.26, cos(a) * r * 1.12, sin(a) * r * 1.12, 0, 0, 0, a - PI * 0.5);
      if (i % 3 === 0) gk.beamBetween(hex, "metal", 0, 0, 0, cos(a) * r, sin(a) * r, 0, r * 0.08, 5);
    }
    gk.flush(gg, false, false);
    group.add(gg);
    cogs.push({ g: gg, speed, axis });
  }

  function buildFactoryArch(z, isExit) {
    for (const s of [-1, 1]) {
      // Candy-cane columns outside |x| = 8.4
      for (let k = 0; k < 8; k++) {
        kit.cyl(k % 2 ? CREAM : (isExit ? MINT : RED), "gloss", 1.05, 1.1, 1.85, 12, s * 8.4, 0.92 + k * 1.85, z);
      }
      kit.cyl(BRASS, "metal", 1.65, 1.45, 0.95, 12, s * 8.4, 15.6, z);
      makeGear(s * 11.4, 14.5, z + 0.9, 2.7, 10, BRASS, s * 0.8);
      makeGear(s * 14.8, 11.2, z + 0.5, 2.0, 8, COPPER, -s * 1.15);
    }
    // Overhead beam with dripping chocolate glaze (bottom strictly >= 14.3)
    kit.box(COCOA, "gloss", 19.6, 2.8, 2.4, 0, 16.5, z);
    kit.box(BRASS, "metal", 20.2, 0.45, 2.6, 0, 17.95, z);
    for (let dx = -8.0; dx <= 8.0; dx += 1.6) {
      const dh = 0.65 + (abs(sin(dx * 1.7 + z)) * 0.9);
      kit.cyl(DARK_CHOC, "gloss", 0.42, 0.16, dh, 8, dx, 15.1 - dh * 0.5, z + 1.18);
      kit.sphere(DARK_CHOC, "gloss", 0.24, 7, 7, dx, 15.1 - dh, z + 1.18);
    }
    // Crown mint swirl / gold emblem
    kit.cyl(isExit ? MINT : STRAW, "gloss", 2.2, 2.2, 0.5, 16, 0, 19.8, z, PI * 0.5, 0, 0);
    kit.torus(CREAM, "gloss", 2.2, 0.3, 6, 18, TAU, 0, 19.8, z);
  }
  buildFactoryArch(-3, false);
  buildFactoryArch(-204, true);

  // --- Candy Vat Towers, Spinning Lollipop Turbines & Overhead Copper Pipes ---
  const syrupColors = [STRAW, LEMON, MINT, BLUEB, CARAMEL];
  const vatSpecs = [
    [-22, -26, 0], [22, -28, 1],
    [-22, -62, 2], [22, -64, 3],
    [-22, -140, 4], [22, -142, 0],
    [-22, -174, 1], [22, -176, 2],
  ];
  for (let i = 0; i < vatSpecs.length; i++) {
    const [vx, vz, ci] = vatSpecs[i];
    const col = syrupColors[ci];
    // Steel support base + copper cap + transparent glass vat housing
    kit.cyl(COPPER, "metal", 4.6, 5.1, 2.6, 14, vx, 1.3, vz);
    kit.cyl(col, "gloss", 3.9, 3.9, 10.5, 14, vx, 7.6, vz);
    kit.cyl(CREAM, "alpha", 4.45, 4.45, 11.4, 14, vx, 7.9, vz);
    kit.cyl(BRASS, "metal", 4.8, 4.5, 1.3, 14, vx, 13.8, vz);
    kit.cone(COPPER, "metal", 4.7, 3.8, 14, vx, 16.3, vz);
    // Brass pressure flange bands
    for (const fy of [4.2, 7.8, 11.4]) {
      kit.torus(BRASS, "metal", 4.55, 0.2, 6, 18, TAU, vx, fy, vz, PI * 0.5, 0, 0);
    }
    // Overhead copper pipe bridge every pair (clear height y = 16.5..18.5)
    if (i % 2 === 0) {
      kit.beamBetween(COPPER, "metal", vx, 16.0, vz, -vx, 16.0, vz - 2, 0.92, 10);
      for (let px = -14; px <= 14; px += 7) {
        kit.torus(BRASS, "metal", 1.05, 0.16, 6, 12, TAU, px, 16.0, vz - 1, 0, PI * 0.5, 0);
      }
    }
  }

  // Spinning Peppermint Lollipop Turbines lining the river banks
  const turbines = [];
  for (let z = -34; z > -190; z -= 26) {
    if (abs(z + 104) < 16) continue;
    for (const s of [-1, 1]) {
      kit.cyl(COPPER, "metal", 0.5, 0.65, 9.5, 8, s * 18.6, 4.75, z);
      const lg = new T.Group();
      lg.position.set(s * 18.2, 9.6, z);
      const lk = makeKit(pal, tracker);
      for (let k = 0; k < 8; k++) {
        const a = (k / 8) * TAU;
        const a2 = ((k + 1) / 8) * TAU;
        const sc = k % 2 ? CREAM : (z % 52 === 0 ? MINT : RED);
        const tri = new T.BufferGeometry();
        tri.setAttribute("position", new T.BufferAttribute(new Float32Array([
          0.28, 0, 0,
          0.28, cos(a) * 3.1, sin(a) * 3.1,
          0.28, cos(a2) * 3.1, sin(a2) * 3.1,
        ]), 3));
        tri.computeVertexNormals();
        lk.push(tri, sc, "gloss");
        const backTri = new T.BufferGeometry();
        backTri.setAttribute("position", new T.BufferAttribute(new Float32Array([
          -0.28, 0, 0,
          -0.28, cos(a2) * 3.1, sin(a2) * 3.1,
          -0.28, cos(a) * 3.1, sin(a) * 3.1,
        ]), 3));
        backTri.computeVertexNormals();
        lk.push(backTri, sc, "gloss");
        lk.box(CREAM, "gloss", 0.56, 0.55, 0.55, 0, cos(a) * 3.0, sin(a) * 3.0, a, 0, 0);
      }
      lk.torus(BRASS, "metal", 3.1, 0.22, 6, 18, TAU, 0, 0, 0, 0, PI * 0.5, 0);
      lk.flush(lg, false, false);
      group.add(lg);
      turbines.push({ g: lg, speed: s * (1.2 + (abs(z) % 3) * 0.3) });
    }
  }

  // --- Floating Marshmallows, Wafer Rafts & Chocolate Bubbles ---
  const FLOAT_N = 32;
  const floaters = makeInstanced(
    group,
    tracker,
    new T.CylinderGeometry(0.95, 0.95, 0.72, 7),
    new T.MeshStandardMaterial({ color: 0xffffff, roughness: 0.78 }),
    FLOAT_N,
  );
  const floatData = [];
  for (let i = 0; i < FLOAT_N; i++) {
    const s = i % 2 ? 1 : -1;
    const x = s * (8.2 + rng() * 6.8);
    const z0 = -rng() * LEN;
    const isWafer = i % 4 === 0;
    floaters.setColorAt(i, _col.set(isWafer ? 0xe6a85c : CREAM));
    floatData.push({ x, z0, s, speed: 3.4 + rng() * 2.2, isWafer, phase: rng() * TAU });
  }
  if (floaters.instanceColor) floaters.instanceColor.needsUpdate = true;

  const BUB_N = 48;
  const bubbles = makeInstanced(
    group,
    tracker,
    new T.IcosahedronGeometry(0.45, 0),
    new T.MeshStandardMaterial({ color: 0xffffff, roughness: 0.14, metalness: 0.16 }),
    BUB_N,
  );
  const bubData = [];
  for (let i = 0; i < BUB_N; i++) {
    const s = i % 2 ? 1 : -1;
    const x = s * (7.2 + rng() * 8.6);
    const z = -6 - rng() * (LEN - 12);
    bubbles.setColorAt(i, _col.set(i % 5 === 0 ? CARAMEL : COCOA));
    bubData.push({ x, z, phase: rng(), rate: 0.45 + rng() * 0.55 });
  }
  if (bubbles.instanceColor) bubbles.instanceColor.needsUpdate = true;

  // --- SIGNATURE EVENT: Twin Tipping Molten Chocolate Cauldrons & Candy Press Gantry (z = -104) ---
  const cauldrons = [];
  for (const s of [-1, 1]) {
    // Support trunnion tower at |x| = 14.8
    kit.box(BRICK, "matte", 4.4, 18.5, 6.2, s * 16.5, 9.25, -104);
    kit.box(BRASS, "metal", 5.2, 1.2, 7.0, s * 16.5, 18.6, -104);
    // Side splash basin at |x| = 10.6 (outside lane & road edge!)
    kit.cyl(COPPER, "metal", 3.2, 2.5, 1.5, 14, s * 10.6, 0.75, -104);
    kit.cyl(DARK_CHOC, "gloss", 2.8, 2.8, 0.25, 14, s * 10.6, 1.48, -104);

    // Pivoting cauldron vat
    const piv = new T.Group();
    piv.position.set(s * 14.0, 19.6, -104);
    const vk = makeKit(pal, tracker);
    vk.lathe(COPPER, "metal", [
      [0.01, -3.2], [2.4, -3.0], [3.6, -1.8], [3.9, 0.6], [3.5, 2.8], [4.1, 3.2], [3.8, 3.6], [3.2, 3.0],
    ], 16);
    vk.cyl(DARK_CHOC, "gloss", 3.3, 3.3, 0.3, 14, 0, 2.75, 0);
    // Pouring spout pointing inward
    vk.box(BRASS, "metal", 2.0, 0.9, 2.2, -s * 3.8, 3.0, 0);
    vk.flush(piv, true, false);
    group.add(piv);

    // Cascading glossy chocolate ribbon (scales down into basin as cauldron tips!)
    const pourGeo = tracker.geo(new T.CylinderGeometry(0.62, 1.28, 19.5, 7));
    pourGeo.translate(0, -9.75, 0);
    const pourMesh = new T.Mesh(pourGeo, chocoMat);
    pourMesh.position.set(s * 10.7, 19.8, -104);
    group.add(pourMesh);

    // Rising side fountain geyser cone
    const geyGeo = tracker.geo(new T.CylinderGeometry(0.35, 1.25, 1, 7));
    geyGeo.translate(0, 0.5, 0);
    const geyMat = tracker.mat(new T.MeshStandardMaterial({ color: CARAMEL, roughness: 0.14, metalness: 0.12 }));
    const geyMesh = new T.Mesh(geyGeo, geyMat);
    geyMesh.position.set(s * 8.6, 0.1, -97);
    group.add(geyMesh);

    // Splash ring expanding at basin surface
    const ringGeo = tracker.geo(new T.TorusGeometry(1.6, 0.28, 5, 12));
    ringGeo.rotateX(PI * 0.5);
    const ringMesh = new T.Mesh(ringGeo, geyMat);
    ringMesh.position.set(s * 10.6, 1.65, -104);
    group.add(ringMesh);

    cauldrons.push({ s, piv, pourMesh, geyMesh, ringMesh });
  }

  // Overhead Candy-Press Gantry spanning at y >= 16.4
  kit.box(COPPER, "metal", 30.0, 2.2, 4.2, 0, 22.8, -104);
  kit.box(BRASS, "metal", 28.0, 0.8, 4.8, 0, 21.4, -104);
  const pressPistons = [];
  for (let px = -5.5; px <= 5.5; px += 5.5) {
    const pg = new T.Group();
    pg.position.set(px, 19.2, -104);
    const pk = makeKit(pal, tracker);
    pk.cyl(BRASS, "metal", 0.55, 0.55, 5.2, 8, 0, 2.0, 0);
    pk.cyl(STRAW, "gloss", 1.7, 1.9, 1.4, 12, 0, -0.6, 0);
    pk.flush(pg, false, false);
    group.add(pg);
    pressPistons.push(pg);
  }

  // Falling pastel candy sprinkles & golden cocoa sparks during the pour!
  const SPR_N = 180;
  const sprinkles = makeInstanced(
    group,
    tracker,
    new T.BoxGeometry(0.18, 0.48, 0.18),
    new T.MeshBasicMaterial({ color: 0xffffff }),
    SPR_N,
  );
  const sprCols = [STRAW, LEMON, MINT, BLUEB, CREAM, CARAMEL];
  for (let i = 0; i < SPR_N; i++) {
    sprinkles.setColorAt(i, _col.set(sprCols[i % sprCols.length]));
  }
  if (sprinkles.instanceColor) sprinkles.instanceColor.needsUpdate = true;

  kit.flush(group, true, true);

  function applyState(d, t) {
    // Scroll molten chocolate rivers toward camera
    chocoTex.offset.y = -t * 0.18;

    // Spin factory gears & peppermint lollipop turbines
    for (const c of cogs) c.g.rotation[c.axis] = t * c.speed;
    for (const tb of turbines) tb.g.rotation.x = t * tb.speed;

    // Floating marshmallows & wafer rafts drifting along rivers
    for (let i = 0; i < FLOAT_N; i++) {
      const fd = floatData[i];
      let z = (fd.z0 + t * fd.speed) % LEN;
      if (z > 0) z -= LEN;
      const bob = sin(t * 2.1 + fd.phase) * 0.1;
      setInst(
        floaters,
        i,
        fd.x + sin(t * 0.8 + fd.phase) * 0.35,
        0.18 + bob,
        z,
        sin(t * 1.3 + fd.phase) * 0.08,
        t * 0.35 * fd.s + fd.phase,
        cos(t * 1.1 + fd.phase) * 0.08,
        fd.isWafer ? 1.35 : 1.0,
        fd.isWafer ? 0.35 : 1.0,
        fd.isWafer ? 1.9 : 1.0,
      );
    }
    floaters.instanceMatrix.needsUpdate = true;

    // Bubbling chocolate pops
    for (let i = 0; i < BUB_N; i++) {
      const b = bubData[i];
      const u = (b.phase + t * b.rate) % 1;
      const sc = u < 0.75 ? sin((u / 0.75) * PI * 0.5) * 1.1 : (1 - (u - 0.75) / 0.25) * 1.1;
      setInst(bubbles, i, b.x, -0.05 + sc * 0.25, b.z, 0, 0, 0, sc, sc * 0.85, sc);
    }
    bubbles.instanceMatrix.needsUpdate = true;

    // Choreographed Cauldron Pour Event peaking cleanly around d = 104!
    const event = smoothstep(d, 48, 86) * (1 - smoothstep(d, 128, 170));
    const simmer = 0.28 + 0.1 * sin(t * 2.2);
    const pour = max(simmer, 0.28 + event * 0.72);
    for (const c of cauldrons) {
      c.piv.rotation.z = c.s * (0.22 + pour * 0.68);
      c.pourMesh.scale.set(0.45 + pour * 0.9, clamp(pour * 1.18, 0.2, 1.0), 0.45 + pour * 0.9);
      const gH = 1.6 + pour * 9.5 + sin(t * 7 + c.s) * (0.4 + event * 1.2);
      c.geyMesh.scale.set(0.6 + pour * 0.55, gH, 0.6 + pour * 0.55);
      const rWave = ((t * 1.6 + (c.s > 0 ? 0.5 : 0)) % 1);
      const rSc = 0.7 + rWave * (0.9 + pour * 1.1);
      c.ringMesh.scale.set(rSc, 1, rSc);
    }
    for (let i = 0; i < pressPistons.length; i++) {
      pressPistons[i].position.y = 18.6 + sin(t * (2.2 + event * 4.5) + i * 2.1) * (1.2 + event * 0.9);
    }

    // Rain of pastel candy sprinkles through the gantry
    for (let i = 0; i < SPR_N; i++) {
      const life = ((t * (0.28 + event * 0.45) + i / SPR_N) % 1);
      const sx = sin(i * 4.71 + t * 0.3) * 11.5;
      const sz = -94 - ((i * 7.3) % 20) + sin(t * 2 + i) * 1.2;
      const sy = 21.0 - life * 21.0;
      const sc = 0.55 + event * 0.95;
      setInst(sprinkles, i, sx, sy, sz, t * 4 + i, t * 3 + i * 0.7, t * 5, sc, sc, sc);
    }
    sprinkles.instanceMatrix.needsUpdate = true;
  }

  updates.push(applyState);
  resets.push(() => applyState(0, 0));
  applyState(0, 0);
  return { updates, resets };
}

/* ==========================================================================
   2. TOY WORKSHOP — Tiny Between Oversized Moving Toys!
   ========================================================================== */
function buildToyWorkshop(group, tracker) {
  const rng = makeRng(331157);
  const pal = createPalette(tracker, { glossRough: 0.24, metalRough: 0.24, metalMetal: 0.76 });
  const kit = makeKit(pal, tracker);
  const updates = [];
  const resets = [];

  const OAK = 0xc9935b,
    WALNUT = 0x6f4628,
    RED = 0xe84545,
    BLUE = 0x3293d8,
    YELLOW = 0xffcf33,
    GREEN = 0x42b86f,
    PINK = 0xff78a4,
    BRASS = 0xf4be37,
    IVORY = 0xfff8e8,
    DARK = 0x2c3040;

  // --- Oversized Warm Hardwood Plank Floor + Playmat Border ---
  const woodTex = makeCanvasTex(tracker, 512, 512, (ctx, w, h) => {
    ctx.fillStyle = "#c89259";
    ctx.fillRect(0, 0, w, h);
    for (let x = 0; x < w; x += 64) {
      ctx.fillStyle = (x / 64) % 2 ? "#c28b51" : "#d09b63";
      ctx.fillRect(x, 0, 62, h);
      ctx.fillStyle = "rgba(85,48,20,0.32)";
      ctx.fillRect(x + 62, 0, 2, h);
    }
    for (let i = 0; i < 120; i++) {
      ctx.fillStyle = "rgba(110,65,30,0.08)";
      ctx.fillRect(rng() * w, rng() * h, 4 + rng() * 6, 40 + rng() * 140);
    }
  }, 16, 10);
  const woodMat = tracker.mat(new T.MeshStandardMaterial({ map: woodTex, roughness: 0.72 }));
  const playCols = [RED, BLUE, YELLOW, GREEN];
  for (const s of [-1, 1]) {
    addSidePlane(group, tracker, 6, 374, LEN, -0.02, woodMat, s);
    // Bright puzzle playmat edge tiles
    for (let z = 0; z > -LEN; z -= 8) {
      const c = playCols[(floor(abs(z) / 8) + (s > 0 ? 2 : 0)) % 4];
      kit.box(c, "matte", 4.2, 0.16, 7.6, s * 8.3, 0.06, z - 4);
    }
  }

  // --- Giant Workshop Wall Shelves / Stacked Storybooks on Horizon ---
  const bookCols = [RED, BLUE, GREEN, YELLOW, PINK, WALNUT];
  for (const s of [-1, 1]) {
    for (let z = -12; z > -210; z -= 36) {
      const x = s * (68 + rng() * 20);
      // Giant wooden shelf unit leg
      kit.box(WALNUT, "matte", 14, 52, 10, x, 26, z);
      // Stacked colossal storybooks
      let by = 0;
      for (let b = 0; b < 3; b++) {
        const bh = 5 + rng() * 4;
        const bw = 22 + rng() * 12;
        const bd = 14 + rng() * 8;
        kit.box(bookCols[(b + floor(abs(z))) % bookCols.length], "matte", bw, bh, bd, x - s * 10, by + bh * 0.5, z + 10, 0, (rng() - 0.5) * 0.25, 0);
        kit.box(IVORY, "matte", bw - 1.2, bh - 0.9, bd - 0.4, x - s * 10, by + bh * 0.5, z + 10, 0, 0, 0);
        by += bh;
      }
    }
  }
  makeHorizonHills(kit, 0x9b6b43, 0xbb8758, rng, 0.75, 10);

  // --- Entrance Portal: Giant A-B-C Alphabet Blocks & Ruler Bridge (y >= 14.5) ---
  function makeBlock(c, letterC, size, x, y, z, ry = 0) {
    kit.box(c, "gloss", size, size, size, x, y, z, 0, ry, 0);
    kit.box(IVORY, "matte", size * 0.72, size * 0.72, size + 0.14, x, y, z, 0, ry, 0);
    kit.box(letterC, "gloss", size * 0.36, size * 0.46, size + 0.26, x, y, z, 0, ry, 0);
  }
  makeBlock(RED, YELLOW, 5.2, -9.8, 2.6, -3);
  makeBlock(BLUE, IVORY, 5.0, -9.8, 7.7, -3, 0.08);
  makeBlock(YELLOW, RED, 4.8, -9.8, 12.6, -3, -0.05);
  makeBlock(GREEN, IVORY, 5.2, 9.8, 2.6, -3);
  makeBlock(PINK, YELLOW, 5.0, 9.8, 7.7, -3, -0.06);
  makeBlock(BLUE, RED, 4.8, 9.8, 12.6, -3, 0.04);
  // Giant wooden ruler overhead
  kit.box(0xf5c856, "matte", 25.0, 2.2, 1.8, 0, 16.0, -3);
  for (let rx = -10.5; rx <= 10.5; rx += 1.5) {
    const tall = rx % 3 === 0 ? 1.1 : 0.65;
    kit.box(DARK, "matte", 0.18, tall, 1.94, rx, 15.0 + tall * 0.5, -3);
  }

  // Exit Portal: Toy Block Castle Gate + spinning pinwheels
  makeBlock(BLUE, YELLOW, 5.4, -9.6, 2.7, -204);
  makeBlock(RED, IVORY, 5.4, -9.6, 8.1, -204);
  makeBlock(YELLOW, BLUE, 5.0, -9.6, 13.3, -204);
  makeBlock(GREEN, IVORY, 5.4, 9.6, 2.7, -204);
  makeBlock(YELLOW, RED, 5.4, 9.6, 8.1, -204);
  makeBlock(RED, IVORY, 5.0, 9.6, 13.3, -204);
  kit.box(RED, "gloss", 24.4, 2.4, 2.6, 0, 16.2, -204);
  kit.cone(BLUE, "gloss", 3.2, 5.6, 10, -9.6, 18.6, -204);
  kit.cone(YELLOW, "gloss", 3.2, 5.6, 10, 9.6, 18.6, -204);

  // --- Skyscraper Colored Pencils, Stacking Rings, Dice & Teddy Bear ---
  const pencilCols = [RED, BLUE, YELLOW, GREEN, PINK];
  for (let z = -18, i = 0; z > -192; z -= 24, i++) {
    if (abs(z + 100) < 20) continue;
    for (const s of [-1, 1]) {
      const pc = pencilCols[(i + (s > 0 ? 2 : 0)) % pencilCols.length];
      const px = s * (12.5 + (i % 2) * 3.0);
      const tilt = s * (0.06 + (i % 3) * 0.04);
      // Giant pencil
      const ph = 15 + (i % 3) * 4;
      kit.cyl(pc, "gloss", 0.95, 0.95, ph, 6, px, ph * 0.5, z, 0, 0, tilt);
      kit.cone(0xf3d4a5, "matte", 0.96, 2.8, 6, px - tilt * ph * 0.55, ph + 1.1, z, 0, 0, tilt);
      kit.cone(pc, "gloss", 0.34, 1.0, 6, px - tilt * ph * 0.62, ph + 2.1, z, 0, 0, tilt);
      // Playful giant dice beside every other pencil
      if (i % 2 === 0) {
        const dx = s * 10.6;
        kit.box(IVORY, "gloss", 2.8, 2.8, 2.8, dx, 1.4, z + 5.5, 0, 0.4 * s, 0);
        kit.sphere(RED, "gloss", 0.32, 7, 7, dx - s * 1.4, 1.4, z + 5.5);
        kit.sphere(DARK, "gloss", 0.28, 7, 7, dx, 2.82, z + 5.5);
      } else {
        // Rainbow stacking rings pyramid
        const rx = s * 11.4, rz = z + 6;
        kit.cyl(OAK, "matte", 0.5, 0.5, 7.6, 8, rx, 3.8, rz);
        const rCols = [RED, YELLOW, GREEN, BLUE, PINK];
        for (let k = 0; k < 5; k++) {
          kit.torus(rCols[k], "gloss", 2.3 - k * 0.34, 0.52, 7, 16, TAU, rx, 0.55 + k * 1.05, rz, PI * 0.5, 0, 0);
        }
      }
    }
  }

  // Cozy giant sitting Teddy Bear silhouette on far left horizon
  const tx = -48, tz = -138;
  kit.sphere(0xa66e43, "matte", 9.0, 14, 12, tx, 9.0, tz, 1.0, 1.12, 0.9);
  kit.sphere(0xa66e43, "matte", 6.4, 14, 12, tx, 21.5, tz);
  kit.sphere(0xc99364, "matte", 3.0, 10, 10, tx + 4.4, 20.6, tz + 3.4);
  kit.sphere(0xa66e43, "matte", 2.3, 10, 10, tx - 4.0, 26.8, tz - 1.5);
  kit.sphere(0xa66e43, "matte", 2.3, 10, 10, tx + 4.0, 26.8, tz + 1.5);
  kit.sphere(DARK, "gloss", 0.85, 8, 8, tx + 6.8, 21.2, tz + 4.8);
  kit.box(RED, "gloss", 7.2, 2.2, 2.4, tx + 4.5, 16.0, tz + 3.8, 0, 0.8, 0);

  // --- Two Colossal Tin Wind-Up Robots (moving arms + spinning gold keys!) ---
  const robots = [];
  for (const [rx, rz, ryaw, colBody, colTrim] of [
    [-19, -46, 0.65, BLUE, YELLOW],
    [20, -152, -0.7, RED, BLUE],
  ]) {
    const rg = new T.Group();
    rg.position.set(rx, 0, rz);
    rg.rotation.y = ryaw;
    group.add(rg);
    const rk = makeKit(pal, tracker);
    // Feet & sturdy legs
    for (const lx of [-2.4, 2.4]) {
      rk.box(DARK, "metal", 3.2, 1.8, 4.6, lx, 0.9, 0.6);
      rk.cyl(colTrim, "metal", 1.15, 1.35, 6.2, 10, lx, 4.8, 0);
    }
    // Retro tin torso + chest gauge panel
    rk.box(colBody, "metal", 8.2, 9.2, 5.4, 0, 12.2, 0);
    rk.box(IVORY, "gloss", 5.2, 4.2, 0.6, 0, 12.6, 2.8);
    rk.sphere(RED, "glow", 0.72, 8, 8, -1.3, 13.4, 3.15);
    rk.sphere(0x69ff8d, "glow", 0.72, 8, 8, 1.3, 13.4, 3.15);
    rk.box(YELLOW, "glow", 3.6, 0.8, 0.25, 0, 11.4, 3.15);
    // Head + glowing eyes + antenna
    rk.box(colTrim, "metal", 5.4, 4.4, 4.4, 0, 19.6, 0);
    rk.sphere(0xfff599, "glow", 0.82, 10, 10, -1.35, 20.0, 2.2);
    rk.sphere(0xfff599, "glow", 0.82, 10, 10, 1.35, 20.0, 2.2);
    rk.cyl(BRASS, "metal", 0.18, 0.24, 3.6, 6, 0, 23.6, 0);
    rk.sphere(RED, "glow", 0.65, 8, 8, 0, 25.6, 0);
    rk.flush(rg, true, false);

    // Spinning wind-up key on back
    const keyG = new T.Group();
    keyG.position.set(0, 12.6, -3.4);
    const kk = makeKit(pal, tracker);
    kk.cyl(BRASS, "metal", 0.45, 0.45, 2.4, 8, 0, 0, -0.8, PI * 0.5, 0, 0);
    kk.torus(BRASS, "metal", 2.0, 0.48, 6, 16, TAU, -2.0, 0, -2.0);
    kk.torus(BRASS, "metal", 2.0, 0.48, 6, 16, TAU, 2.0, 0, -2.0);
    kk.flush(keyG, false, false);
    rg.add(keyG);

    // Swinging arms
    const arms = [];
    for (const s of [-1, 1]) {
      const ag = new T.Group();
      ag.position.set(s * 5.2, 15.6, 0);
      const ak = makeKit(pal, tracker);
      ak.cyl(BRASS, "metal", 0.9, 0.9, 7.6, 8, 0, -3.8, 0);
      ak.torus(colTrim, "metal", 1.45, 0.48, 6, 14, PI * 1.4, 0, -8.2, 0, 0, 0, PI * 0.8);
      ak.flush(ag, false, false);
      rg.add(ag);
      arms.push(ag);
    }
    robots.push({ keyG, arms, phase: rx > 0 ? 1.5 : 0 });
  }

  // --- Giant Wooden Toy Train Chugging on Side Oval (left x = -14..-32, z = -22..-72) ---
  const trainLoopPts = [
    [-14.5, 0.5, -24], [-14.5, 0.5, -62],
    [-22.0, 0.5, -72], [-30.0, 0.5, -62],
    [-30.0, 0.5, -24], [-22.0, 0.5, -16],
  ].map(([x, y, z]) => new T.Vector3(x, y, z));
  const trainCurve = new T.CatmullRomCurve3(trainLoopPts, true, "catmullrom", 0.5);
  kit.tube(WALNUT, "matte", trainCurve, 64, 0.4, 6, true);
  const toyTrainCars = [];
  const tCarCols = [RED, YELLOW, BLUE, GREEN];
  for (let i = 0; i < 4; i++) {
    const cg = new T.Group();
    const ck = makeKit(pal, tracker);
    const c = tCarCols[i];
    if (i === 0) {
      ck.box(DARK, "matte", 3.0, 1.0, 5.4, 0, 0.9, 0);
      ck.cyl(RED, "gloss", 1.35, 1.35, 3.6, 12, 0, 2.5, 0.7, PI * 0.5, 0, 0);
      ck.box(BLUE, "gloss", 2.9, 3.1, 2.2, 0, 2.8, -1.4);
      ck.cyl(YELLOW, "gloss", 0.72, 0.52, 1.8, 10, 0, 4.4, 1.7);
    } else {
      ck.box(c, "gloss", 2.8, 2.3, 4.6, 0, 2.0, 0);
    }
    for (const sx of [-1.5, 1.5]) {
      for (const sz of [-1.5, 1.5]) {
        ck.cyl(YELLOW, "gloss", 0.65, 0.65, 0.42, 10, sx, 0.65, sz, 0, 0, PI * 0.5);
      }
    }
    ck.flush(cg, true, false);
    group.add(cg);
    toyTrainCars.push(cg);
  }

  // --- SIGNATURE EVENT: Giant Jack-in-the-Box Surprise, Marching Soldiers & Swooping Biplane (z = -100) ---
  // Giant Rainbow Xylophone Overhead Arch (strictly above y = 15.0)
  const xyloCols = [RED, 0xff8c2b, YELLOW, GREEN, BLUE, 0x7b5de8, PINK];
  kit.box(WALNUT, "matte", 2.4, 16.4, 2.4, -10.4, 8.2, -102);
  kit.box(WALNUT, "matte", 2.4, 16.4, 2.4, 10.4, 8.2, -102);
  for (let i = 0; i < 7; i++) {
    const xz = -95.5 - i * 2.2;
    kit.box(xyloCols[i], "gloss", 23.0 - i * 0.5, 0.85, 1.65, 0, 16.8 + i * 0.25, xz);
  }

  // Jack-in-the-Box crate (x = -17.5, z = -100)
  const jackCrate = new T.Group();
  jackCrate.position.set(-17.5, 0, -100);
  group.add(jackCrate);
  const jck = makeKit(pal, tracker);
  jck.box(RED, "gloss", 10.5, 10.5, 10.5, 0, 5.25, 0);
  jck.box(YELLOW, "gloss", 10.8, 1.1, 10.8, 0, 1.0, 0);
  jck.box(YELLOW, "gloss", 10.8, 1.1, 10.8, 0, 9.8, 0);
  jck.box(BLUE, "gloss", 4.4, 4.4, 10.72, 0, 5.25, 0);
  jck.cyl(BRASS, "metal", 0.36, 0.36, 3.2, 8, 6.2, 5.4, 0, 0, 0, PI * 0.5);
  jck.flush(jackCrate, true, false);

  const jackLid = new T.Group();
  jackLid.position.set(-5.25, 10.5, 0);
  const jlk = makeKit(pal, tracker);
  jlk.box(YELLOW, "gloss", 11.0, 0.9, 11.0, 5.25, 0.45, 0);
  jlk.box(RED, "gloss", 9.6, 1.1, 9.6, 5.25, 0.55, 0);
  jlk.flush(jackLid, false, false);
  jackCrate.add(jackLid);

  const jackHead = new T.Group();
  jackHead.position.set(0, 8.0, 0);
  const jhk = makeKit(pal, tracker);
  jhk.sphere(IVORY, "gloss", 3.6, 12, 12, 0, 3.6, 0);
  jhk.sphere(RED, "gloss", 0.85, 8, 8, 3.3, 3.4, 0);
  jhk.sphere(DARK, "gloss", 0.45, 7, 7, 2.8, 4.6, -1.2);
  jhk.sphere(DARK, "gloss", 0.45, 7, 7, 2.8, 4.6, 1.2);
  // Jester two-horn cap + brass bells
  jhk.cone(RED, "gloss", 1.8, 5.2, 8, 0, 7.6, -2.1, -0.55, 0, 0);
  jhk.cone(BLUE, "gloss", 1.8, 5.2, 8, 0, 7.6, 2.1, 0.55, 0, 0);
  jhk.sphere(BRASS, "metal", 0.72, 8, 8, 0, 9.8, -4.3);
  jhk.sphere(BRASS, "metal", 0.72, 8, 8, 0, 9.8, 4.3);
  // Pleated neck ruff
  jhk.torus(YELLOW, "gloss", 3.6, 0.75, 6, 14, TAU, 0, 0.3, 0, PI * 0.5, 0, 0);
  jhk.flush(jackHead, true, false);
  jackCrate.add(jackHead);

  // Coiled spring segments scaling up beneath jackHead
  const springPts = [];
  for (let i = 0; i <= 40; i++) {
    const u = i / 40;
    const a = u * TAU * 4.5;
    springPts.push(new T.Vector3(cos(a) * 2.1, u * 1.0, sin(a) * 2.1));
  }
  const springGeo = tracker.geo(new T.TubeGeometry(new T.CatmullRomCurve3(springPts), 28, 0.34, 5, false));
  const springMesh = new T.Mesh(springGeo, pal.metal);
  springMesh.position.set(0, 8.0, 0);
  jackCrate.add(springMesh);

  // 5 Marching Giant Wooden Toy Soldiers (x = 13.5, z = -80..-124)
  const soldiers = [];
  for (let i = 0; i < 5; i++) {
    const sg = new T.Group();
    sg.position.set(13.8, 0, -80 - i * 10.5);
    sg.rotation.y = -PI * 0.5;
    const sk = makeKit(pal, tracker);
    sk.box(BLUE, "gloss", 2.6, 4.4, 2.2, 0, 5.2, 0);
    sk.box(RED, "gloss", 3.2, 5.0, 2.4, 0, 9.6, 0);
    sk.box(YELLOW, "metal", 3.3, 0.7, 2.55, 0, 8.2, 0);
    sk.sphere(0xffdfc2, "matte", 1.55, 10, 10, 0, 13.5, 0);
    sk.cyl(DARK, "matte", 1.75, 1.85, 3.6, 10, 0, 16.0, 0);
    sk.cyl(BRASS, "metal", 0.32, 0.14, 2.6, 8, 1.8, 12.8, 1.6, PI * 0.42, 0, 0);
    sk.flush(sg, true, false);
    group.add(sg);

    const legs = [];
    for (const lx of [-0.75, 0.75]) {
      const lg = new T.Group();
      lg.position.set(lx, 5.0, 0);
      const lmk = makeKit(pal, tracker);
      lmk.cyl(DARK, "gloss", 0.65, 0.65, 4.6, 8, 0, -2.3, 0);
      lmk.box(DARK, "gloss", 1.3, 0.8, 2.2, 0, -4.6, 0.5);
      lmk.flush(lg, false, false);
      sg.add(lg);
      legs.push(lg);
    }
    soldiers.push({ g: sg, legs, i });
  }

  // Swooping Giant Wooden Toy Biplane
  const plane = new T.Group();
  const plk = makeKit(pal, tracker);
  plk.cyl(RED, "gloss", 1.15, 0.65, 7.6, 10, 0, 0, 0, PI * 0.5, 0, 0);
  plk.box(YELLOW, "gloss", 12.4, 0.28, 1.9, 0, 1.55, 1.2);
  plk.box(YELLOW, "gloss", 12.4, 0.28, 1.9, 0, -0.75, 1.2);
  plk.box(BLUE, "gloss", 4.6, 0.25, 1.4, 0, 0.35, -3.4);
  plk.box(RED, "gloss", 0.25, 2.2, 1.5, 0, 1.2, -3.4);
  plk.flush(plane, true, false);
  const prop = new T.Group();
  prop.position.set(0, 0, 4.0);
  const prk = makeKit(pal, tracker);
  prk.box(BRASS, "metal", 4.4, 0.42, 0.16, 0, 0, 0);
  prk.sphere(RED, "gloss", 0.46, 8, 8, 0, 0, 0.1);
  prk.flush(prop, false, false);
  plane.add(prop);
  group.add(plane);

  // Confetti stars erupting from Jack-in-the-Box
  const STAR_N = 140;
  const stars = makeInstanced(
    group,
    tracker,
    new T.OctahedronGeometry(0.45, 0),
    new T.MeshBasicMaterial({ color: 0xffffff }),
    STAR_N,
  );
  const stCols = [RED, YELLOW, BLUE, GREEN, PINK];
  for (let i = 0; i < STAR_N; i++) {
    stars.setColorAt(i, _col.set(stCols[i % stCols.length]));
  }
  if (stars.instanceColor) stars.instanceColor.needsUpdate = true;

  kit.flush(group, true, true);

  function applyState(d, t) {
    // Wind-up robots swing & spin keys
    for (const r of robots) {
      r.keyG.rotation.z = t * 2.1 + r.phase;
      r.arms[0].rotation.x = sin(t * 2.6 + r.phase) * 0.55;
      r.arms[1].rotation.x = -sin(t * 2.6 + r.phase) * 0.55;
    }

    // Wooden toy train chugs along left oval
    for (let i = 0; i < toyTrainCars.length; i++) {
      const u = ((t * 0.085 - i * 0.055) % 1 + 1) % 1;
      const p = trainCurve.getPointAt(u);
      const tan = trainCurve.getTangentAt(u, _vA);
      toyTrainCars[i].position.copy(p);
      toyTrainCars[i].rotation.y = atan2(tan.x, tan.z);
    }

    // Jack-in-the-Box surprise choreography
    const rattle = smoothstep(d, 48, 66) * (1 - smoothstep(d, 68, 76));
    const pop = smoothstep(d, 68, 86) * (1 - smoothstep(d, 146, 178));
    const bounce = pop > 0.01 ? sin(t * 7.5) * 1.45 * pop : 0;
    jackCrate.rotation.z = sin(t * 36) * 0.08 * rattle;
    jackLid.rotation.z = pop * 2.15 + rattle * abs(sin(t * 28)) * 0.25;
    const headY = 4.2 + pop * 18.8 + bounce;
    jackHead.visible = pop > 0.04;
    jackHead.position.y = headY;
    jackHead.scale.setScalar(clamp(pop * 2.2, 0.15, 1.0));
    jackHead.rotation.y = -0.35 + sin(t * 2.4) * 0.35;
    jackHead.rotation.x = sin(t * 4.2) * 0.14 * pop;
    springMesh.scale.y = max(0.05, headY - 8.0);
    springMesh.visible = pop > 0.06;

    // Marching toy soldiers
    for (const s of soldiers) {
      const cadence = sin(t * 5.2 + s.i * 0.85);
      s.legs[0].rotation.x = cadence * 0.42;
      s.legs[1].rotation.x = -cadence * 0.42;
      s.g.position.y = abs(cadence) * 0.4;
    }

    // Swooping toy biplane (strictly >= 17.5 m when crossing road lane)
    const fly = smoothstep(d, 55, 102);
    const pAng = t * 0.55 + fly * 1.8;
    const px = sin(pAng) * 34;
    const pz = -98 + cos(pAng) * 26;
    const py = 20.5 + sin(pAng * 2) * 3.5;
    plane.position.set(px, py, pz);
    plane.rotation.y = atan2(cos(pAng) * 34, -sin(pAng) * 26);
    plane.rotation.z = -cos(pAng) * 0.38;
    prop.rotation.z = t * 28;

    // Confetti stars
    for (let i = 0; i < STAR_N; i++) {
      const life = ((t * 0.45 + i / STAR_N) % 1);
      const ang = i * 2.399;
      const rad = life * (10 + (i % 7) * 2.2);
      const sy = pop > 0.05
        ? 12 + pop * 16 + sin(life * PI) * 8 - life * 18
        : -4;
      const sc = pop * (1 - life * 0.65) * 1.1;
      setInst(stars, i, -17.5 + cos(ang) * rad, sy, -100 + sin(ang) * rad, t * 3 + i, t * 4, 0, sc, sc, sc);
    }
    stars.instanceMatrix.needsUpdate = true;
  }

  updates.push(applyState);
  resets.push(() => applyState(0, 0));
  applyState(0, 0);
  return { updates, resets };
}

/* ==========================================================================
   3. HAUNTED MANSION — Moving Staircases & Ghosts!
   ========================================================================== */
function buildHauntedMansion(group, tracker) {
  const rng = makeRng(449219);
  const pal = createPalette(tracker, { glossRough: 0.3, metalRough: 0.4, metalMetal: 0.72, alphaOpacity: 0.62, alphaDouble: true });
  const kit = makeKit(pal, tracker);
  const updates = [];
  const resets = [];

  const SLATE = 0x262d46,
    STONE = 0x454d68,
    PLUM = 0x5c2754,
    IRON = 0x191d2d,
    BRASS = 0xc99c4e,
    OAK = 0x4a3326,
    ECTO = 0x67f5d2,
    ICE = 0x9ceaff,
    AMBER = 0xff9f38,
    MOSS = 0x2d383c,
    ROOF = 0x1f2538;

  // --- Wet Cobblestone Courtyard + Misty Graveyard Grounds ---
  const cobTex = makeCanvasTex(tracker, 256, 256, (ctx, w, h) => {
    ctx.fillStyle = "#22293a";
    ctx.fillRect(0, 0, w, h);
    for (let y = 0; y < h; y += 32) {
      const off = (y / 32) % 2 ? 24 : 0;
      for (let x = -32; x < w + 32; x += 48) {
        ctx.fillStyle = (x + y) % 64 ? "#3a4258" : "#31384d";
        ctx.fillRect(x + off + 2, y + 2, 44, 28);
      }
    }
  }, 1.5, 16);
  const cobMat = tracker.mat(new T.MeshStandardMaterial({ map: cobTex, roughness: 0.42, metalness: 0.14 }));
  const lawnMat = tracker.mat(new T.MeshStandardMaterial({ color: MOSS, roughness: 0.96 }));
  for (const s of [-1, 1]) {
    addSidePlane(group, tracker, 6, 10, LEN, -0.02, cobMat, s);
    addSidePlane(group, tracker, 16, 364, LEN, -0.03, lawnMat, s);
  }
  makeHorizonHills(kit, 0x20273b, 0x2b324a, rng, 1.1, 16);

  // --- Entrance Gothic Iron Gate & Exit Conservatory Arch (y >= 14.5) ---
  function buildGothicArch(z, isExit) {
    for (const s of [-1, 1]) {
      kit.box(STONE, "matte", 3.2, 16.0, 3.2, s * 8.8, 8.0, z);
      kit.box(SLATE, "matte", 3.8, 1.2, 3.8, s * 8.8, 16.2, z);
      kit.cone(ROOF, "matte", 2.2, 5.2, 4, s * 8.8, 19.4, z, 0, PI * 0.25, 0);
      kit.sphere(isExit ? ECTO : AMBER, "glow", 0.55, 8, 8, s * 8.8, 11.2, z + 1.85);
      kit.box(IRON, "metal", 1.2, 1.5, 1.2, s * 8.8, 11.2, z + 1.85);
    }
    kit.torus(IRON, "metal", 8.8, 0.55, 6, 26, PI, 0, 14.8, z);
    kit.torus(BRASS, "metal", 8.8, 0.18, 5, 24, PI, 0, 14.2, z);
    // Pointed iron finials along arch top
    for (let i = 1; i < 12; i++) {
      const a = (i / 12) * PI;
      kit.cone(IRON, "metal", 0.22, 1.5, 5, cos(a) * 9.5, 14.8 + sin(a) * 9.5, z, 0, 0, a - PI * 0.5);
    }
  }
  buildGothicArch(-3, false);
  buildGothicArch(-204, true);

  // --- Wrought-Iron Fences, Headstones, Pumpkins & Gnarled Dead Oaks ---
  for (let z = -10; z > -198; z -= 12) {
    for (const s of [-1, 1]) {
      // Fence posts & rails outside road edge
      if (abs(z + 104) > 28) {
        kit.box(IRON, "metal", 0.28, 3.2, 0.28, s * 10.6, 1.6, z);
        kit.box(IRON, "metal", 0.16, 0.2, 12.0, s * 10.6, 2.7, z - 6);
        kit.box(IRON, "metal", 0.16, 0.2, 12.0, s * 10.6, 0.9, z - 6);
      }
      // Glowing jack-o'-lanterns & tilted headstones
      if (abs(z) % 24 === 10) {
        kit.sphere(AMBER, "glow", 0.72, 10, 8, s * 8.1, 0.65, z, 1.1, 0.85, 1.1);
        kit.cyl(0x3a6b35, "matte", 0.12, 0.18, 0.45, 5, s * 8.1, 1.38, z);
      } else {
        kit.box(STONE, "matte", 0.55, 2.1, 1.4, s * 13.5, 1.0, z, 0.08 * s, 0.2, 0.12 * s);
      }
      // Gnarled dead oak tree silhouettes
      if (abs(z) % 36 === 22) {
        const tx = s * 17.5;
        kit.cyl(0x282124, "matte", 0.55, 1.25, 12.0, 7, tx, 6.0, z, 0.06, 0, s * 0.14);
        kit.beamBetween(0x282124, "matte", tx - s * 0.5, 8.6, z, tx - s * 4.8, 13.6, z + 2.2, 0.28, 5);
        kit.beamBetween(0x282124, "matte", tx, 9.8, z, tx + s * 3.8, 14.4, z - 2.6, 0.24, 5);
      }
    }
  }

  // --- Gothic Manor Wings & Glowing Turrets ---
  for (const s of [-1, 1]) {
    for (const mz of [-36, -104, -172]) {
      const mx = s * (32 + (mz === -104 ? 2 : 0));
      const h = mz === -104 ? 32 : 24;
      kit.box(SLATE, "matte", 18, h, 34, mx, h * 0.5, mz);
      kit.cone(ROOF, "matte", 16, 12, 4, mx, h + 6, mz, 0, PI * 0.25, 0);
      // Corner turret
      kit.cyl(STONE, "matte", 3.6, 4.0, h + 6, 10, mx - s * 9, (h + 6) * 0.5, mz + 14);
      kit.cone(ROOF, "matte", 4.6, 10, 10, mx - s * 9, h + 11, mz + 14);
      // Warm amber & eerie violet lit windows
      for (let wz = -10; wz <= 10; wz += 10) {
        for (let wy = 7; wy < h - 4; wy += 9) {
          const wc = (wy + abs(wz)) % 18 ? AMBER : 0xb47dff;
          kit.box(wc, "glow", 0.35, 3.8, 2.2, mx - s * 9.1, wy, mz + wz);
        }
      }
    }
  }

  // --- Giant Grandfather Clock Tower (x = -29, z = -148) with swinging pendulum ---
  kit.box(STONE, "matte", 10.5, 38, 10.5, -29, 19, -148);
  kit.cone(ROOF, "matte", 8.2, 13, 4, -29, 44.5, -148, 0, PI * 0.25, 0);
  kit.cyl(0xfff1c4, "glow", 3.6, 3.6, 0.45, 20, -23.6, 30.5, -148, 0, 0, PI * 0.5);
  kit.torus(BRASS, "metal", 3.7, 0.36, 6, 20, TAU, -23.6, 30.5, -148, 0, PI * 0.5, 0);
  const clockHand = new T.Group();
  clockHand.position.set(-23.2, 30.5, -148);
  const chk = makeKit(pal, tracker);
  chk.box(IRON, "metal", 0.24, 2.8, 0.32, 0, 1.1, 0);
  chk.flush(clockHand, false, false);
  group.add(clockHand);

  const pendG = new T.Group();
  pendG.position.set(-23.4, 24.0, -148);
  const pdk = makeKit(pal, tracker);
  pdk.cyl(BRASS, "metal", 0.22, 0.22, 12.5, 6, 0, -6.25, 0);
  pdk.cyl(BRASS, "metal", 1.8, 1.8, 0.5, 14, 0, -12.6, 0, 0, 0, PI * 0.5);
  pdk.flush(pendG, false, false);
  group.add(pendG);

  // --- Floating Candelabras lining both sides ---
  const candles = [];
  for (let z = -18; z > -196; z -= 22) {
    for (const s of [-1, 1]) {
      const cg = new T.Group();
      cg.position.set(s * 8.9, 5.2 + (abs(z) % 3), z);
      const cdk = makeKit(pal, tracker);
      cdk.cyl(BRASS, "metal", 0.14, 0.22, 1.4, 6, 0, 0, 0);
      cdk.box(BRASS, "metal", 1.8, 0.16, 0.16, 0, 0.45, 0);
      for (const cx of [-0.75, 0, 0.75]) {
        cdk.cyl(0xfff4df, "matte", 0.12, 0.12, 0.7, 6, cx, 0.85, 0);
        cdk.sphere(AMBER, "glow", 0.18, 6, 6, cx, 1.32, 0, 0.8, 1.45, 0.8);
      }
      cdk.flush(cg, false, false);
      group.add(cg);
      candles.push({ g: cg, y0: cg.position.y, phase: z * 0.2 + s });
    }
  }

  // --- SIGNATURE EVENT: Grand Moving Staircases & Ghost Procession (z = -74..-138) ---
  // All staircases sit pivoted high around y = 18.2..24.0 so their lowest corner ALWAYS stays >= 14.2!
  const stairs = [];
  for (let i = 0; i < 4; i++) {
    const s = i % 2 ? 1 : -1;
    const z = -80 - i * 16.5;
    const piv = new T.Group();
    piv.position.set(s * 11.5, 19.2 + (i % 2) * 2.4, z);
    const stk = makeKit(pal, tracker);
    // Floating grand oak staircase flight with crimson velvet carpet & brass rails
    const len = 15.0;
    stk.box(OAK, "matte", len, 0.75, 4.4, -s * (len * 0.5), 0, 0);
    stk.box(PLUM, "matte", len - 0.6, 0.18, 2.6, -s * (len * 0.5), 0.44, 0);
    for (let st = 0; st < 8; st++) {
      stk.box(OAK, "matte", 1.2, 0.45, 4.2, -s * (1.2 + st * 1.75), 0.35 + st * 0.25, 0);
    }
    for (const rz of [-2.05, 2.05]) {
      stk.beamBetween(BRASS, "metal", 0, 1.5, rz, -s * len, 3.6, rz, 0.16, 6);
    }
    stk.sphere(AMBER, "glow", 0.46, 8, 8, -s * len, 4.2, 2.05);
    stk.sphere(AMBER, "glow", 0.46, 8, 8, -s * len, 4.2, -2.05);
    stk.flush(piv, true, false);
    group.add(piv);
    stairs.push({ g: piv, s, y0: piv.position.y, z0: z, phase: i * 1.57 });
  }

  // Three Rotating Floating Victorian Chandeliers (y = 24.5, z = -84, -104, -124)
  const chandeliers = [];
  for (const cz of [-84, -104, -124]) {
    const chg = new T.Group();
    chg.position.set(0, 24.8, cz);
    const ck = makeKit(pal, tracker);
    ck.torus(BRASS, "metal", 3.6, 0.24, 6, 18, TAU, 0, 0, 0, PI * 0.5, 0, 0);
    ck.cyl(BRASS, "metal", 0.2, 0.2, 4.2, 6, 0, 2.1, 0);
    for (let k = 0; k < 8; k++) {
      const a = (k / 8) * TAU;
      ck.beamBetween(BRASS, "metal", 0, 1.6, 0, cos(a) * 3.6, 0, sin(a) * 3.6, 0.08, 5);
      ck.sphere(AMBER, "glow", 0.36, 7, 7, cos(a) * 3.6, 0.55, sin(a) * 3.6);
    }
    ck.flush(chg, false, false);
    group.add(chg);
    chandeliers.push(chg);
  }

  // Expressive sculpted translucent Ghosts
  function makeGhost(hex, scale = 1, crown = false) {
    const gg = new T.Group();
    const gk = makeKit(pal, tracker);
    gk.lathe(hex, "alpha", [
      [1.45, 0.0], [1.28, 0.9], [1.1, 1.8], [0.95, 2.7], [0.68, 3.3], [0.01, 3.55],
    ], 12);
    gk.sphere(0x0c1320, "glow", 0.2, 6, 6, -0.34, 2.55, 0.92);
    gk.sphere(0x0c1320, "glow", 0.2, 6, 6, 0.34, 2.55, 0.92);
    gk.sphere(ECTO, "glow", 0.1, 6, 6, -0.34, 2.58, 1.07);
    gk.sphere(ECTO, "glow", 0.1, 6, 6, 0.34, 2.58, 1.07);
    if (crown) {
      gk.cyl(BRASS, "metal", 0.72, 0.56, 0.72, 8, 0, 3.72, 0);
      gk.sphere(ECTO, "glow", 0.28, 7, 7, 0, 4.3, 0);
    }
    // Waving arms
    gk.sphere(hex, "alpha", 0.48, 8, 8, -1.25, 1.9, 0.35, 0.7, 0.55, 1.25);
    gk.sphere(hex, "alpha", 0.48, 8, 8, 1.25, 1.9, 0.35, 0.7, 0.55, 1.25);
    gk.flush(gg, false, false);
    gg.scale.setScalar(scale);
    group.add(gg);
    return gg;
  }

  const heroGhosts = [
    makeGhost(ECTO, 1.8, true),
    makeGhost(ICE, 1.45, false),
    makeGhost(ECTO, 1.45, false),
  ];
  const ambientGhosts = [];
  for (let i = 0; i < 6; i++) {
    const s = i % 2 ? 1 : -1;
    const g = makeGhost(i % 2 ? ICE : ECTO, 1.05 + (i % 3) * 0.22, false);
    ambientGhosts.push({ g, s, bx: s * (13 + (i % 3) * 4.5), by: 8 + (i % 3) * 3.5, bz: -26 - i * 28, phase: i * 1.1 });
  }

  // Rising spectral guardian spirits on left & right balconies at z = -104
  const balconySpecters = [];
  for (const s of [-1, 1]) {
    const sp = makeGhost(ECTO, 2.2, true);
    sp.position.set(s * 14.0, 2, -104);
    sp.rotation.y = -s * PI * 0.5;
    balconySpecters.push({ g: sp, s });
  }

  // Spectral ectoplasm wisps / glowing dust motes
  const WISP_N = 150;
  const wisps = makeInstanced(
    group,
    tracker,
    new T.IcosahedronGeometry(0.18, 0),
    new T.MeshBasicMaterial({ color: 0xffffff }),
    WISP_N,
  );
  for (let i = 0; i < WISP_N; i++) {
    wisps.setColorAt(i, _col.set(i % 3 ? ECTO : (i % 2 ? ICE : AMBER)));
  }
  if (wisps.instanceColor) wisps.instanceColor.needsUpdate = true;

  kit.flush(group, true, true);

  function applyState(d, t) {
    // Clock hand & pendulum
    clockHand.rotation.x = -t * 0.35;
    pendG.rotation.x = sin(t * 1.95) * 0.34;

    // Floating candelabras bob softly
    for (const c of candles) {
      c.g.position.y = c.y0 + sin(t * 1.6 + c.phase) * 0.55;
    }

    // Choreographed Moving Staircases sweeping high across the grand foyer!
    const swell = smoothstep(d, 42, 88) * (1 - smoothstep(d, 134, 178));
    for (const st of stairs) {
      const sw = sin(t * 0.65 + st.phase + swell * 1.35);
      st.g.rotation.y = sw * (0.28 + swell * 0.42);
      st.g.rotation.z = -st.s * (0.14 + 0.08 * cos(t * 0.5 + st.phase));
      st.g.position.y = st.y0 + sin(t * 0.9 + st.phase) * 1.4;
    }

    // Chandeliers spin & pulse
    for (let i = 0; i < chandeliers.length; i++) {
      chandeliers[i].rotation.y = t * (0.45 + i * 0.12);
      chandeliers[i].position.y = 24.8 + sin(t * 1.1 + i * 2) * 0.85;
    }

    // Hero Ghost Procession sweeping high across atrium (y >= 15.2!)
    const procAng = t * 0.55 + swell * 1.5;
    for (let i = 0; i < heroGhosts.length; i++) {
      const a = procAng - i * 0.55;
      const hx = sin(a) * 15.5;
      const hz = -104 + cos(a) * 18.0;
      const hy = 16.5 + sin(t * 2.2 + i * 1.4) * 1.8 + (i === 0 ? 1.8 : 0);
      heroGhosts[i].position.set(hx, hy, hz);
      heroGhosts[i].rotation.y = atan2(cos(a) * 15.5, -sin(a) * 18.0);
    }

    // Ambient ghosts drifting along manor wings
    for (const ag of ambientGhosts) {
      ag.g.position.set(
        ag.bx + sin(t * 0.75 + ag.phase) * 3.2,
        ag.by + sin(t * 1.4 + ag.phase) * 1.8,
        ag.bz + cos(t * 0.6 + ag.phase) * 4.5,
      );
      ag.g.rotation.y = sin(t * 0.8 + ag.phase) * 0.9 - ag.s * 0.7;
    }

    // Balcony specters rise as rider passes foyer
    for (const sp of balconySpecters) {
      sp.g.position.y = 2.0 + swell * 10.5 + sin(t * 2.0 + sp.s) * 0.9;
    }

    // Swirling ectoplasm wisps
    for (let i = 0; i < WISP_N; i++) {
      const phase = i * 0.618 + t * 0.16;
      const rad = 8.0 + (i % 10) * 1.45;
      const wz = -14 - ((i * 1.25 + t * 4.5) % 180);
      const wx = sin(phase * 2.3) * rad;
      const wy = 2.2 + ((i * 0.9 + t * 2.0) % 18.5);
      const sc = 0.55 + 0.65 * sin(t * 4.5 + i);
      setInst(wisps, i, wx, wy, wz, 0, 0, 0, sc, sc, sc);
    }
    wisps.instanceMatrix.needsUpdate = true;
  }

  updates.push(applyState);
  resets.push(() => applyState(0, 0));
  applyState(0, 0);
  return { updates, resets };
}

/* ==========================================================================
   4. JAPANESE VILLAGE — Rooftops & Cherry Blossom Wind!
   ========================================================================== */
function buildJapaneseVillage(group, tracker) {
  const rng = makeRng(557123);
  const pal = createPalette(tracker, { glossRough: 0.28, metalRough: 0.36, metalMetal: 0.66, alphaOpacity: 0.86, alphaDouble: true });
  const kit = makeKit(pal, tracker);
  const updates = [];
  const resets = [];

  const VERMILION = 0xd63329,
    CEDAR = 0x6f452d,
    CHAR = 0x322b30,
    SHOJI = 0xfff3db,
    TILE = 0x344253,
    AMBER = 0xffb84d,
    SAKURA_1 = 0xffb9cb,
    SAKURA_2 = 0xffdce6,
    SAKURA_3 = 0xf27fa4,
    BAMBOO = 0x4b9e60,
    MOSS = 0x5c7557,
    KOI = 0xff6e32,
    GOLD = 0xeec15a;

  // --- Stone Courtyard + Serene Koi Pond Strips + Mossy Hillside Gardens ---
  const stoneTex = makeCanvasTex(tracker, 256, 256, (ctx, w, h) => {
    ctx.fillStyle = "#8a8f84";
    ctx.fillRect(0, 0, w, h);
    for (let y = 0; y < h; y += 32) {
      for (let x = 0; x < w; x += 32) {
        ctx.fillStyle = (x + y) % 64 ? "#979c90" : "#7d8578";
        ctx.fillRect(x + 2, y + 2, 28, 28);
      }
    }
  }, 1.2, 16);
  const stoneMat = tracker.mat(new T.MeshStandardMaterial({ map: stoneTex, roughness: 0.86 }));
  const pondMat = tracker.mat(new T.MeshStandardMaterial({ color: 0x2f7c80, roughness: 0.14, metalness: 0.28 }));
  const mossMat = tracker.mat(new T.MeshStandardMaterial({ color: MOSS, roughness: 0.96 }));

  for (const s of [-1, 1]) {
    addSidePlane(group, tracker, 6, 3.6, LEN, -0.02, stoneMat, s);
    addSidePlane(group, tracker, 9.6, 6.2, LEN, -0.05, pondMat, s);
    addSidePlane(group, tracker, 15.8, 364, LEN, -0.02, mossMat, s);
    // Low stone border curb
    kit.box(0x888d82, "matte", 0.55, 0.34, LEN, s * 6.3, 0.17, -LEN * 0.5);
  }
  makeHorizonHills(kit, 0x45606e, 0x5c7282, rng, 1.35, 16);

  // Iconic snow-capped mountain silhouette positioned left-far so exit remains wide open!
  kit.cone(0x4b5c7d, "matte", 92, 92, 16, -122, 42, -238);
  kit.cone(0xf7f9ff, "matte", 30, 31, 16, -122, 73, -238);

  // --- Entrance Vermilion O-Torii Gate (y >= 14.3) ---
  function buildTorii(z, scale = 1, xOff = 0) {
    const h = 15.2 * scale;
    const span = 8.4 * scale;
    for (const s of [-1, 1]) {
      kit.cyl(CHAR, "matte", 1.15 * scale, 1.3 * scale, 2.2 * scale, 12, xOff + s * span, 1.1 * scale, z);
      kit.cyl(VERMILION, "gloss", 0.88 * scale, 1.02 * scale, h, 12, xOff + s * span, h * 0.5 + 1.0 * scale, z);
    }
    // Lower tie beam (nuki)
    kit.box(VERMILION, "gloss", (span * 2 + 4.4 * scale), 1.1 * scale, 0.9 * scale, xOff, h - 0.2 * scale, z);
    // Upper lintel (kasagi) + curved black roof cap
    kit.box(VERMILION, "gloss", (span * 2 + 6.8 * scale), 1.35 * scale, 1.65 * scale, xOff, h + 1.9 * scale, z);
    kit.box(CHAR, "matte", (span * 2 + 7.6 * scale), 0.72 * scale, 2.1 * scale, xOff, h + 2.85 * scale, z);
    // Center golden tablet
    kit.box(CHAR, "matte", 1.8 * scale, 2.1 * scale, 0.5 * scale, xOff, h + 0.85 * scale, z);
    kit.box(GOLD, "metal", 1.1 * scale, 1.4 * scale, 0.6 * scale, xOff, h + 0.85 * scale, z);
  }
  buildTorii(-3, 1.0, 0);
  buildTorii(-204, 1.0, 0);

  // --- Stone Toro Lanterns along Koi Ponds ---
  for (let z = -12; z > -196; z -= 18) {
    for (const s of [-1, 1]) {
      const lx = s * 8.2;
      kit.cyl(0x8b8e84, "matte", 0.55, 0.72, 1.8, 6, lx, 0.9, z);
      kit.box(0x9ca094, "matte", 1.0, 0.9, 1.0, lx, 2.2, z);
      kit.box(AMBER, "glow", 0.64, 0.58, 0.64, lx, 2.2, z);
      kit.cone(0x7c8277, "matte", 1.25, 0.78, 4, lx, 3.05, z, 0, PI * 0.25, 0);
    }
  }

  // --- Five-Story Pagoda Landmark (x = 34, z = -124) ---
  const px = 34, pz = -124;
  kit.box(0x7e857a, "matte", 18, 2.4, 18, px, 1.2, pz);
  for (let tIdx = 0; tIdx < 5; tIdx++) {
    const sFac = 1 - tIdx * 0.12;
    const by = 2.4 + tIdx * 7.2;
    const bw = 11.4 * sFac;
    kit.box(VERMILION, "gloss", bw, 4.8, bw, px, by + 2.4, pz);
    kit.box(SHOJI, "glow", bw * 0.72, 2.2, bw + 0.18, px, by + 2.5, pz);
    kit.box(SHOJI, "glow", bw + 0.18, 2.2, bw * 0.72, px, by + 2.5, pz);
    // Sweeping kawara-tile roof tier
    kit.cone(TILE, "matte", bw * 1.18, 3.2, 4, px, by + 6.0, pz, 0, PI * 0.25, 0);
    kit.box(VERMILION, "gloss", bw + 2.6, 0.45, bw + 2.6, px, by + 4.8, pz);
  }
  // Tall bronze sorin spire
  kit.cyl(GOLD, "metal", 0.2, 0.55, 11.0, 8, px, 44.0, pz);
  for (let r = 0; r < 5; r++) {
    kit.torus(GOLD, "metal", 0.88 - r * 0.08, 0.12, 5, 12, TAU, px, 41.0 + r * 1.1, pz, PI * 0.5, 0, 0);
  }

  // --- Traditional Machiya Rooftops framing BOTH sides of the run ---
  for (let z = -18, i = 0; z > -196; z -= 22, i++) {
    for (const s of [-1, 1]) {
      const mx = s * (21.5 + (i % 2) * 2.2);
      const mh = 8.2 + (i % 3) * 2.4;
      // Timber house body + glowing paper shoji screens
      kit.box(CEDAR, "matte", 9.6, mh, 16.5, mx, mh * 0.5, z);
      kit.box(SHOJI, "glow", 0.35, mh * 0.38, 10.6, mx - s * 4.85, mh * 0.35, z);
      kit.box(SHOJI, "glow", 0.35, mh * 0.26, 8.6, mx - s * 4.85, mh * 0.78, z);
      // Lower sweeping verandah eave jutting toward koi pond (still strictly |x| >= 11.5!)
      kit.box(TILE, "matte", 6.2, 0.62, 18.2, mx - s * 6.0, 5.2, z, 0, 0, s * 0.24);
      // Main curved kawara roof + ridge beam
      kit.cone(TILE, "matte", 11.4, 4.6, 4, mx, mh + 2.3, z, 0, PI * 0.25, 0);
      kit.box(CHAR, "matte", 0.8, 0.8, 13.8, mx, mh + 4.4, z);
      kit.sphere(GOLD, "metal", 0.45, 7, 7, mx, mh + 4.9, z - 6.8);
      kit.sphere(GOLD, "metal", 0.45, 7, 7, mx, mh + 4.9, z + 6.8);
    }
  }

  // --- Sculpted Sakura Trees with Lush Layered Pink Blossom Canopies ---
  const sakCols = [SAKURA_1, SAKURA_2, SAKURA_3];
  for (let z = -14, i = 0; z > -196; z -= 20, i++) {
    for (const s of [-1, 1]) {
      const tx = s * (16.5 + (i % 2) * 1.6);
      const leans = -s * 0.26;
      kit.cyl(0x4b312a, "matte", 0.55, 1.05, 10.6, 8, tx, 5.0, z, 0.08 * (i % 2 ? 1 : -1), 0, leans);
      kit.beamBetween(0x4b312a, "matte", tx - s * 1.1, 8.6, z, tx - s * 5.8, 14.2, z + 1.2, 0.34, 6);
      // Lush cloud canopy clusters framing lane & arching gently overhead above y >= 13.5!
      for (let c = 0; c < 4; c++) {
        const cx = tx - s * (1.8 + c * 2.1);
        const cy = 11.6 + c * 1.45 + (c % 2) * 0.9;
        const cz = z + (c - 1.5) * 2.2;
        if (abs(cx) < 6.8 && cy < 14.0) continue;
        kit.ico(sakCols[(i + c) % 3], "matte", 1, 1, cx, cy, cz, 3.2 - c * 0.22, 1.9, 3.0, c);
      }
    }
  }

  // --- Bamboo Grove Clusters (sway in wind!) ---
  const bambooGroups = [];
  for (let z = -24; z > -186; z -= 34) {
    for (const s of [-1, 1]) {
      const bg = new T.Group();
      bg.position.set(s * 28.5, 0, z);
      const bk = makeKit(pal, tracker);
      for (let b = 0; b < 5; b++) {
        const bx = (b - 2) * 1.15;
        const bz = ((b * 1.7) % 3) - 1.5;
        const bh = 12 + (b % 3) * 3.5;
        bk.cyl(BAMBOO, "gloss", 0.26, 0.34, bh, 6, bx, bh * 0.5, bz);
        bk.ico(0x62b870, "matte", 1, 0, bx, bh, bz, 1.7, 0.9, 1.6, b);
      }
      bk.flush(bg, false, false);
      group.add(bg);
      bambooGroups.push({ g: bg, s, phase: z * 0.1 });
    }
  }

  // --- Chochin Paper Lanterns & Silk Koinobori Banners (sway in gust wave!) ---
  const lanterns = [];
  const banners = [];
  for (let z = -18; z > -192; z -= 16) {
    for (const s of [-1, 1]) {
      const lg = new T.Group();
      lg.position.set(s * 8.0, 9.2, z);
      const lk = makeKit(pal, tracker);
      lk.cyl(CHAR, "matte", 0.06, 0.06, 1.4, 5, 0, -0.7, 0);
      lk.sphere(z % 32 === 0 ? VERMILION : AMBER, "glow", 0.68, 10, 8, 0, -1.75, 0, 0.85, 1.25, 0.85);
      lk.flush(lg, false, false);
      group.add(lg);
      lanterns.push({ g: lg, z, s });

      if (abs(z) % 32 === 18) {
        const bng = new T.Group();
        bng.position.set(s * 11.4, 12.6, z + 4);
        const bnk = makeKit(pal, tracker);
        const bc = (abs(z) / 32) % 2 ? VERMILION : 0x3b88d8;
        bnk.cyl(bc, "gloss", 0.62, 0.28, 4.4, 8, 0, -2.2, 0);
        bnk.sphere(SHOJI, "gloss", 0.24, 6, 6, 0, -0.5, 0.45);
        bnk.flush(bng, false, false);
        group.add(bng);
        banners.push({ g: bng, z, s });
      }
    }
  }

  // --- Gliding Orange & White Koi Fish in Flanking Ponds ---
  const KOI_N = 20;
  const koiMesh = makeInstanced(
    group,
    tracker,
    new T.IcosahedronGeometry(0.45, 0),
    new T.MeshStandardMaterial({ color: 0xffffff, roughness: 0.25 }),
    KOI_N,
  );
  const koiData = [];
  for (let i = 0; i < KOI_N; i++) {
    const s = i % 2 ? 1 : -1;
    koiMesh.setColorAt(i, _col.set(i % 3 === 0 ? 0xfff5eb : KOI));
    koiData.push({ s, x: s * (11.0 + rng() * 3.6), z0: -rng() * LEN, speed: 2.2 + rng() * 1.4, phase: rng() * TAU });
  }
  if (koiMesh.instanceColor) koiMesh.instanceColor.needsUpdate = true;

  // --- SIGNATURE EVENT: Cherry Blossom Wind Gust Vortex & Floating Sky Lanterns ---
  const PETAL_N = 180;
  const petalGeo = new T.PlaneGeometry(0.56, 0.4);
  const petals = makeInstanced(
    group,
    tracker,
    petalGeo,
    new T.MeshBasicMaterial({ color: 0xffffff, side: T.DoubleSide }),
    PETAL_N,
  );
  for (let i = 0; i < PETAL_N; i++) {
    petals.setColorAt(i, _col.set(sakCols[i % sakCols.length]));
  }
  if (petals.instanceColor) petals.instanceColor.needsUpdate = true;

  const SKY_N = 28;
  const skyLanterns = makeInstanced(
    group,
    tracker,
    new T.CylinderGeometry(0.55, 0.42, 1.05, 6),
    new T.MeshBasicMaterial({ color: 0xffc668 }),
    SKY_N,
  );
  const skyData = [];
  for (let i = 0; i < SKY_N; i++) {
    const s = i % 2 ? 1 : -1;
    skyData.push({ s, x: s * (10 + rng() * 24), z: -18 - rng() * 176, phase: rng() });
  }

  kit.flush(group, true, true);

  function applyState(d, t) {
    // Choreographed Cherry Blossom Wind Gust peaking cleanly through d = 55..155
    const gust = smoothstep(d, 38, 86) * (1 - smoothstep(d, 146, 188));
    const windStrength = 0.35 + gust * 0.95;

    // Lantern wave & banners whipping outward horizontally
    for (const ln of lanterns) {
      const wave = sin(t * (2.6 + gust * 3.0) + ln.z * 0.14);
      ln.g.rotation.z = wave * 0.24 * windStrength + gust * 0.28;
    }
    for (const bn of banners) {
      bn.g.rotation.z = bn.s * (0.35 + gust * 0.98) + sin(t * 6.0 + bn.z * 0.2) * 0.16;
    }
    for (const bg of bambooGroups) {
      bg.g.rotation.z = -0.06 - gust * 0.18 + sin(t * 2.2 + bg.phase) * 0.08 * windStrength;
    }

    // Gliding koi fish in pond channels
    for (let i = 0; i < KOI_N; i++) {
      const k = koiData[i];
      let z = (k.z0 - t * k.speed) % LEN;
      if (z > 0) z -= LEN;
      const sway = sin(t * 3.8 + k.phase) * 0.4;
      setInst(koiMesh, i, k.x + sway, 0.06, z, 0, sway * 0.5, 0, 0.55, 0.35, 1.55);
    }
    koiMesh.instanceMatrix.needsUpdate = true;

    // Swirling Cherry Blossom Petal Wind Ribbon
    for (let i = 0; i < PETAL_N; i++) {
      const u = ((i / PETAL_N) + t * (0.08 + gust * 0.12)) % 1;
      const isVortex = i % 2 === 0;
      let x, y, z;
      if (isVortex) {
        // Dramatic diagonal spiral ribbon sweeping right across the village ahead of the rider
        const a = u * TAU * 3.0 + i * 0.15;
        z = -18 - u * 176;
        x = sin(a) * (9.5 + (i % 7) * 1.15) - (gust * 2.5);
        y = 2.4 + cos(a * 0.8) * 3.2 + (i % 9) * 1.45;
      } else {
        // Ambient blowing blossoms drifting left-to-right across rooftops
        z = -((i * 3.1 + t * 8.0) % LEN);
        x = -24 + ((u * 52 + i * 0.7) % 48);
        y = 1.6 + ((i * 1.9 + 18 - t * 2.1) % 18 + 18) % 18;
      }
      const sc = 0.75 + gust * 0.55;
      setInst(petals, i, x, y, z, t * 4.2 + i, t * 2.8 + i * 0.5, t * 3.5, sc, sc, sc);
    }
    petals.instanceMatrix.needsUpdate = true;

    // Rising golden floating sky lanterns (toro nagashi)
    for (let i = 0; i < SKY_N; i++) {
      const sl = skyData[i];
      const rise = (sl.phase + t * (0.03 + gust * 0.035)) % 1;
      const sy = 1.8 + rise * 34.0;
      const sx = sl.x + sin(t * 0.9 + sl.phase * 6.28) * 2.5 + rise * 4.0;
      const sc = rise < 0.85 ? 1.0 : (1 - (rise - 0.85) / 0.15);
      setInst(skyLanterns, i, sx, sy, sl.z, 0, t * 0.4 + i, sin(t * 1.2 + i) * 0.08, sc, sc, sc);
    }
    skyLanterns.instanceMatrix.needsUpdate = true;
  }

  updates.push(applyState);
  resets.push(() => applyState(0, 0));
  applyState(0, 0);
  return { updates, resets };
}

/* ==========================================================================
   PUBLIC FACTORY
   ========================================================================== */
const BUILDERS = [
  buildAmusementPark,
  buildChocolateFactory,
  buildToyWorkshop,
  buildHauntedMansion,
  buildJapaneseVillage,
];

export function createFunRide(i = 0) {
  const idx = clamp(floor(Number(i) || 0), 0, BUILDERS.length - 1);
  const tracker = makeTracker();
  const group = new T.Group();
  group.name = `funride-${idx}`;
  const { updates, resets } = BUILDERS[idx](group, tracker);
  let disposed = false;

  return {
    group,
    update(d = 0, t = 0, dt = 0, x = 0, y = 0) {
      if (disposed) return;
      const safeDt = clamp(dt || 0, 0, 0.05);
      for (let k = 0; k < updates.length; k++) {
        updates[k](d, t, safeDt, x, y);
      }
    },
    reset() {
      if (disposed) return;
      for (let k = 0; k < resets.length; k++) {
        resets[k]();
      }
    },
    dispose() {
      if (disposed) return;
      disposed = true;
      tracker.dispose();
      while (group.children.length) group.remove(group.children[0]);
    },
  };
}
