import * as T from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";

// Five self-contained 208 m straight, flat side-route dream rides for Powder Rush.
// Local space: forward is -Z (set spans z = 0 .. -208), ground Y = 0, center x = 0.
// Parent provides road x = -6 .. +6, obstacles, coins, sky, fog, and moves group.
// Clear lane & headroom rule: no solid geometry inside |x| < 6.1, y < 14.8.

const { sin, cos, PI, abs, min, max, floor } = Math;
const TAU = PI * 2;
const SET_LEN = 208;

const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const lerp = (a, b, t) => a + (b - a) * t;
const smooth = (x, a, b) => {
  const t = clamp((x - a) / (b - a), 0, 1);
  return t * t * (3 - 2 * t);
};

/* ---------------- Shared Utilities ---------------- */

function seeded(seed) {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function createTracker() {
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
    tex(tx) {
      if (tx) texs.add(tx);
      return tx;
    },
    dispose() {
      for (const g of geos) g.dispose();
      for (const m of mats) m.dispose();
      for (const tx of texs) tx.dispose();
      geos.clear();
      mats.clear();
      texs.clear();
    },
  };
}

function makeCanvasTex(w, h, draw, track, rx = 1, ry = 1, srgb = true) {
  const c = document.createElement("canvas");
  c.width = w;
  c.height = h;
  const ctx = c.getContext("2d");
  draw(ctx, w, h);
  const tx = new T.CanvasTexture(c);
  if (srgb) tx.colorSpace = T.SRGBColorSpace;
  tx.wrapS = rx > 1 ? T.RepeatWrapping : T.ClampToEdgeWrapping;
  tx.wrapT = ry > 1 ? T.RepeatWrapping : T.ClampToEdgeWrapping;
  if (rx > 1 || ry > 1) tx.repeat.set(rx, ry);
  tx.anisotropy = 4;
  return track.tex(tx);
}

// Normalize a geometry for safe merging: non-indexed, normals present, RGB color, no UV.
function prepGeo(g, hex, x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0, sx = 1, sy = 1, sz = 1, keepUv = false) {
  const src = g.index ? g.toNonIndexed() : g.clone();
  if (src !== g) g.dispose();
  else g.dispose();
  if (sx !== 1 || sy !== 1 || sz !== 1) src.scale(sx, sy, sz);
  if (rx) src.rotateX(rx);
  if (rz) src.rotateZ(rz);
  if (ry) src.rotateY(ry);
  if (x || y || z) src.translate(x, y, z);
  if (!src.attributes.normal) src.computeVertexNormals();
  if (!keepUv && src.attributes.uv) src.deleteAttribute("uv");
  const extra = Object.keys(src.attributes);
  for (const k of extra) {
    if (k !== "position" && k !== "normal" && !(keepUv && k === "uv")) {
      src.deleteAttribute(k);
    }
  }
  const n = src.attributes.position.count;
  const col = new Float32Array(n * 3);
  const c = new T.Color(hex);
  for (let i = 0; i < col.length; i += 3) {
    col[i] = c.r;
    col[i + 1] = c.g;
    col[i + 2] = c.b;
  }
  src.setAttribute("color", new T.BufferAttribute(col, 3));
  return src;
}

function createBatch(track, matDefs) {
  const buckets = {};
  const mats = {};
  for (const [k, def] of Object.entries(matDefs)) {
    buckets[k] = [];
    mats[k] = def.isMaterial
      ? track.mat(def)
      : track.mat(new T.MeshStandardMaterial({ vertexColors: true, ...def }));
  }
  const keepUvMap = {};
  for (const [k, m] of Object.entries(mats)) {
    keepUvMap[k] = !!m.map;
  }
  function add(bucket, geom, hex, x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0, sx = 1, sy = 1, sz = 1) {
    buckets[bucket].push(prepGeo(geom, hex, x, y, z, rx, ry, rz, sx, sy, sz, keepUvMap[bucket]));
  }
  return {
    add,
    mats,
    box: (b, c, w, h, d, x, y, z, rx, ry, rz) =>
      add(b, new T.BoxGeometry(w, h, d), c, x, y, z, rx, ry, rz),
    cyl: (b, c, rt, rb, h, seg, x, y, z, rx, ry, rz) =>
      add(b, new T.CylinderGeometry(rt, rb, h, seg > 6 ? max(5, Math.round(seg * 0.62)) : seg), c, x, y, z, rx, ry, rz),
    sph: (b, c, r, ws, hs, x, y, z, sx, sy, sz) =>
      add(
        b,
        new T.SphereGeometry(
          r,
          ws > 6 ? max(6, Math.round(ws * 0.6)) : ws,
          hs > 5 ? max(4, Math.round(hs * 0.6)) : hs,
        ),
        c,
        x,
        y,
        z,
        0,
        0,
        0,
        sx,
        sy,
        sz,
      ),
    ico: (b, c, r, detail, x, y, z, sx, sy, sz, rx, ry, rz) =>
      add(b, new T.IcosahedronGeometry(r, r < 4 && detail > 0 ? detail - 1 : detail), c, x, y, z, rx, ry, rz, sx, sy, sz),
    cone: (b, c, r, h, seg, x, y, z, rx, ry, rz) =>
      add(b, new T.ConeGeometry(r, h, seg > 5 ? max(4, Math.round(seg * 0.62)) : seg), c, x, y, z, rx, ry, rz),
    torus: (b, c, r, tube, rs, ts, arc, x, y, z, rx, ry, rz) =>
      add(
        b,
        new T.TorusGeometry(
          r,
          tube,
          rs > 5 ? max(4, Math.round(rs * 0.72)) : rs,
          ts > 10 ? max(8, Math.round(ts * 0.56)) : ts,
          arc,
        ),
        c,
        x,
        y,
        z,
        rx,
        ry,
        rz,
      ),
    flush(parent, shadowBuckets = []) {
      const sset = new Set(shadowBuckets);
      const out = {};
      for (const [k, list] of Object.entries(buckets)) {
        if (!list.length) continue;
        const merged = mergeGeometries(list, false);
        for (const g of list) g.dispose();
        list.length = 0;
        if (!merged) continue;
        track.geo(merged);
        const m = new T.Mesh(merged, mats[k]);
        m.receiveShadow = true;
        if (sset.has(k)) m.castShadow = true;
        parent.add(m);
        out[k] = m;
      }
      return out;
    },
  };
}

// Build side-ground strips strictly outside |x| = 6.0 so parent road (-6..6) is untouched.
function addSideGround(parent, track, mat, y, zNear = 130, zFar = -390, outerX = 320, segX = 1, segZ = 1, displace = null) {
  const len = zNear - zFar;
  const w = outerX - 6.0;
  for (const side of [-1, 1]) {
    const g = new T.PlaneGeometry(w, len, segX, segZ);
    g.rotateX(-PI / 2);
    const cx = side * (6.0 + w * 0.5);
    const cz = (zNear + zFar) * 0.5;
    g.translate(cx, y, cz);
    if (displace) {
      const pos = g.attributes.position;
      const col = new Float32Array(pos.count * 3);
      const tmp = new T.Color();
      for (let i = 0; i < pos.count; i++) {
        const px = pos.getX(i);
        const pz = pos.getZ(i);
        const res = displace(px, pz, side);
        pos.setY(i, y + res.h);
        tmp.setHex(res.c);
        col[i * 3] = tmp.r;
        col[i * 3 + 1] = tmp.g;
        col[i * 3 + 2] = tmp.b;
      }
      g.setAttribute("color", new T.BufferAttribute(col, 3));
      g.computeVertexNormals();
    }
    track.geo(g);
    const m = new T.Mesh(g, mat);
    m.receiveShadow = true;
    parent.add(m);
  }
}

// Soft radial glow sprite texture shared within a level.
function makeGlowTex(track, inner = "rgba(255,255,255,1)", mid = "rgba(255,255,255,0.38)") {
  return makeCanvasTex(
    128,
    128,
    (ctx, w, h) => {
      const gr = ctx.createRadialGradient(w / 2, h / 2, 0, w / 2, h / 2, w / 2);
      gr.addColorStop(0, inner);
      gr.addColorStop(0.28, mid);
      gr.addColorStop(1, "rgba(255,255,255,0)");
      ctx.fillStyle = gr;
      ctx.fillRect(0, 0, w, h);
    },
    track,
  );
}

// True extruded toothed gear geometry with spoked cutout ring.
function makeGearGeo(teeth, outerR, rootR, hubR, depth, spokes = 6, track) {
  const sh = new T.Shape();
  const step = TAU / teeth;
  for (let i = 0; i < teeth; i++) {
    const a0 = i * step;
    const a1 = a0 + step * 0.18;
    const a2 = a0 + step * 0.34;
    const a3 = a0 + step * 0.62;
    const a4 = a0 + step * 0.78;
    const p0x = cos(a0) * rootR, p0y = sin(a0) * rootR;
    if (i === 0) sh.moveTo(p0x, p0y);
    else sh.lineTo(p0x, p0y);
    sh.lineTo(cos(a1) * rootR, sin(a1) * rootR);
    sh.lineTo(cos(a2) * outerR, sin(a2) * outerR);
    sh.lineTo(cos(a3) * outerR, sin(a3) * outerR);
    sh.lineTo(cos(a4) * rootR, sin(a4) * rootR);
  }
  sh.closePath();

  const innerR = rootR * 0.78;
  if (spokes > 0 && innerR > hubR + 0.35) {
    const gap = 0.2;
    for (let s = 0; s < spokes; s++) {
      const sa0 = (s / spokes) * TAU + gap * 0.5;
      const sa1 = ((s + 1) / spokes) * TAU - gap * 0.5;
      const hole = new T.Path();
      const segs = 6;
      hole.moveTo(cos(sa0) * hubR, sin(sa0) * hubR);
      for (let k = 0; k <= segs; k++) {
        const a = lerp(sa0, sa1, k / segs);
        hole.lineTo(cos(a) * innerR, sin(a) * innerR);
      }
      for (let k = segs; k >= 0; k--) {
        const a = lerp(sa0, sa1, k / segs);
        hole.lineTo(cos(a) * hubR, sin(a) * hubR);
      }
      hole.closePath();
      sh.holes.push(hole);
    }
  }
  // Center axle hole
  const ax = new T.Path();
  ax.absarc(0, 0, max(0.22, hubR * 0.38), 0, TAU, true);
  sh.holes.push(ax);

  const g = new T.ExtrudeGeometry(sh, {
    depth,
    bevelEnabled: false,
    curveSegments: 2,
  });
  g.translate(0, 0, -depth * 0.5);
  return track.geo(g);
}

/* ============================================================================
 *  0: SPACE STATION  — Zero-G Tubular Space Windows & Orbital Shuttle Launch
 * ============================================================================ */

function buildSpaceStation() {
  const track = createTracker();
  const rng = seeded(101);
  const group = new T.Group();
  group.name = "dream-space-station";

  const b = createBatch(track, {
    hull: { roughness: 0.36, metalness: 0.42 },
    dark: { roughness: 0.52, metalness: 0.65 },
    gold: { roughness: 0.24, metalness: 0.88 },
    cyan: { color: 0xffffff, emissive: 0x16b8ff, emissiveIntensity: 1.5, roughness: 0.2 },
    amber: { color: 0xffffff, emissive: 0xff9b26, emissiveIntensity: 1.3, roughness: 0.25 },
    foliage: { roughness: 0.72, metalness: 0.04 },
    glass: new T.MeshStandardMaterial({
      color: 0x9cecff,
      roughness: 0.08,
      metalness: 0.25,
      transparent: true,
      opacity: 0.19,
      depthWrite: false,
      side: T.DoubleSide,
    }),
  });

  // Procedural solar array panel texture
  const solarTex = makeCanvasTex(
    256,
    128,
    (ctx, w, h) => {
      ctx.fillStyle = "#122b58";
      ctx.fillRect(0, 0, w, h);
      ctx.strokeStyle = "#f2be49";
      ctx.lineWidth = 3;
      ctx.strokeRect(2, 2, w - 4, h - 4);
      ctx.strokeStyle = "#3f7fd9";
      ctx.lineWidth = 1.5;
      for (let x = 32; x < w; x += 32) {
        ctx.beginPath();
        ctx.moveTo(x, 0);
        ctx.lineTo(x, h);
        ctx.stroke();
      }
      for (let y = 16; y < h; y += 16) {
        ctx.beginPath();
        ctx.moveTo(0, y);
        ctx.lineTo(w, y);
        ctx.stroke();
      }
    },
    track,
    4,
    2,
  );
  const solarMat = track.mat(
    new T.MeshStandardMaterial({ map: solarTex, roughness: 0.26, metalness: 0.78 }),
  );

  // Procedural cabin console screen texture
  const hudTex = makeCanvasTex(
    256,
    128,
    (ctx, w, h) => {
      ctx.fillStyle = "#081b2e";
      ctx.fillRect(0, 0, w, h);
      ctx.strokeStyle = "#2cf5ff";
      ctx.lineWidth = 2;
      ctx.strokeRect(6, 6, w - 12, h - 12);
      ctx.beginPath();
      ctx.arc(64, 64, 38, 0, TAU);
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(64, 64, 20, 0, TAU);
      ctx.stroke();
      ctx.beginPath();
      ctx.ellipse(64, 64, 46, 16, 0.4, 0, TAU);
      ctx.stroke();
      ctx.fillStyle = "#39e8ff";
      for (let i = 0; i < 6; i++) {
        ctx.fillRect(128, 22 + i * 16, 42 + ((i * 29) % 72), 8);
      }
      ctx.fillStyle = "#ffb84d";
      ctx.fillRect(198, 22, 34, 8);
      ctx.fillRect(204, 54, 28, 8);
    },
    track,
  );
  const hudMat = track.mat(
    new T.MeshBasicMaterial({ map: hudTex, transparent: true, opacity: 0.92 }),
  );

  // Side deck skirts strictly outside |x| = 6.0 (dark orbital under-plate + steel deck catwalk)
  const deckTex = makeCanvasTex(
    256,
    256,
    (ctx, w, h) => {
      ctx.fillStyle = "#2d3b4f";
      ctx.fillRect(0, 0, w, h);
      ctx.strokeStyle = "#485d78";
      ctx.lineWidth = 4;
      ctx.strokeRect(6, 6, w - 12, h - 12);
      ctx.fillStyle = "#394a62";
      for (let x = 24; x < w; x += 64) {
        for (let y = 24; y < h; y += 64) {
          ctx.fillRect(x, y, 42, 42);
        }
      }
      ctx.fillStyle = "#f2b841";
      ctx.fillRect(0, 0, 12, h);
    },
    track,
    1,
    22,
  );
  const deckMat = track.mat(
    new T.MeshStandardMaterial({ map: deckTex, roughness: 0.48, metalness: 0.55 }),
  );
  addSideGround(group, track, deckMat, -0.04, 120, -340, 22, 1, 1);

  // Curved outer abyss skirt below station truss so horizon feels vast and orbital
  const abyssMat = track.mat(
    new T.MeshBasicMaterial({ color: 0x061021 }),
  );
  for (const side of [-1, 1]) {
    const g = track.geo(new T.PlaneGeometry(310, 560, 1, 1));
    g.rotateX(-PI / 2);
    g.translate(side * 165, -24, -120);
    const m = new T.Mesh(g, abyssMat);
    group.add(m);
  }

  // Lower deck curbing & illuminated guide rails along |x| = 6.25 .. 7.4
  for (const side of [-1, 1]) {
    b.box("hull", 0xdce6f2, 1.35, 0.55, SET_LEN + 12, side * 6.85, 0.275, -104);
    b.box("dark", 0x202c3d, 0.45, 0.72, SET_LEN + 12, side * 7.65, 0.36, -104);
    b.box("cyan", 0x45efff, 0.16, 0.14, SET_LEN + 8, side * 6.22, 0.56, -104);
    // Exterior walkway guardrail stanchions
    for (let z = 0; z >= -208; z -= 8) {
      b.box("dark", 0x3b4d63, 0.18, 1.35, 0.18, side * 7.7, 0.85, z);
    }
    b.box("hull", 0xcbd8e8, 0.12, 0.12, SET_LEN, side * 7.7, 1.5, -104);
  }

  // 14 Giant ribbed zero-G corridor bulkheads (inner radius R = 16.4m => headroom ~17.4m+)
  const archR = 16.8;
  for (let i = 0; i <= 13; i++) {
    const z = -i * 16;
    const isPortal = i === 0 || i === 13;
    const r = isPortal ? 15.8 : archR;
    const tube = isPortal ? 1.55 : 0.92;
    // Main vaulted structural torus arch from right side over the top to left side
    b.torus("hull", isPortal ? 0xf2f7fc : 0xd9e3ef, r, tube, 10, 32, PI * 1.1, 0, 1.3, z, 0, 0, -PI * 0.05);
    // Inner dark titanium flange
    b.torus("dark", 0x243247, r - tube * 0.72, tube * 0.36, 8, 28, PI * 1.06, 0, 1.3, z, 0, 0, -PI * 0.03);
    // Glowing cabin strip lighting inside upper vault
    b.torus("cyan", isPortal ? 0xffb84d : 0x3cecff, r - tube * 1.05, 0.16, 6, 24, PI * 0.86, 0, 1.3, z, 0, 0, PI * 0.07);

    // Flared base buttress anchors sitting cleanly outside |x| >= 11.8
    for (const side of [-1, 1]) {
      b.box("hull", 0xe4edf7, 2.8, 3.6, isPortal ? 3.2 : 1.9, side * 15.2, 1.8, z, 0, 0, side * 0.24);
      b.box("gold", 0xe8b13d, 0.35, 2.8, isPortal ? 3.4 : 2.1, side * 13.9, 1.6, z, 0, 0, side * 0.24);
      // Horizontal longitudinal deck stringers linking bulkheads
      if (i < 13) {
        const mz = z - 8;
        // Mid-height mullions
        b.box("dark", 0x324359, 0.52, 0.48, 16, side * 15.4, 6.2, mz);
        b.box("dark", 0x324359, 0.52, 0.48, 16, side * 12.1, 12.6, mz);
        b.box("cyan", 0x38eaff, 0.16, 0.16, 15.4, side * 15.05, 6.2, mz);
      }
    }
    if (i < 13) {
      // Overhead spine beam at y = 17.8m
      b.box("hull", 0xe3ecf7, 2.2, 0.9, 16, 0, 18.0, z - 8);
      b.box("dark", 0x263449, 1.1, 0.55, 16, 0, 17.35, z - 8);
      b.box("amber", 0xffb347, 0.32, 0.18, 12, 0, 17.02, z - 8);
    }
  }

  // Panoramic curved tubular space windows between ribs (high headroom, clean transparency)
  const winCleanGeo = track.geo(
    new T.CylinderGeometry(archR - 0.55, archR - 0.55, 200, 16, 1, true, 0, PI),
  );
  // Cylinder along Y with theta 0..PI spans +Z..+X..-Z; rotate so arc vaults over +Y along -Z
  winCleanGeo.rotateX(PI / 2);
  winCleanGeo.rotateZ(PI / 2);
  winCleanGeo.translate(0, 1.3, -104);
  const winMesh = new T.Mesh(winCleanGeo, b.mats.glass);
  group.add(winMesh);

  // Side interior science pods, hydroponic spheres, docking rings & telemetry consoles
  for (let i = 0; i < 12; i++) {
    const z = -12 - i * 16;
    const side = i % 2 === 0 ? -1 : 1;
    // Hydroponic biosphere pods on alternating bays
    if (i % 3 === 1) {
      b.cyl("hull", 0xe6eff8, 2.3, 2.55, 1.2, 16, side * 11.4, 0.6, z);
      b.cyl("gold", 0xeeb840, 2.45, 2.45, 0.25, 16, side * 11.4, 1.25, z);
      b.sph("glass", 0x9ef5ff, 2.15, 14, 10, side * 11.4, 2.9, z, 1, 1.05, 1);
      // Lush zero-g plant globes floating inside
      b.ico("foliage", 0x2ec46b, 0.9, 1, side * 11.4, 2.9, z);
      b.ico("foliage", 0x62e88a, 0.55, 1, side * 10.9, 3.55, z + 0.45);
      b.ico("foliage", 0x1ea859, 0.52, 1, side * 11.9, 2.35, z - 0.5);
    } else if (i % 3 === 0) {
      // Pressurized cryo tank clusters
      for (const dz of [-2.2, 0, 2.2]) {
        b.cyl("hull", 0xdce6f2, 0.95, 0.95, 3.8, 12, side * 11.8, 2.0, z + dz);
        b.sph("hull", 0xdce6f2, 0.95, 12, 8, side * 11.8, 3.9, z + dz);
        b.cyl("cyan", 0x2ce8ff, 0.99, 0.99, 0.22, 12, side * 11.8, 3.1, z + dz);
        b.cyl("gold", 0xedb43a, 0.99, 0.99, 0.2, 12, side * 11.8, 1.1, z + dz);
      }
    } else {
      // Airlock bay hatch with circular glowing frame
      b.box("hull", 0xd6e1ee, 1.2, 5.4, 5.8, side * 14.5, 2.7, z);
      b.torus("dark", 0x243247, 2.1, 0.32, 8, 20, TAU, side * 13.85, 2.7, z, 0, PI / 2, 0);
      b.torus("amber", 0xffa630, 1.75, 0.12, 6, 20, TAU, side * 13.78, 2.7, z, 0, PI / 2, 0);
    }

    // Holographic flight telemetry console near edge (|x| = 8.4)
    const cSide = -side;
    b.box("dark", 0x263447, 0.85, 1.35, 2.1, cSide * 8.9, 0.68, z + 3.5);
    const scr = new T.Mesh(track.geo(new T.PlaneGeometry(1.85, 0.92)), hudMat);
    scr.position.set(cSide * 8.5, 2.05, z + 3.5);
    scr.rotation.y = cSide * -PI * 0.42;
    group.add(scr);
  }

  // Massive Exterior Solar Truss Wings extending left & right to horizon (batched into 1 mesh!)
  const solarGeos = [];
  for (const side of [-1, 1]) {
    for (const tz of [-36, -98, -162]) {
      b.box("dark", 0x2a394e, 145, 1.4, 1.8, side * 95, 2.8, tz);
      b.box("gold", 0xe8b23d, 145, 0.35, 2.1, side * 95, 3.65, tz);
      for (const sx of [42, 74, 106, 138]) {
        const g1 = new T.BoxGeometry(24, 0.25, 11.5);
        g1.rotateX(0.45 * (sx % 2 === 0 ? 1 : -1));
        g1.translate(side * sx, 2.8, tz + 8.5);
        solarGeos.push(g1);
        const g2 = new T.BoxGeometry(24, 0.25, 11.5);
        g2.rotateX(-0.45 * (sx % 2 === 0 ? 1 : -1));
        g2.translate(side * sx, 2.8, tz - 8.5);
        solarGeos.push(g2);
      }
    }
  }
  const mergedSolar = mergeGeometries(solarGeos, false);
  for (const g of solarGeos) g.dispose();
  if (mergedSolar) {
    track.geo(mergedSolar);
    group.add(new T.Mesh(mergedSolar, solarMat));
  }

  // Colossal Curved Earth visible outside right/forward space windows
  const earthTex = makeCanvasTex(
    512,
    256,
    (ctx, w, h) => {
      const g = ctx.createLinearGradient(0, 0, 0, h);
      g.addColorStop(0, "#104088");
      g.addColorStop(0.5, "#156ec4");
      g.addColorStop(1, "#0b316b");
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, w, h);
      // Stylized continents
      ctx.fillStyle = "#3ba86b";
      const blobs = [
        [95, 88, 52, 28],
        [140, 128, 34, 42],
        [270, 78, 68, 32],
        [312, 136, 42, 36],
        [430, 102, 58, 28],
        [415, 175, 36, 22],
      ];
      for (const [bx, by, rx, ry] of blobs) {
        ctx.beginPath();
        ctx.ellipse(bx, by, rx, ry, 0.25, 0, TAU);
        ctx.fill();
      }
      ctx.fillStyle = "#d9a96c";
      ctx.beginPath();
      ctx.ellipse(278, 110, 28, 14, 0.1, 0, TAU);
      ctx.fill();
      // Crisp polar ice caps
      ctx.fillStyle = "#eef7ff";
      ctx.fillRect(0, 0, w, 24);
      ctx.fillRect(0, h - 22, w, 22);
      // Swirling cloud bands
      ctx.fillStyle = "rgba(255,255,255,0.48)";
      for (let i = 0; i < 24; i++) {
        ctx.beginPath();
        ctx.ellipse((i * 47) % w, 30 + ((i * 73) % (h - 60)), 34 + (i % 4) * 14, 7 + (i % 3) * 4, 0.15, 0, TAU);
        ctx.fill();
      }
    },
    track,
  );
  const earth = new T.Mesh(
    track.geo(new T.SphereGeometry(132, 22, 14)),
    track.mat(new T.MeshStandardMaterial({ map: earthTex, roughness: 0.78, emissive: 0x0c3c7a, emissiveIntensity: 0.45 })),
  );
  earth.position.set(162, -62, -295);
  group.add(earth);

  // Atmospheric cyan halo ring around Earth
  const haloTex = makeGlowTex(track, "rgba(110,232,255,0.75)", "rgba(42,165,255,0.28)");
  const earthHalo = new T.Sprite(
    track.mat(new T.SpriteMaterial({ map: haloTex, blending: T.AdditiveBlending, depthWrite: false, opacity: 0.7 })),
  );
  earthHalo.position.set(152, -48, -300);
  earthHalo.scale.set(355, 355, 1);
  group.add(earthHalo);

  // Distant orbiting space station ring wheel silhouette on the left
  const distantRing = new T.Group();
  distantRing.position.set(-108, 36, -185);
  const rBatch = createBatch(track, {
    hull: { roughness: 0.35, metalness: 0.55 },
    glow: { emissive: 0x45f0ff, emissiveIntensity: 1.4, roughness: 0.2 },
  });
  rBatch.torus("hull", 0xd7e4f2, 34, 2.2, 8, 36, TAU, 0, 0, 0);
  rBatch.torus("glow", 0x3cecff, 31.6, 0.42, 6, 32, TAU, 0, 0, 0);
  for (let s = 0; s < 4; s++) {
    const a = (s * PI) / 2;
    rBatch.cyl("hull", 0xb8c8da, 1.1, 1.1, 68, 8, 0, 0, 0, 0, 0, a);
  }
  rBatch.cyl("hull", 0xe8f1fa, 6.2, 6.2, 18, 14, 0, 0, 0, PI / 2, 0, 0);
  rBatch.flush(distantRing);
  group.add(distantRing);

  // Starfield dome/shell visible in upper space outside windows
  const starCount = 260;
  const starPos = new Float32Array(starCount * 3);
  for (let i = 0; i < starCount; i++) {
    const theta = rng() * TAU;
    const phi = rng() * PI * 0.48;
    const rad = 240 + rng() * 65;
    starPos[i * 3] = cos(theta) * sin(phi) * rad;
    starPos[i * 3 + 1] = cos(phi) * rad + 18;
    starPos[i * 3 + 2] = -104 + sin(theta) * sin(phi) * rad;
  }
  const starGeo = track.geo(new T.BufferGeometry());
  starGeo.setAttribute("position", new T.BufferAttribute(starPos, 3));
  const stars = new T.Points(
    starGeo,
    track.mat(new T.PointsMaterial({ color: 0xe6f6ff, size: 2.1, sizeAttenuation: true, fog: false })),
  );
  group.add(stars);

  // Zero-G floating cargo pods tethered along both sides (outside clear lane!)
  const floatPods = [];
  const podGeo = track.geo(new T.BoxGeometry(1.15, 0.92, 1.55));
  const podMat = track.mat(new T.MeshStandardMaterial({ color: 0xf4a836, roughness: 0.35, metalness: 0.45 }));
  const podTrimMat = track.mat(new T.MeshStandardMaterial({ color: 0xe8f2fa, roughness: 0.3, metalness: 0.5 }));
  for (let i = 0; i < 14; i++) {
    const side = i % 2 === 0 ? -1 : 1;
    const pz = -18 - i * 13;
    const px = side * (9.2 + rng() * 3.0);
    const py = 5.4 + rng() * 6.0;
    const g = new T.Group();
    const box = new T.Mesh(podGeo, i % 3 === 0 ? podTrimMat : podMat);
    g.add(box);
    g.position.set(px, py, pz);
    group.add(g);
    floatPods.push({ g, px, py, pz, ph: rng() * TAU, sp: 0.5 + rng() * 0.6 });
  }

  // Zero-G sweeping drone bots overhead (staying safely at y >= 15.6m!)
  const drones = [];
  const droneBodyGeo = track.geo(new T.OctahedronGeometry(0.75, 1));
  const droneRingGeo = track.geo(new T.TorusGeometry(1.05, 0.1, 5, 10));
  const droneMat = track.mat(new T.MeshStandardMaterial({ color: 0xf0f6ff, roughness: 0.25, metalness: 0.6 }));
  const droneGlowMat = track.mat(new T.MeshBasicMaterial({ color: 0x3ef2ff }));
  for (let i = 0; i < 5; i++) {
    const g = new T.Group();
    g.add(new T.Mesh(droneBodyGeo, droneMat));
    const ring = new T.Mesh(droneRingGeo, droneGlowMat);
    ring.rotation.x = PI / 2;
    g.add(ring);
    const z = -28 - i * 38;
    g.position.set(0, 15.9, z);
    group.add(g);
    drones.push({ g, z, ph: i * 1.4 });
  }

  // --- Choreographed Animated Event: Solar Blast Shutters Open + Orbital Shuttle Launch ---
  const shutters = [];
  const shutterGeo = track.geo(new T.BoxGeometry(0.95, 7.6, 14.2));
  const shutterMat = track.mat(new T.MeshStandardMaterial({ color: 0xf0b83d, roughness: 0.28, metalness: 0.85 }));
  for (const sz of [-96, -112, -128]) {
    for (const side of [-1, 1]) {
      const m = new T.Mesh(shutterGeo, shutterMat);
      m.position.set(side * 14.9, 6.2, sz);
      m.rotation.z = side * 0.26;
      group.add(m);
      shutters.push({ m, side, baseY: 6.2 });
    }
  }

  // Orbital Supply Shuttle gliding diagonally past the opened viewports
  const shuttle = new T.Group();
  const sb = createBatch(track, {
    body: { roughness: 0.28, metalness: 0.45 },
    trim: { roughness: 0.35, metalness: 0.7 },
    plume: { emissive: 0x38e8ff, emissiveIntensity: 2.2, roughness: 0.1 },
  });
  sb.cyl("body", 0xf4f8ff, 1.8, 3.2, 16, 14, 0, 0, 0, 0, 0, PI / 2);
  sb.cone("body", 0xe8eff8, 1.8, 6.2, 14, 11.1, 0, 0, 0, 0, -PI / 2);
  sb.box("trim", 0x1e2c40, 8.2, 0.45, 16.5, -2.5, -0.5, 0);
  sb.box("body", 0xe69f2c, 4.4, 4.8, 0.6, -5.2, 2.8, 0);
  // Twin glowing ion thrusters
  sb.cyl("plume", 0x56f2ff, 1.35, 0.25, 12, 12, -14.2, 0, 1.6, 0, 0, PI / 2);
  sb.cyl("plume", 0x56f2ff, 1.35, 0.25, 12, 12, -14.2, 0, -1.6, 0, 0, PI / 2);
  sb.flush(shuttle);
  group.add(shuttle);

  // Zero-G warning beacon lights shifting cyan -> amber during event
  const beaconMat = track.mat(
    new T.MeshBasicMaterial({ color: 0x3ef2ff }),
  );
  const beaconGeo = track.geo(new T.SphereGeometry(0.68, 6, 5));
  for (const bz of [-80, -96, -112, -128, -144]) {
    for (const side of [-1, 1]) {
      const bm = new T.Mesh(beaconGeo, beaconMat);
      bm.position.set(side * 12.2, 12.8, bz);
      group.add(bm);
    }
  }

  // Zero-G ambient floating coolant crystals / dust motes
  const moteCount = 120;
  const moteGeo = track.geo(new T.OctahedronGeometry(0.18, 0));
  const moteMat = track.mat(
    new T.MeshBasicMaterial({ color: 0x9cf4ff, transparent: true, opacity: 0.72 }),
  );
  const motes = new T.InstancedMesh(moteGeo, moteMat, moteCount);
  const moteData = [];
  for (let i = 0; i < moteCount; i++) {
    const side = i % 2 === 0 ? -1 : 1;
    moteData.push({
      x: side * (6.8 + rng() * 6.5),
      y: 1.5 + rng() * 14.5,
      z: -rng() * 208,
      ph: rng() * TAU,
      sp: 0.35 + rng() * 0.7,
    });
  }
  group.add(motes);

  b.flush(group, ["hull", "dark"]);

  // Reusable scratch objects for zero-GC update
  const mat4 = new T.Matrix4();
  const quat = new T.Quaternion();
  const pos = new T.Vector3();
  const scl = new T.Vector3();
  const eul = new T.Euler();
  const colA = new T.Color(0x3ef2ff);
  const colB = new T.Color(0xff9429);

  function update(d, t) {
    earth.rotation.y = t * 0.018;
    distantRing.rotation.z = t * 0.09;

    // Choreographed event progress keyed to d (40m .. 165m)
    const open = smooth(d, 38, 82) * (1 - smooth(d, 146, 185));
    const fly = clamp((d - 52) / 96, 0, 1);

    for (const s of shutters) {
      s.m.position.y = s.baseY + open * 7.2;
      s.m.rotation.z = s.side * (0.26 + open * 0.45);
    }

    // Shuttle rockets diagonally over the transparent glass ceiling from left-low to right-high
    const sx = lerp(-128, 128, fly);
    const sy = lerp(18, 46, fly) + sin(fly * PI) * 8;
    const sz = lerp(-112, -138, fly);
    shuttle.position.set(sx, sy, sz);
    shuttle.rotation.set(0.08, -0.22, 0.24);
    shuttle.visible = d > 25 && d < 175;

    // Beacon pulse cyan -> flashing amber during shutter open
    const pulse = 0.5 + 0.5 * sin(t * 9.0);
    beaconMat.color.copy(colA).lerp(colB, open * (0.45 + 0.55 * pulse));

    // Gently bobbing zero-g pods
    for (const p of floatPods) {
      p.g.position.y = p.py + sin(t * p.sp + p.ph) * 0.85 + open * 1.4;
      p.g.rotation.set(t * 0.35 + p.ph, t * 0.45, sin(t * 0.4 + p.ph) * 0.3);
    }

    // Overhead zero-g drones sweeping cleanly above headroom
    for (const dr of drones) {
      dr.g.position.x = sin(t * 0.85 + dr.ph) * 6.5;
      dr.g.position.y = 15.9 + cos(t * 1.3 + dr.ph) * 0.45;
      dr.g.rotation.y = t * 1.6 + dr.ph;
    }

    // Ambient zero-g motes
    for (let i = 0; i < moteCount; i++) {
      const m = moteData[i];
      pos.set(m.x + sin(t * m.sp + m.ph) * 0.55, m.y + cos(t * 0.6 * m.sp + m.ph) * 0.9, m.z);
      eul.set(t + m.ph, t * 0.7, 0);
      quat.setFromEuler(eul);
      scl.setScalar(0.75 + 0.35 * sin(t * 2 + m.ph));
      mat4.compose(pos, quat, scl);
      motes.setMatrixAt(i, mat4);
    }
    motes.instanceMatrix.needsUpdate = true;
  }

  function reset() {
    beaconMat.color.copy(colA);
    shuttle.visible = false;
    update(0, 0);
  }

  update(0, 0);
  return { group, update, reset, dispose: () => { track.dispose(); group.clear(); } };
}

/* ============================================================================
 *  1: MOON COLONY  — Geodesic Domes, Rovers, Earthrise & Rocket Liftoff
 * ============================================================================ */

function buildMoonColony() {
  const track = createTracker();
  const rng = seeded(202);
  const group = new T.Group();
  group.name = "dream-moon-colony";

  const b = createBatch(track, {
    regolith: { roughness: 0.94, metalness: 0.04 },
    dome: { roughness: 0.28, metalness: 0.22 },
    strut: { roughness: 0.45, metalness: 0.72 },
    gold: { roughness: 0.26, metalness: 0.86 },
    orange: { roughness: 0.42, metalness: 0.16 },
    bio: { roughness: 0.62, metalness: 0.06 },
    glow: { emissive: 0xffc861, emissiveIntensity: 1.5, roughness: 0.2 },
    cyan: { emissive: 0x3ef5e8, emissiveIntensity: 1.4, roughness: 0.2 },
    glass: new T.MeshStandardMaterial({
      color: 0xd8f8ff,
      roughness: 0.09,
      metalness: 0.18,
      transparent: true,
      opacity: 0.28,
      depthWrite: false,
    }),
  });

  // Regolith textured lunar side terrain extending out to ±310m horizon with craters
  const regTex = makeCanvasTex(
    256,
    256,
    (ctx, w, h) => {
      ctx.fillStyle = "#bcc2cc";
      ctx.fillRect(0, 0, w, h);
      for (let i = 0; i < 4000; i++) {
        const shade = 140 + ((i * 37) % 80);
        ctx.fillStyle = `rgba(${shade},${shade + 2},${shade + 8},0.22)`;
        ctx.fillRect((i * 73) % w, (i * 197) % h, 2, 2);
      }
      for (let i = 0; i < 18; i++) {
        const cx = (i * 89) % w;
        const cy = (i * 131) % h;
        const r = 8 + (i % 5) * 6;
        ctx.strokeStyle = "rgba(255,255,255,0.28)";
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.arc(cx, cy, r, 0, TAU);
        ctx.stroke();
        ctx.fillStyle = "rgba(85,92,106,0.22)";
        ctx.beginPath();
        ctx.arc(cx + 1.5, cy + 1.5, r * 0.78, 0, TAU);
        ctx.fill();
      }
    },
    track,
    14,
    22,
  );
  const regMat = track.mat(
    new T.MeshStandardMaterial({ map: regTex, vertexColors: true, roughness: 0.94, metalness: 0.02 }),
  );
  addSideGround(group, track, regMat, -0.04, 130, -380, 310, 26, 28, (px, pz) => {
    const ax = abs(px);
    const flat = smooth(ax, 10, 28);
    // Gentle rolling cratered dunes + dramatic lunar rim mountains at the horizon
    let h = (sin(px * 0.06 + pz * 0.05) * 1.4 + cos(px * 0.11 - pz * 0.09) * 0.7) * flat;
    const crater = sin(px * 0.04) * cos(pz * 0.035);
    if (crater > 0.65) h -= (crater - 0.65) * 4.5 * flat;
    // Far mountain ring rising gracefully at horizon edges
    const edgeDist = max(ax - 76, max(0, -pz - 235));
    if (edgeDist > 0) {
      h += smooth(edgeDist, 0, 120) * (36 + 18 * sin(pz * 0.042 + px * 0.03) + 10 * cos(px * 0.09));
    }
    const c = edgeDist > 25 ? 0x8d95a4 : ax < 14 ? 0xb8bfca : 0xa5adb9;
    return { h, c };
  });

  // Landing-strip curbstones, chevron bollards & lunar mile markers
  for (const side of [-1, 1]) {
    b.box("strut", 0x525d6d, 1.15, 0.36, SET_LEN + 20, side * 6.72, 0.18, -104);
    for (let z = 4; z >= -212; z -= 12) {
      b.cyl("strut", 0x3f4959, 0.18, 0.24, 1.3, 8, side * 7.25, 0.65, z);
      b.sph("cyan", 0x3ef5e8, 0.18, 8, 6, side * 7.25, 1.38, z);
    }
  }

  // Colony sector sign texture
  const signTex = makeCanvasTex(
    256,
    64,
    (ctx, w, h) => {
      ctx.fillStyle = "#1b283b";
      ctx.fillRect(0, 0, w, h);
      ctx.strokeStyle = "#f28c28";
      ctx.lineWidth = 6;
      ctx.strokeRect(3, 3, w - 6, h - 6);
      ctx.fillStyle = "#eef6ff";
      ctx.font = "bold 28px sans-serif";
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText("LUNA-07 BASE", w / 2, h / 2 + 1);
    },
    track,
  );
  const signMat = track.mat(new T.MeshBasicMaterial({ map: signTex }));

  // Entrance & Exit pressurized space-frame transit gantries (y >= 16.0m!)
  for (const z of [-4, -204]) {
    for (const side of [-1, 1]) {
      b.box("strut", 0x455061, 2.2, 18.0, 2.4, side * 12.2, 9.0, z);
      b.box("orange", 0xf28c28, 2.4, 2.1, 2.6, side * 12.2, 3.2, z);
      b.box("orange", 0xf28c28, 2.4, 1.6, 2.6, side * 12.2, 14.5, z);
      b.sph("glow", 0xffc656, 0.55, 8, 6, side * 12.2, 18.5, z);
    }
    // Overhead truss bridge
    b.box("dome", 0xeef3fa, 27.6, 2.0, 2.6, 0, 17.6, z);
    b.box("strut", 0x3b4554, 25.2, 0.7, 3.0, 0, 16.3, z);
    b.box("cyan", 0x3ef5e8, 22.0, 0.24, 0.3, 0, 16.3, z + 1.55);
    const sign = new T.Mesh(track.geo(new T.PlaneGeometry(8.8, 2.2)), signMat);
    sign.position.set(0, 17.6, z + 1.38);
    group.add(sign);
  }

  // Geodesic Colony Domes & Hydroponic Biodomes linked by pressurized airlock tunnels
  const domes = [
    [-26, -34, 10.5, false],
    [-28, -56, 7.2, true],
    [25, -48, 9.2, false],
    [-27, -104, 11.4, true],
    [26, -86, 7.6, true],
    [-25, -158, 9.8, false],
    [28, -166, 10.8, false],
  ];
  for (const [dx, dz, dr, isBio] of domes) {
    // Raised foundation plinth
    b.cyl("strut", 0x4b5566, dr * 1.04, dr * 1.12, 1.4, 18, dx, 0.7, dz);
    // Dome hemisphere
    if (isBio) {
      b.sph("glass", 0xc8ffea, dr * 0.94, 16, 10, dx, 1.2, dz, 1, 0.85, 1);
      b.ico("bio", 0x38c96b, dr * 0.42, 1, dx - dr * 0.16, dr * 0.45, dz);
      b.ico("bio", 0x67e88d, dr * 0.32, 1, dx + dr * 0.22, dr * 0.38, dz + dr * 0.12);
      b.ico("bio", 0x24a154, dr * 0.35, 1, dx + dr * 0.05, dr * 0.32, dz - dr * 0.22);
    } else {
      b.sph("dome", 0xeef3fa, dr * 0.94, 16, 10, dx, 1.2, dz, 1, 0.78, 1);
      b.cyl("glow", 0xffcb66, dr * 0.88, dr * 0.88, 0.5, 16, dx, 2.8, dz);
    }
    // Geodesic rib hoops
    for (let k = 0; k < 3; k++) {
      b.torus("strut", 0x5c687a, dr * 0.96, 0.26, 6, 20, PI, dx, 1.2, dz, 0, (k * PI) / 3, 0);
    }
    // Orange cupola beacon
    b.cyl("orange", 0xf28c28, 1.4, 1.8, 1.1, 10, dx, 1.2 + dr * (isBio ? 0.82 : 0.75), dz);
    b.cyl("strut", 0x394354, 0.14, 0.22, 4.5, 6, dx, 3.6 + dr * 0.78, dz);
    b.sph("glow", 0xffa630, 0.35, 8, 6, dx, 5.9 + dr * 0.78, dz);
  }
  // Connecting pressurized tunnels between adjacent domes
  b.cyl("dome", 0xe3e9f2, 1.9, 1.9, 18, 12, -27, 2.2, -45, PI / 2, 0, 0);
  b.cyl("orange", 0xf28c28, 2.05, 2.05, 0.9, 12, -27, 2.2, -45, PI / 2, 0, 0);

  // Iconic Gold-Foil Lunar Descent Lander sitting near left side (x = -19, z = -78)
  const lx = -19, lz = -78;
  b.cyl("gold", 0xe8b63a, 2.6, 3.0, 2.2, 8, lx, 2.6, lz);
  b.ico("dome", 0xf2f6fc, 2.15, 1, lx, 4.8, lz, 1, 0.85, 1);
  b.cyl("strut", 0x2e3745, 0.9, 1.4, 1.4, 8, lx, 1.1, lz);
  for (let k = 0; k < 4; k++) {
    const a = k * (PI / 2) + PI / 4;
    b.cyl("gold", 0xd4a42e, 0.18, 0.18, 4.8, 6, lx + cos(a) * 3.1, 1.6, lz + sin(a) * 3.1, sin(a) * 0.65, 0, -cos(a) * 0.65);
    b.cyl("strut", 0x525d6e, 0.85, 0.95, 0.25, 8, lx + cos(a) * 4.5, 0.15, lz + sin(a) * 4.5);
  }

  // Solar Farm tilt arrays & Helium-3 storage spheres
  const solarTex = makeCanvasTex(
    128,
    128,
    (ctx, w, h) => {
      ctx.fillStyle = "#16386e";
      ctx.fillRect(0, 0, w, h);
      ctx.strokeStyle = "#4d8be0";
      ctx.lineWidth = 2;
      for (let x = 0; x <= w; x += 32) {
        ctx.beginPath();
        ctx.moveTo(x, 0);
        ctx.lineTo(x, h);
        ctx.stroke();
      }
      for (let y = 0; y <= h; y += 32) {
        ctx.beginPath();
        ctx.moveTo(0, y);
        ctx.lineTo(w, y);
        ctx.stroke();
      }
    },
    track,
    2,
    1,
  );
  const sMat = track.mat(new T.MeshStandardMaterial({ map: solarTex, roughness: 0.25, metalness: 0.72 }));
  for (let i = 0; i < 6; i++) {
    const sz = -22 - i * 32;
    for (const side of [1, -1]) {
      if ((i === 3 && side === 1) || (i === 2 && side === -1)) continue;
      const sx = side * 14.2;
      b.cyl("strut", 0x454f5e, 0.25, 0.35, 2.4, 8, sx, 1.2, sz);
      const pm = new T.Mesh(track.geo(new T.BoxGeometry(5.6, 0.18, 3.2)), sMat);
      pm.position.set(sx, 2.5, sz);
      pm.rotation.set(0.42, 0, side * -0.18);
      group.add(pm);
    }
  }
  // Storage spheres on stilts
  for (const [hx, hz] of [[-18, -130], [-18, -140], [18, -22]]) {
    b.sph("dome", 0xe5ecf4, 3.1, 14, 10, hx, 4.4, hz);
    b.torus("orange", 0xf28c28, 3.12, 0.25, 6, 20, TAU, hx, 4.4, hz, PI / 2, 0, 0);
    for (let k = 0; k < 3; k++) {
      const a = (k * TAU) / 3;
      b.cyl("strut", 0x4a5566, 0.22, 0.26, 4.4, 6, hx + cos(a) * 2.1, 2.2, hz + sin(a) * 2.1);
    }
  }

  // Scattered crater boulders around lunar margins
  for (let i = 0; i < 48; i++) {
    const side = i % 2 === 0 ? -1 : 1;
    const rx = side * (9.5 + rng() * 52);
    const rz = 10 - rng() * 235;
    const rs = 0.55 + rng() * 2.1;
    b.ico("regolith", i % 3 === 0 ? 0x808896 : 0xa6aebc, rs, 0, rx, rs * 0.45, rz, 1.2, 0.72, 1.0, rng(), rng(), rng());
  }

  // Iconic giant Earthrise hanging high in the lunar sky
  const earthTex = makeCanvasTex(
    512,
    256,
    (ctx, w, h) => {
      ctx.fillStyle = "#1668c4";
      ctx.fillRect(0, 0, w, h);
      ctx.fillStyle = "#4ac27d";
      ctx.beginPath(); ctx.ellipse(160, 102, 70, 42, 0.3, 0, TAU); ctx.fill();
      ctx.beginPath(); ctx.ellipse(340, 140, 82, 46, -0.2, 0, TAU); ctx.fill();
      ctx.fillStyle = "#e8f5ff";
      ctx.fillRect(0, 0, w, 26);
      ctx.fillStyle = "rgba(255,255,255,0.52)";
      for (let i = 0; i < 16; i++) {
        ctx.beginPath();
        ctx.ellipse((i * 53) % w, 30 + ((i * 61) % 190), 42, 9, 0.1, 0, TAU);
        ctx.fill();
      }
    },
    track,
  );
  const earth = new T.Mesh(
    track.geo(new T.SphereGeometry(52, 18, 12)),
    track.mat(new T.MeshStandardMaterial({ map: earthTex, emissive: 0x1652a8, emissiveIntensity: 0.55, roughness: 0.8 })),
  );
  earth.position.set(-72, 72, -295);
  group.add(earth);

  // Rotating Deep-Space Radio Dishes
  const dishes = [];
  const dishGeo = track.geo(new T.CylinderGeometry(4.4, 0.6, 1.8, 10, 1, true));
  const dishMat = track.mat(new T.MeshStandardMaterial({ color: 0xf4f8ff, roughness: 0.3, metalness: 0.4, side: T.DoubleSide }));
  for (const [dx, dz] of [[22, -62], [-34, -182], [38, -142]]) {
    b.cyl("strut", 0x455061, 0.9, 1.4, 6.2, 8, dx, 3.1, dz);
    const pivot = new T.Group();
    pivot.position.set(dx, 6.4, dz);
    const cone = new T.Mesh(dishGeo, dishMat);
    cone.rotation.x = 0.82;
    pivot.add(cone);
    group.add(pivot);
    dishes.push({ pivot, ph: rng() * TAU });
  }

  // Animated Lunar Rovers patrolling parallel haul tracks
  const rovers = [];
  for (const [rx, zStart, dir] of [[-12.5, -18, -1], [12.8, -175, 1]]) {
    const rv = new T.Group();
    const rb = createBatch(track, {
      body: { roughness: 0.3, metalness: 0.4 },
      dark: { roughness: 0.78, metalness: 0.25 },
      glow: { emissive: 0xffd35c, emissiveIntensity: 1.6, roughness: 0.2 },
    });
    rb.box("body", 0xf2f6fc, 2.0, 1.0, 3.6, 0, 1.1, 0);
    rb.box("body", 0xf28c28, 1.7, 0.85, 1.8, 0, 1.9, 0.3);
    rb.sph("glow", 0xffe49c, 0.28, 8, 6, -0.65, 1.1, -1.85);
    rb.sph("glow", 0xffe49c, 0.28, 8, 6, 0.65, 1.1, -1.85);
    for (const wx of [-1.25, 1.25]) {
      for (const wz of [-1.3, 0, 1.3]) {
        rb.cyl("dark", 0x2c323c, 0.52, 0.52, 0.42, 10, wx, 0.52, wz, 0, 0, PI / 2);
      }
    }
    rb.flush(rv);
    group.add(rv);
    rovers.push({ rv, rx, zStart, dir });
  }

  // --- Choreographed Animated Event: Heavy-Lift Rocket Liftoff + Overhead Monorail ---
  const padX = 27, padZ = -126;
  b.cyl("strut", 0x3b4452, 11.2, 13.0, 1.1, 20, padX, 0.55, padZ);
  b.torus("orange", 0xf28c28, 9.2, 0.45, 6, 24, TAU, padX, 1.18, padZ, PI / 2, 0, 0);
  // Launch gantry tower
  b.box("strut", 0x455061, 2.8, 28, 2.8, padX + 7.5, 14, padZ);
  const arms = [];
  const armGeo = track.geo(new T.BoxGeometry(6.2, 0.85, 1.0));
  const armMat = track.mat(new T.MeshStandardMaterial({ color: 0xf28c28, roughness: 0.4, metalness: 0.5 }));
  for (const ay of [10, 19]) {
    const pv = new T.Group();
    pv.position.set(padX + 6.2, ay, padZ);
    const am = new T.Mesh(armGeo, armMat);
    am.position.x = -3.1;
    pv.add(am);
    group.add(pv);
    arms.push(pv);
  }

  const rocket = new T.Group();
  const rkb = createBatch(track, {
    hull: { roughness: 0.25, metalness: 0.35 },
    trim: { roughness: 0.35, metalness: 0.6 },
    flame: { emissive: 0xffaa2b, emissiveIntensity: 2.8, roughness: 0.1 },
  });
  rkb.cyl("hull", 0xf7fbff, 2.3, 2.6, 22, 16, 0, 12.2, 0);
  rkb.cone("hull", 0xf28c28, 2.3, 7.6, 16, 0, 27.0, 0);
  rkb.cyl("trim", 0x263142, 2.42, 2.42, 2.0, 16, 0, 18.0, 0);
  rkb.cyl("trim", 0x263142, 2.42, 2.42, 2.0, 16, 0, 5.2, 0);
  for (let k = 0; k < 4; k++) {
    const a = (k * PI) / 2;
    rkb.box("trim", 0xf28c28, 3.2, 5.4, 0.45, cos(a) * 3.1, 3.4, sin(a) * 3.1, 0, -a, 0);
  }
  rkb.flush(rocket);
  const plumeMat = track.mat(
    new T.MeshBasicMaterial({ color: 0xffbe4a, transparent: true, opacity: 0.92 }),
  );
  const plume = new T.Mesh(track.geo(new T.ConeGeometry(3.2, 22, 9)), plumeMat);
  plume.rotation.x = PI;
  plume.position.y = -10.5;
  rocket.add(plume);
  rocket.position.set(padX, 1.0, padZ);
  group.add(rocket);

  // Overhead pressurized monorail viaduct & animated train pod (y = 16.5m)
  const monoZ = -88;
  for (const side of [-1, 1]) {
    b.box("strut", 0x455061, 2.2, 16.6, 2.2, side * 14.5, 8.3, monoZ);
  }
  b.box("dome", 0xdce4ef, 120, 1.15, 2.1, 0, 16.2, monoZ);
  const pod = new T.Group();
  const pb = createBatch(track, {
    body: { roughness: 0.28, metalness: 0.35 },
    win: { emissive: 0x3ef5e8, emissiveIntensity: 1.5, roughness: 0.2 },
  });
  pb.box("body", 0xf4f8ff, 11.4, 2.6, 2.6, 0, 1.9, 0);
  pb.box("body", 0xf28c28, 11.6, 0.5, 2.75, 0, 1.0, 0);
  pb.box("win", 0x52fff4, 9.6, 0.8, 2.72, 0, 2.2, 0);
  pb.flush(pod);
  pod.position.set(-40, 16.2, monoZ);
  group.add(pod);

  // Cryo vapor puffs / low-gravity dust wisps
  const puffCount = 42;
  const puffGeo = track.geo(new T.IcosahedronGeometry(1.1, 1));
  const puffMat = track.mat(
    new T.MeshBasicMaterial({ color: 0xeef5ff, transparent: true, opacity: 0.55 }),
  );
  const puffs = new T.InstancedMesh(puffGeo, puffMat, puffCount);
  const puffSeed = Array.from({ length: puffCount }, (_, i) => ({
    a: rng() * TAU,
    r: 1.5 + rng() * 5.2,
    ph: i / puffCount,
  }));
  group.add(puffs);

  b.flush(group, ["dome", "strut"]);

  const mat4 = new T.Matrix4();
  const quat = new T.Quaternion();
  const pos = new T.Vector3();
  const scl = new T.Vector3();

  function update(d, t) {
    earth.rotation.y = t * 0.012;
    for (const ds of dishes) {
      ds.pivot.rotation.y = sin(t * 0.45 + ds.ph) * 0.9;
    }
    for (const rv of rovers) {
      const travel = ((t * 4.5 + abs(rv.zStart)) % 190);
      rv.rv.position.set(rv.rx, 0, rv.dir < 0 ? -travel - 6 : -196 + travel);
      rv.rv.rotation.y = rv.dir < 0 ? 0 : PI;
    }

    // Launch sequence keyed smoothly to d
    const armOpen = smooth(d, 42, 68);
    const launch = smooth(d, 64, 152);
    const fire = smooth(d, 56, 68) * (1 - smooth(d, 150, 168));
    for (const pv of arms) pv.rotation.z = -armOpen * 1.1;

    rocket.position.y = 1.0 + launch * launch * 155;
    plume.visible = fire > 0.02;
    plume.scale.set(0.85 + fire * 0.55 + sin(t * 36) * 0.1, 0.4 + fire * 1.35 + sin(t * 28) * 0.2, 0.85 + fire * 0.55);

    // Overhead monorail crossing
    pod.position.x = lerp(-54, 54, smooth(d, 20, 108));

    // Expanding launch vapor cloud
    const showPuffs = smooth(d, 38, 60) * (1 - smooth(d, 132, 165));
    puffs.visible = showPuffs > 0.02;
    if (puffs.visible) {
      for (let i = 0; i < puffCount; i++) {
        const pf = puffSeed[i];
        const age = (pf.ph + t * 0.35) % 1;
        const rad = pf.r + age * 14 * (0.4 + fire);
        pos.set(padX + cos(pf.a) * rad, 1.2 + age * 7.5, padZ + sin(pf.a) * rad);
        scl.setScalar((0.8 + age * 2.8) * showPuffs * (1 - age * 0.5));
        mat4.compose(pos, quat, scl);
        puffs.setMatrixAt(i, mat4);
      }
      puffs.instanceMatrix.needsUpdate = true;
    }
  }

  function reset() {
    rocket.position.y = 1.0;
    plume.visible = false;
    puffs.visible = false;
    update(0, 0);
  }

  update(0, 0);
  return { group, update, reset, dispose: () => { track.dispose(); group.clear(); } };
}

/* ============================================================================
 *  2: DREAM DIMENSION  — Folding Origami World, Gravity Inversion & Tesseract
 * ============================================================================ */

function buildDreamDimension() {
  const track = createTracker();
  const rng = seeded(303);
  const group = new T.Group();
  group.name = "dream-dimension";

  const b = createBatch(track, {
    ivory: { roughness: 0.34, metalness: 0.12 },
    pastel: { roughness: 0.42, metalness: 0.08 },
    gold: { roughness: 0.24, metalness: 0.86 },
    amethyst: { roughness: 0.28, metalness: 0.32 },
    glow: { emissive: 0x3ef5cf, emissiveIntensity: 1.5, roughness: 0.2 },
    rose: { emissive: 0xff6b9d, emissiveIntensity: 1.2, roughness: 0.2 },
    prism: { emissive: 0xffd166, emissiveIntensity: 1.4, roughness: 0.15 },
  });

  // Dream deck checker-contour procedural texture outside |x| = 6.0
  const deckTex = makeCanvasTex(
    256,
    256,
    (ctx, w, h) => {
      ctx.fillStyle = "#52408d";
      ctx.fillRect(0, 0, w, h);
      ctx.fillStyle = "#6c57b0";
      ctx.fillRect(0, 0, w / 2, h / 2);
      ctx.fillRect(w / 2, h / 2, w / 2, h / 2);
      ctx.strokeStyle = "#d9c2ff";
      ctx.lineWidth = 3;
      ctx.strokeRect(4, 4, w - 8, h - 8);
      ctx.strokeStyle = "rgba(62,245,207,0.45)";
      ctx.lineWidth = 2;
      ctx.strokeRect(w / 2, 0, 1, h);
      ctx.strokeRect(0, h / 2, w, 1);
    },
    track,
    18,
    24,
  );
  const deckMat = track.mat(
    new T.MeshStandardMaterial({ map: deckTex, vertexColors: true, roughness: 0.55, metalness: 0.18 }),
  );
  addSideGround(group, track, deckMat, -0.35, 130, -390, 320, 22, 24, (px, pz) => {
    const ax = abs(px);
    const wave = smooth(ax, 10, 48);
    // Undulating dream horizon waves rising smoothly far off the road
    let h = (sin(px * 0.055) * cos(pz * 0.048) * 5.5 + sin((px + pz) * 0.03) * 3.0) * wave;
    const far = max(ax - 75, max(0, -pz - 220));
    if (far > 0) h += smooth(far, 0, 130) * (32 + 16 * sin(pz * 0.05 + px * 0.04));
    return { h, c: ax < 18 ? 0xefe6ff : far > 18 ? 0x8b70d8 : 0xb39dff };
  });

  // Glowing side edge ribbons along |x| = 6.25
  for (const side of [-1, 1]) {
    b.box("ivory", 0xf7f0ff, 1.0, 0.42, SET_LEN + 18, side * 6.65, 0.18, -104);
    b.box("glow", 0x36f1cd, 0.22, 0.18, SET_LEN + 14, side * 6.22, 0.42, -104);
    b.box("gold", 0xffd166, 0.24, 0.24, SET_LEN + 14, side * 7.12, 0.4, -104);
  }

  // Horizon monumental concentric dream rings framing the entire valley
  b.torus("gold", 0xffd166, 78, 1.8, 8, 48, TAU, 0, 14, -245, 0.18, 0.06, 0);
  b.torus("rose", 0xff6b9d, 58, 1.15, 6, 40, TAU, 0, 19, -238, -0.22, 0.12, 0);
  b.torus("glow", 0x36f1cd, 42, 0.85, 6, 36, TAU, 0, 22, -230, 0.14, -0.1, 0);

  // --- Choreographed Animated Event: The Great Origami World Fold (8 hinged pairs!) ---
  const foldPairs = [];
  const foldColors = [0xff8fab, 0x9b86ff, 0x5be7c4, 0xffd166];
  const foldSharedMats = {
    face: track.mat(new T.MeshStandardMaterial({ vertexColors: true, roughness: 0.35, metalness: 0.12 })),
    trim: track.mat(new T.MeshStandardMaterial({ vertexColors: true, roughness: 0.25, metalness: 0.85 })),
    winEven: track.mat(new T.MeshStandardMaterial({ vertexColors: true, emissive: 0xffd166, emissiveIntensity: 1.4, roughness: 0.2 })),
    winOdd: track.mat(new T.MeshStandardMaterial({ vertexColors: true, emissive: 0x3ef5cf, emissiveIntensity: 1.4, roughness: 0.2 })),
  };
  for (let i = 0; i < 8; i++) {
    const fz = -28 - i * 21;
    const fc = foldColors[i % foldColors.length];
    const sidePair = [];
    for (const side of [-1, 1]) {
      // Hinge anchored strictly at |x| = 11.4m, y = 0 (always clears |x| <= 6.1 and rises to arch overhead at y >= 16m)
      const hinge = new T.Group();
      hinge.position.set(side * 11.4, 0.15, fz);

      const fb = createBatch(track, {
        face: foldSharedMats.face,
        trim: foldSharedMats.trim,
        win: i % 2 === 0 ? foldSharedMats.winEven : foldSharedMats.winOdd,
      });
      // Towering origami wall panel rising 17.5m with curved upper crown that folds toward center at top!
      fb.box("face", fc, 2.2, 16.4, 11.2, 0, 8.2, 0);
      fb.box("trim", 0xffd166, 2.45, 0.65, 11.6, 0, 16.4, 0);
      fb.box("trim", 0xf8f2ff, 2.45, 0.65, 11.6, 0, 8.2, 0);
      // Framed dream sky-window ribs & cantilevered Escher balcony stairs
      for (const wy of [4.2, 11.8]) {
        fb.box("win", i % 2 === 0 ? 0xfff0a8 : 0x80ffea, 2.52, 3.0, 2.8, 0, wy, -2.6);
        fb.box("win", i % 2 === 0 ? 0xfff0a8 : 0x80ffea, 2.52, 3.0, 2.8, 0, wy, 2.6);
      }
      // Side cantilevered Escher stair steps
      for (let st = 0; st < 5; st++) {
        fb.box("face", 0xf7f0ff, 2.8, 0.45, 1.5, side * -1.4, 5.2 + st * 1.15, -4.0 + st * 1.8);
      }
      // Upper diagonal vault wing (hinged at top so at fold=1 it forms a sky bridge at y >= 16.4m!)
      fb.box("face", fc, 8.4, 1.45, 9.6, side * -4.2, 17.2, 0, 0, 0, side * -0.18);
      fb.box("trim", 0xffd166, 8.6, 0.42, 9.8, side * -4.2, 16.4, 0, 0, 0, side * -0.18);
      fb.flush(hinge);
      group.add(hinge);
      sidePair.push({ hinge, side });
    }
    foldPairs.push({ z: fz, sides: sidePair });
  }

  // Inverted dream islands hanging upside-down high overhead (y >= 19m)
  const floatIslands = [];
  const islandSharedMats = {
    rock: track.mat(new T.MeshStandardMaterial({ vertexColors: true, roughness: 0.65, metalness: 0.1 })),
    house: track.mat(new T.MeshStandardMaterial({ vertexColors: true, roughness: 0.35, metalness: 0.15 })),
    glow: track.mat(new T.MeshStandardMaterial({ vertexColors: true, emissive: 0xffc861, emissiveIntensity: 1.5, roughness: 0.2 })),
  };
  for (let i = 0; i < 9; i++) {
    const ig = new T.Group();
    const ib = createBatch(track, islandSharedMats);
    const r = 3.6 + rng() * 3.8;
    // Upside-down floating cone island with tiny inverted dream house on underside!
    ib.cone("rock", i % 2 === 0 ? 0x6b4bb8 : 0x526ee0, r, r * 1.7, 7, 0, r * 0.85, 0);
    ib.box("house", 0xf8efff, 2.4, 2.4, 2.4, 0, -1.2, 0);
    ib.cone("house", 0xff6b9d, 2.2, 1.8, 4, 0, -3.2, 0, PI, PI / 4, 0);
    ib.box("glow", 0xffdf80, 0.7, 0.7, 2.55, 0, -1.2, 0);
    ib.flush(ig);
    const side = i % 2 === 0 ? -1 : 1;
    const ix = side * (16 + rng() * 24);
    const iy = 21 + rng() * 14;
    const iz = -24 - i * 21;
    ig.position.set(ix, iy, iz);
    group.add(ig);
    floatIslands.push({ ig, iy, ph: rng() * TAU, sp: 0.5 + rng() * 0.4 });
  }

  // Colossal nested Tesseract / Gyroscope Shrine looming ahead (bottom stays >= 16m at full bloom)
  const tesseract = new T.Group();
  tesseract.position.set(0, 35.5, -158);
  const tRingGeo = [
    track.geo(new T.TorusGeometry(13.5, 0.72, 6, 20)),
    track.geo(new T.TorusGeometry(9.8, 0.58, 6, 18)),
    track.geo(new T.TorusGeometry(6.2, 0.45, 5, 14)),
  ];
  const tMats = [
    track.mat(new T.MeshStandardMaterial({ color: 0xffd166, roughness: 0.2, metalness: 0.88 })),
    track.mat(new T.MeshStandardMaterial({ color: 0x3ef5cf, emissive: 0x20d6b2, emissiveIntensity: 0.9, roughness: 0.25 })),
    track.mat(new T.MeshStandardMaterial({ color: 0xff6b9d, emissive: 0xe6457d, emissiveIntensity: 0.8, roughness: 0.25 })),
  ];
  const tRings = tRingGeo.map((geo, k) => {
    const m = new T.Mesh(geo, tMats[k]);
    tesseract.add(m);
    return m;
  });
  const tCore = new T.Mesh(
    track.geo(new T.OctahedronGeometry(3.4, 0)),
    track.mat(new T.MeshStandardMaterial({ color: 0xfff7dc, emissive: 0xffd166, emissiveIntensity: 1.8, roughness: 0.1 })),
  );
  tesseract.add(tCore);
  group.add(tesseract);

  // Giant amethyst crystal obelisks & impossible floating arches in background
  for (let i = 0; i < 16; i++) {
    const side = i % 2 === 0 ? -1 : 1;
    const cx = side * (22 + rng() * 38);
    const cz = -10 - i * 14;
    const ch = 12 + rng() * 20;
    b.cone("amethyst", i % 3 === 0 ? 0x9b66ff : 0x5c7eff, 2.2 + rng() * 1.4, ch, 5, cx, ch * 0.45, cz, (rng() - 0.5) * 0.35, rng(), (rng() - 0.5) * 0.35);
  }

  // Origami birds soaring gracefully high overhead (y >= 17m)
  const birds = [];
  const birdGeo = track.geo(new T.ConeGeometry(0.95, 2.6, 3));
  birdGeo.rotateX(PI / 2);
  const birdMat = track.mat(new T.MeshStandardMaterial({ color: 0xfff0fa, emissive: 0xff9ec4, emissiveIntensity: 0.28, roughness: 0.4 }));
  for (let i = 0; i < 12; i++) {
    const bg = new T.Mesh(birdGeo, birdMat);
    group.add(bg);
    birds.push({ bg, r: 16 + rng() * 24, y: 17.5 + rng() * 11, z: -20 - i * 16, ph: rng() * TAU, sp: 0.55 + rng() * 0.45 });
  }

  // Upward gravity-inverted prism motes (InstancedMesh)
  const moteCount = 130;
  const moteGeo = track.geo(new T.OctahedronGeometry(0.28, 0));
  const moteMat = track.mat(new T.MeshBasicMaterial({ color: 0x7affea }));
  const motes = new T.InstancedMesh(moteGeo, moteMat, moteCount);
  const moteSeeds = Array.from({ length: moteCount }, () => ({
    x: (rng() < 0.5 ? -1 : 1) * (7.2 + rng() * 28),
    z: -rng() * 210,
    ph: rng(),
    sp: 0.08 + rng() * 0.14,
  }));
  group.add(motes);

  b.flush(group, ["ivory", "pastel", "amethyst"]);

  const mat4 = new T.Matrix4();
  const quat = new T.Quaternion();
  const pos = new T.Vector3();
  const scl = new T.Vector3();
  const eul = new T.Euler();

  function update(d, t) {
    // Origami pop-up fold waves open cleanly as the rider approaches each arch pair!
    for (const fp of foldPairs) {
      const ahead = -fp.z - d; // positive when ahead of rider
      const unfold = smooth(ahead, 125, 42);
      const breath = sin(t * 1.4 + fp.z * 0.07) * 0.035;
      for (const s of fp.sides) {
        // Starts folded flat outward (1.36 rad), rises smoothly to vertical cathedral arch (0 rad)
        s.hinge.rotation.z = s.side * (-(1 - unfold) * 1.38 + breath);
      }
    }

    // Floating upside-down dream islands gently flip & bob
    for (const fi of floatIslands) {
      fi.ig.position.y = fi.iy + sin(t * fi.sp + fi.ph) * 1.5;
      fi.ig.rotation.y = t * 0.16 + fi.ph;
      fi.ig.rotation.z = sin(t * 0.35 + fi.ph) * 0.12;
    }

    // Nested Tesseract Shrine spins in mesmerizing counter-axes and blooms near rider
    const bloom = 1 + smooth(d, 70, 148) * 0.35;
    tesseract.scale.setScalar(bloom);
    tRings[0].rotation.set(t * 0.38, t * 0.25, 0);
    tRings[1].rotation.set(-t * 0.52, t * 0.41, t * 0.2);
    tRings[2].rotation.set(t * 0.72, -t * 0.65, t * 0.34);
    tCore.rotation.set(t * 1.1, t * 0.85, 0);

    // Origami birds sweeping in figure-8 ribbons above headroom
    for (const bd of birds) {
      const a = t * bd.sp + bd.ph;
      bd.bg.position.set(sin(a) * bd.r, bd.y + sin(a * 2) * 1.8, bd.z + cos(a) * 10);
      bd.bg.rotation.y = cos(a) * 0.7;
      bd.bg.rotation.z = sin(a) * 0.35;
    }

    // Gravity-inverted upward prism motes
    for (let i = 0; i < moteCount; i++) {
      const ms = moteSeeds[i];
      const u = (ms.ph + t * ms.sp) % 1;
      pos.set(ms.x, u * 30, ms.z);
      eul.set(t + ms.ph * 8, t * 0.8, 0);
      quat.setFromEuler(eul);
      scl.setScalar(sin(u * PI) * 1.25 + 0.1);
      mat4.compose(pos, quat, scl);
      motes.setMatrixAt(i, mat4);
    }
    motes.instanceMatrix.needsUpdate = true;
  }

  function reset() {
    update(0, 0);
  }

  update(0, 0);
  return { group, update, reset, dispose: () => { track.dispose(); group.clear(); } };
}

/* ============================================================================
 *  3: CLOCKWORK CITY  — Towering Interlocking Brass Gears & Grand Bell Chime
 * ============================================================================ */

function buildClockworkCity() {
  const track = createTracker();
  const rng = seeded(404);
  const group = new T.Group();
  group.name = "dream-clockwork-city";

  const b = createBatch(track, {
    iron: { roughness: 0.56, metalness: 0.78 },
    brass: { roughness: 0.28, metalness: 0.88 },
    copper: { roughness: 0.36, metalness: 0.72 },
    verdigris: { roughness: 0.62, metalness: 0.35 },
    masonry: { roughness: 0.84, metalness: 0.08 },
    crimson: { roughness: 0.68, metalness: 0.08 },
    glow: { emissive: 0xffa638, emissiveIntensity: 1.6, roughness: 0.22 },
  });

  // Victorian cobblestone & iron-plate promenade texture
  const floorTex = makeCanvasTex(
    256,
    256,
    (ctx, w, h) => {
      ctx.fillStyle = "#2b2f3a";
      ctx.fillRect(0, 0, w, h);
      for (let y = 0; y < h; y += 32) {
        const off = (y / 32) % 2 === 0 ? 0 : 16;
        for (let x = -16; x < w + 16; x += 32) {
          ctx.fillStyle = ((x + y) % 64 === 0) ? "#3b3e4a" : "#323540";
          ctx.fillRect(x + off + 2, y + 2, 28, 28);
        }
      }
      ctx.strokeStyle = "#b88b35";
      ctx.lineWidth = 4;
      ctx.strokeRect(4, 4, w - 8, h - 8);
    },
    track,
    18,
    26,
  );
  const floorMat = track.mat(
    new T.MeshStandardMaterial({ map: floorTex, vertexColors: true, roughness: 0.66, metalness: 0.38 }),
  );
  addSideGround(group, track, floorMat, -0.05, 130, -390, 310, 20, 22, (px, pz) => {
    const ax = abs(px);
    const edge = max(ax - 72, max(0, -pz - 230));
    const h = edge > 0 ? smooth(edge, 0, 120) * (18 + 14 * sin(pz * 0.05) * cos(px * 0.04)) : 0;
    return { h, c: ax < 18 ? 0x6b6052 : 0x4b464a };
  });

  // Clock dial procedural texture with Roman numerals
  const dialTex = makeCanvasTex(
    256,
    256,
    (ctx, w, h) => {
      const cx = w / 2, cy = h / 2;
      ctx.fillStyle = "#fff4d6";
      ctx.beginPath();
      ctx.arc(cx, cy, 122, 0, TAU);
      ctx.fill();
      ctx.strokeStyle = "#9e6b21";
      ctx.lineWidth = 10;
      ctx.stroke();
      ctx.strokeStyle = "#2b241d";
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(cx, cy, 90, 0, TAU);
      ctx.stroke();
      const romans = ["XII", "I", "II", "III", "IV", "V", "VI", "VII", "VIII", "IX", "X", "XI"];
      ctx.fillStyle = "#241d16";
      ctx.font = "bold 20px serif";
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      for (let i = 0; i < 12; i++) {
        const a = (i * TAU) / 12 - PI / 2;
        ctx.fillText(romans[i], cx + cos(a) * 102, cy + sin(a) * 102);
      }
      for (let i = 0; i < 60; i++) {
        const a = (i * TAU) / 60;
        const r1 = i % 5 === 0 ? 79 : 84;
        ctx.beginPath();
        ctx.moveTo(cx + cos(a) * r1, cy + sin(a) * r1);
        ctx.lineTo(cx + cos(a) * 89, cy + sin(a) * 89);
        ctx.stroke();
      }
    },
    track,
  );
  const dialMat = track.mat(
    new T.MeshStandardMaterial({ map: dialTex, emissive: 0xffd68c, emissiveMap: dialTex, emissiveIntensity: 0.48, roughness: 0.3 }),
  );

  // Brass curb rails & ornate Victorian gas-lamp posts along |x| = 6.2 .. 7.8
  for (const side of [-1, 1]) {
    b.box("iron", 0x262c38, 1.35, 0.48, SET_LEN + 18, side * 6.85, 0.24, -104);
    b.box("brass", 0xd6a43c, 0.32, 0.22, SET_LEN + 16, side * 6.24, 0.56, -104);
    for (let z = 0; z >= -208; z -= 16) {
      b.cyl("iron", 0x242936, 0.16, 0.28, 4.6, 8, side * 7.25, 2.3, z);
      b.cyl("brass", 0xd8a63c, 0.28, 0.22, 0.35, 8, side * 7.25, 4.65, z);
      b.sph("glow", 0xffc057, 0.36, 8, 6, side * 7.25, 5.05, z);
      b.cone("brass", 0x9c6e22, 0.48, 0.45, 8, side * 7.25, 5.42, z);
    }
  }

  // Towering interlocking toothed brass & copper gears along both flanks!
  const brassMat = track.mat(new T.MeshStandardMaterial({ color: 0xd9a738, roughness: 0.26, metalness: 0.88 }));
  const copperMat = track.mat(new T.MeshStandardMaterial({ color: 0xc2703d, roughness: 0.34, metalness: 0.78 }));
  const ironMat = track.mat(new T.MeshStandardMaterial({ color: 0x3b4352, roughness: 0.46, metalness: 0.82 }));
  const gearSpecs = [
    // Shared gear geometries reused cleanly!
    makeGearGeo(16, 10.6, 9.2, 2.6, 1.3, 6, track),
    makeGearGeo(24, 15.2, 13.7, 3.8, 1.4, 8, track),
    makeGearGeo(12, 6.8, 5.6, 1.8, 1.15, 5, track),
  ];

  const spinningGears = [];
  const clockHands = [];
  for (let i = 0; i < 6; i++) {
    const gz = -22 - i * 30;
    for (const side of [-1, 1]) {
      const gx = side * (16.5 + (i % 2) * 2.5);
      // Heavy iron A-frame axle stanchion
      b.box("iron", 0x242a38, 2.2, 14.5, 2.8, gx + side * 2.2, 7.25, gz);
      b.cyl("brass", 0xd8a63c, 0.95, 0.95, 4.4, 12, gx, 11.2, gz, 0, 0, PI / 2);

      // Primary Hero Gear (16T or 24T alternating)
      const gIdx = (i + (side < 0 ? 0 : 1)) % 2;
      const gMesh = new T.Mesh(gearSpecs[gIdx], gIdx === 0 ? brassMat : copperMat);
      gMesh.position.set(gx, 11.2 + gIdx * 2.4, gz);
      gMesh.rotation.y = PI / 2;
      group.add(gMesh);
      spinningGears.push({
        m: gMesh,
        ratio: gIdx === 0 ? 1.0 : -16 / 24,
        phase: gIdx === 0 ? 0 : PI / 24,
        axis: "x",
      });

      // Meshing companion smaller gear mounted slightly forward
      const cMesh = new T.Mesh(gearSpecs[2], ironMat);
      cMesh.position.set(gx - side * 1.4, 5.6, gz + 12.2);
      cMesh.rotation.y = PI / 2;
      group.add(cMesh);
      spinningGears.push({
        m: cMesh,
        ratio: -1.33,
        phase: 0.25,
        axis: "x",
      });
    }
  }

  // Grand Clock Towers flanking both sides with real sweeping hour/minute hands!
  const towerList = [
    [-26, -42, 34],
    [28, -74, 38],
    [-28, -142, 42],
    [26, -174, 32],
  ];
  const handGeo = track.geo(new T.BoxGeometry(0.32, 3.8, 0.2));
  handGeo.translate(0, 1.5, 0);
  const handMat = track.mat(new T.MeshStandardMaterial({ color: 0x1a1d24, roughness: 0.35, metalness: 0.8 }));

  for (const [tx, tz, th] of towerList) {
    b.box("masonry", 0x5c534a, 9.2, th * 0.72, 9.2, tx, th * 0.36, tz);
    b.box("brass", 0xd8a63c, 10.0, 1.2, 10.0, tx, th * 0.72, tz);
    b.cone("verdigris", 0x3b8c7e, 6.2, th * 0.34, 8, tx, th * 0.89, tz);
    b.cyl("brass", 0xd8a63c, 0.24, 0.42, 6.5, 8, tx, th * 1.06 + 2.2, tz);
    // Glowing clock dial facing down the track (+Z)
    const dial = new T.Mesh(track.geo(new T.CircleGeometry(3.8, 16)), dialMat);
    dial.position.set(tx, th * 0.62, tz + 4.72);
    group.add(dial);
    const minH = new T.Mesh(handGeo, handMat);
    minH.position.set(tx, th * 0.62, tz + 4.86);
    const hrH = new T.Mesh(handGeo, handMat);
    hrH.scale.set(1.2, 0.65, 1);
    hrH.position.set(tx, th * 0.62, tz + 4.92);
    group.add(minH, hrH);
    clockHands.push({ minH, hrH, off: rng() * TAU });
  }

  // Towering overhead copper aqueduct arches & brass pendulums (bob stays y >= 15.9m!)
  const pendulums = [];
  for (const pz of [-60, -148]) {
    for (const side of [-1, 1]) {
      b.box("iron", 0x242a38, 2.8, 29.2, 3.0, side * 15.2, 14.6, pz);
      b.cyl("copper", 0xc2703d, 1.25, 1.25, 29.2, 12, side * 13.6, 14.6, pz);
    }
    b.box("brass", 0xd6a43c, 33.2, 2.0, 2.6, 0, 28.8, pz);
    // Pendulum hanging from y = 28.8 down 10.8m => bob bottom at y = 15.9 (safely > 14m!)
    const pvg = new T.Group();
    pvg.position.set(0, 28.8, pz);
    const rod = new T.Mesh(track.geo(new T.BoxGeometry(0.45, 10.6, 0.35)), brassMat);
    rod.position.y = -5.3;
    const bob = new T.Mesh(track.geo(new T.CylinderGeometry(2.1, 2.1, 0.55, 12)), brassMat);
    bob.rotation.x = PI / 2;
    bob.position.y = -10.8;
    pvg.add(rod, bob);
    group.add(pvg);
    pendulums.push({ pvg, ph: pz * 0.08 });
  }

  // Overhead horizontal copper steam conduits & crimson banners flanking edges
  for (const side of [-1, 1]) {
    b.cyl("copper", 0xb86a3a, 0.72, 0.72, SET_LEN, 10, side * 9.8, 5.2, -104, PI / 2, 0, 0);
    for (let z = -18; z >= -196; z -= 24) {
      b.box("crimson", 0xa82436, 0.14, 5.2, 2.2, side * 9.4, 8.8, z);
      b.box("brass", 0xd8a63c, 0.25, 0.28, 2.45, side * 9.4, 11.4, z);
    }
  }

  // Far horizon silhouette gears turning slowly behind the city skyline
  const skylineGear = new T.Mesh(gearSpecs[1], brassMat);
  skylineGear.position.set(0, 22, -255);
  skylineGear.scale.setScalar(2.4);
  group.add(skylineGear);
  spinningGears.push({ m: skylineGear, ratio: 0.18, phase: 0, axis: "z" });

  // --- Choreographed Animated Event: Grand Cathedral Belfry Chime & Bell Striker ---
  const belfryZ = -126;
  for (const side of [-1, 1]) {
    b.box("masonry", 0x5c534a, 4.6, 26, 4.6, side * 14.5, 13, belfryZ);
    b.cone("verdigris", 0x3b8c7e, 3.8, 7.5, 8, side * 14.5, 29.8, belfryZ);
  }
  b.box("brass", 0xd8a63c, 32, 2.4, 4.2, 0, 18.6, belfryZ);
  // Central glowing rose-window clock face high overhead
  const roseDial = new T.Mesh(track.geo(new T.CircleGeometry(4.6, 16)), dialMat);
  roseDial.position.set(0, 23.2, belfryZ + 1.8);
  group.add(roseDial);

  // Twin giant golden resonance bells & striker hammers (y >= 19m)
  const bellGeo = track.geo(new T.CylinderGeometry(1.1, 2.6, 3.6, 10));
  const hammerGeo = track.geo(new T.BoxGeometry(0.45, 4.4, 0.45));
  hammerGeo.translate(0, 2.2, 0);
  const hammers = [];
  for (const side of [-1, 1]) {
    const bell = new T.Mesh(bellGeo, brassMat);
    bell.position.set(side * 8.6, 22.8, belfryZ + 1.0);
    group.add(bell);
    const hPv = new T.Group();
    hPv.position.set(side * 11.4, 19.6, belfryZ + 1.0);
    const hRod = new T.Mesh(hammerGeo, ironMat);
    const hHead = new T.Mesh(track.geo(new T.SphereGeometry(0.75, 7, 5)), brassMat);
    hHead.position.y = 4.4;
    hPv.add(hRod, hHead);
    group.add(hPv);
    hammers.push({ hPv, side });
  }

  // Rising golden shockwave ring when the bell chimes (stays cleanly above y >= 15.2m)
  const chimeRing = new T.Mesh(
    track.geo(new T.TorusGeometry(3.2, 0.32, 5, 18)),
    track.mat(new T.MeshBasicMaterial({ color: 0xffd56b, transparent: true, opacity: 0.0 })),
  );
  chimeRing.position.set(0, 23.8, belfryZ + 2.2);
  group.add(chimeRing);

  // Rhythmic steam plumes bursting from side vents
  const steamCount = 44;
  const steamGeo = track.geo(new T.IcosahedronGeometry(0.95, 0));
  const steamMat = track.mat(new T.MeshBasicMaterial({ color: 0xf4f7fb, transparent: true, opacity: 0.56 }));
  const steam = new T.InstancedMesh(steamGeo, steamMat, steamCount);
  const steamSeeds = Array.from({ length: steamCount }, (_, i) => ({
    side: i % 2 === 0 ? -1 : 1,
    z: -32 - ((i * 19) % 162),
    ph: (i * 0.27) % 1,
  }));
  group.add(steam);

  b.flush(group, ["iron", "masonry", "brass"]);

  const mat4 = new T.Matrix4();
  const quat = new T.Quaternion();
  const pos = new T.Vector3();
  const scl = new T.Vector3();

  let gearAngle = 0;
  function update(d, t, dt = 0.016) {
    // Synchronized gear overdrive surge during the Grand Chime (d = 65..160)
    const surge = smooth(d, 60, 108) * (1 - smooth(d, 148, 178));
    gearAngle += clamp(dt, 0, 0.05) * (0.68 + surge * 2.1);

    for (const g of spinningGears) {
      if (g.axis === "z") g.m.rotation.z = gearAngle * g.ratio + g.phase;
      else g.m.rotation.x = gearAngle * g.ratio + g.phase;
    }
    for (const ch of clockHands) {
      ch.minH.rotation.z = -(t * 0.45 + ch.off + surge * 2.5);
      ch.hrH.rotation.z = -(t * 0.06 + ch.off);
    }
    for (const pn of pendulums) {
      pn.pvg.rotation.z = sin(t * 1.65 + pn.ph) * 0.42;
    }

    // Grand Chime striker hammers swing in and strike at d ~ 86..136
    const chimePhase = smooth(d, 68, 128);
    const strike = abs(sin(chimePhase * PI * 3.0));
    for (const hm of hammers) {
      hm.hPv.rotation.z = hm.side * lerp(-0.55, 0.52, strike);
    }
    const wave = (t * 0.85) % 1;
    chimeRing.scale.setScalar(0.8 + wave * 1.75);
    chimeRing.material.opacity = surge * (1 - wave) * 0.85;
    chimeRing.visible = surge > 0.04;

    // Rhythmic steam geyser puffs arching upward from copper conduits
    for (let i = 0; i < steamCount; i++) {
      const ss = steamSeeds[i];
      const u = (ss.ph + t * (0.45 + surge * 0.5)) % 1;
      pos.set(ss.side * (9.8 + sin(u * PI) * 1.4), 5.8 + u * (10.5 + surge * 6.5), ss.z);
      scl.setScalar((0.55 + u * 2.2) * (1 - u * 0.6));
      mat4.compose(pos, quat, scl);
      steam.setMatrixAt(i, mat4);
    }
    steam.instanceMatrix.needsUpdate = true;
  }

  function reset() {
    gearAngle = 0;
    chimeRing.visible = false;
    update(0, 0, 0.016);
  }

  update(0, 0, 0.016);
  return { group, update, reset, dispose: () => { track.dispose(); group.clear(); } };
}

/* ============================================================================
 *  4: CRUISE SHIP  — Lido Infinity Pools, Dining Tables, Ocean & Water Arch
 * ============================================================================ */

function buildCruiseShip() {
  const track = createTracker();
  const rng = seeded(505);
  const group = new T.Group();
  group.name = "dream-cruise-ship";

  const b = createBatch(track, {
    white: { roughness: 0.24, metalness: 0.12 },
    navy: { roughness: 0.36, metalness: 0.22 },
    coral: { roughness: 0.48, metalness: 0.08 },
    gold: { roughness: 0.28, metalness: 0.8 },
    chrome: { roughness: 0.2, metalness: 0.92 },
    linen: { roughness: 0.78, metalness: 0.02 },
    palm: { roughness: 0.72, metalness: 0.04 },
    trunk: { roughness: 0.88, metalness: 0.02 },
    tile: { roughness: 0.18, metalness: 0.12 },
    glow: { emissive: 0xffd07a, emissiveIntensity: 1.5, roughness: 0.25 },
  });

  // Teak luxury promenade deck planking texture (strictly |x| = 6.0 .. 26.5)
  const teakTex = makeCanvasTex(
    256,
    256,
    (ctx, w, h) => {
      ctx.fillStyle = "#b87c4b";
      ctx.fillRect(0, 0, w, h);
      for (let x = 0; x < w; x += 24) {
        ctx.fillStyle = x % 48 === 0 ? "#c18452" : "#ad7243";
        ctx.fillRect(x, 0, 22, h);
        ctx.fillStyle = "#5c3b20";
        ctx.fillRect(x + 22, 0, 2, h);
      }
      ctx.strokeStyle = "rgba(80,50,24,0.35)";
      for (let y = 0; y < h; y += 64) {
        ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(w, y); ctx.stroke();
      }
    },
    track,
    4,
    28,
  );
  const teakMat = track.mat(
    new T.MeshStandardMaterial({ map: teakTex, roughness: 0.62, metalness: 0.06 }),
  );
  addSideGround(group, track, teakMat, -0.02, 130, -340, 26.5, 1, 1);

  // Endless animated turquoise-azure ocean from outer ship gunwales |x| = 26.5 .. 330
  const seaTex = makeCanvasTex(
    256,
    256,
    (ctx, w, h) => {
      const g = ctx.createLinearGradient(0, 0, w, h);
      g.addColorStop(0, "#0a5e9e");
      g.addColorStop(0.5, "#0d7bc2");
      g.addColorStop(1, "#084f88");
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, w, h);
      ctx.strokeStyle = "rgba(195,245,255,0.35)";
      ctx.lineWidth = 3;
      for (let i = 0; i < 24; i++) {
        const y = (i * 23) % h;
        const x = (i * 59) % w;
        ctx.beginPath();
        ctx.moveTo(x, y);
        ctx.quadraticCurveTo(x + 26, y - 8, x + 52, y);
        ctx.stroke();
      }
    },
    track,
    18,
    26,
  );
  const seaMat = track.mat(
    new T.MeshStandardMaterial({ map: seaTex, roughness: 0.22, metalness: 0.18 }),
  );
  for (const side of [-1, 1]) {
    const og = track.geo(new T.PlaneGeometry(310, 560, 1, 1));
    og.rotateX(-PI / 2);
    og.translate(side * (26.5 + 155), -3.2, -120);
    group.add(new T.Mesh(og, seaMat));
    // Crisp white seafoam wake stripe hugging the ship's hull
    const wake = new T.Mesh(
      track.geo(new T.PlaneGeometry(7.2, 340, 1, 1)),
      track.mat(new T.MeshBasicMaterial({ color: 0xe6fbff, transparent: true, opacity: 0.62 })),
    );
    wake.rotation.x = -PI / 2;
    wake.position.set(side * 30.2, -3.05, -100);
    group.add(wake);
  }

  // White polished ship gunwales, outer glass rail, navy hull skirt & lifeboats
  for (const side of [-1, 1]) {
    b.box("white", 0xf7fbff, 1.35, 0.45, SET_LEN + 20, side * 6.8, 0.22, -104);
    b.box("navy", 0x163358, 0.85, 3.6, 260, side * 26.8, -1.5, -104);
    b.box("white", 0xf7fbff, 1.4, 0.6, 260, side * 26.6, 0.35, -104);
    b.box("chrome", 0xdce8f4, 0.18, 0.18, 256, side * 26.4, 1.45, -104);
    for (let z = 6; z >= -214; z -= 10) {
      b.box("white", 0xf4f9ff, 0.22, 1.3, 0.22, side * 26.4, 0.8, z);
    }
    // Suspended bright coral-orange rescue lifeboats on white davits
    for (const lz of [-36, -96, -156]) {
      b.cyl("coral", 0xff614a, 1.25, 1.25, 8.2, 10, side * 27.6, 3.8, lz, PI / 2, 0, 0);
      b.sph("coral", 0xff614a, 1.25, 10, 8, side * 27.6, 3.8, lz - 4.1);
      b.sph("coral", 0xff614a, 1.25, 10, 8, side * 27.6, 3.8, lz + 4.1);
      b.box("white", 0xf7fbff, 1.8, 0.6, 6.2, side * 27.6, 4.9, lz);
      b.box("white", 0xf4f9ff, 2.2, 4.2, 0.55, side * 26.2, 3.2, lz - 3.6);
      b.box("white", 0xf4f9ff, 2.2, 4.2, 0.55, side * 26.2, 3.2, lz + 3.6);
    }
  }

  // Shimmering turquoise swimming pools on both sides (animated ripples!)
  const poolTex = makeCanvasTex(
    256,
    256,
    (ctx, w, h) => {
      ctx.fillStyle = "#12b8cf";
      ctx.fillRect(0, 0, w, h);
      ctx.strokeStyle = "rgba(195,252,255,0.52)";
      ctx.lineWidth = 4;
      for (let i = 0; i < 20; i++) {
        ctx.beginPath();
        ctx.arc((i * 71) % w, (i * 113) % h, 18 + (i % 4) * 10, 0, TAU);
        ctx.stroke();
      }
    },
    track,
    2,
    4,
  );
  const poolMat = track.mat(
    new T.MeshStandardMaterial({ map: poolTex, roughness: 0.14, metalness: 0.12 }),
  );
  const poolSpecs = [
    [-14.2, -52, 10.6, 38],
    [14.2, -52, 10.6, 38],
    [-14.2, -148, 10.6, 34],
    [14.2, -148, 10.6, 34],
  ];
  const floats = [];
  const floatGeo = track.geo(new T.TorusGeometry(0.92, 0.34, 5, 12));
  const floatCols = [0xff5d6c, 0xffbe3b, 0xff8fe6];
  for (let idx = 0; idx < poolSpecs.length; idx++) {
    const [px, pz, pw, pl] = poolSpecs[idx];
    // Raised crisp white pool coping border
    b.box("white", 0xf7fbff, pw + 1.4, 0.42, 1.0, px, 0.21, pz - pl / 2 - 0.5);
    b.box("white", 0xf7fbff, pw + 1.4, 0.42, 1.0, px, 0.21, pz + pl / 2 + 0.5);
    b.box("white", 0xf7fbff, 1.0, 0.42, pl + 1.0, px - pw / 2 - 0.5, 0.21, pz);
    b.box("white", 0xf7fbff, 1.0, 0.42, pl + 1.0, px + pw / 2 + 0.5, 0.21, pz);
    // Shimmering water surface slightly above deck coping inner rim
    const pm = new T.Mesh(track.geo(new T.PlaneGeometry(pw, pl)), poolMat);
    pm.rotation.x = -PI / 2;
    pm.position.set(px, 0.3, pz);
    group.add(pm);
    // Pool ladders
    b.cyl("chrome", 0xe4eef7, 0.08, 0.08, 1.1, 6, px - (px < 0 ? -pw / 2 + 0.2 : pw / 2 - 0.2), 0.72, pz + 6);
    b.cyl("chrome", 0xe4eef7, 0.08, 0.08, 1.1, 6, px - (px < 0 ? -pw / 2 + 0.2 : pw / 2 - 0.2), 0.72, pz + 6.9);
    // Sun loungers lined alongside pool outer edge
    const side = px < 0 ? -1 : 1;
    for (let lz = pz - pl * 0.36; lz <= pz + pl * 0.36; lz += 4.2) {
      b.box("white", 0xfafcff, 2.2, 0.36, 1.05, side * 21.8, 0.25, lz);
      b.box("coral", 0xff6b7a, 0.85, 0.16, 0.95, side * 22.3, 0.52, lz, 0, 0, side * 0.45);
    }
    // Bobbing colorful inflatable pool float
    const fl = new T.Mesh(
      floatGeo,
      track.mat(new T.MeshStandardMaterial({ color: floatCols[idx % floatCols.length], roughness: 0.3 })),
    );
    fl.rotation.x = PI / 2;
    fl.position.set(px + (idx % 2 === 0 ? 1.4 : -1.4), 0.45, pz + 3.5);
    group.add(fl);
    floats.push({ fl, baseX: fl.position.x, baseZ: fl.position.z, ph: idx * 1.7 });
  }

  // Spiral coral-gold resort waterslide curling off left pool (x = -21, z = -66)
  b.cyl("chrome", 0xdce8f4, 0.45, 0.55, 11.2, 8, -22.2, 5.6, -70);
  b.torus("coral", 0xff5d6c, 4.2, 0.72, 8, 22, PI * 1.65, -20.0, 6.2, -67, PI / 2.2, 0.35, 0);
  b.torus("gold", 0xffbe3b, 3.8, 0.65, 8, 20, PI * 1.2, -19.2, 2.8, -65, PI / 2.3, 0.9, 0);

  // Fine-Dining Promenade Tables with cream linen tablecloths, chairs, umbrellas & table lamps!
  const tableZones = [
    [-12.5, -18], [12.5, -18],
    [-18.0, -24], [18.0, -24],
    [-11.8, -90], [11.8, -90],
    [-17.2, -98], [17.2, -98],
    [-11.8, -108], [11.8, -108],
    [-17.2, -116], [17.2, -116],
    [-12.5, -180], [12.5, -180],
    [-18.0, -188], [18.0, -188],
  ];
  for (let i = 0; i < tableZones.length; i++) {
    const [tx, tz] = tableZones[i];
    // Draped round tablecloth pedestal
    b.cyl("linen", 0xfff8ec, 1.45, 1.55, 1.05, 12, tx, 0.55, tz);
    b.cyl("white", 0xf4f8ff, 1.52, 1.52, 0.14, 12, tx, 1.1, tz);
    // Warm glowing dinner table lamp
    b.cyl("gold", 0xf2b841, 0.12, 0.18, 0.42, 8, tx, 1.38, tz);
    b.sph("glow", 0xffd578, 0.24, 8, 6, tx, 1.66, tz);
    // 4 neat bentwood chairs around table
    for (let k = 0; k < 4; k++) {
      const a = k * (PI / 2) + 0.4;
      const cx = tx + cos(a) * 2.1;
      const cz = tz + sin(a) * 2.1;
      b.cyl("navy", 0x163358, 0.45, 0.45, 0.55, 8, cx, 0.3, cz);
      b.box("navy", 0x163358, 0.72, 0.78, 0.12, cx + cos(a) * 0.38, 0.85, cz + sin(a) * 0.38, 0, -a + PI / 2, 0);
    }
    // Festive striped resort umbrella above alternate tables
    if (i % 2 === 0) {
      b.cyl("chrome", 0xe2ebf5, 0.08, 0.08, 3.6, 6, tx, 2.8, tz);
      b.cone(i % 4 === 0 ? "coral" : "navy", i % 4 === 0 ? 0xff5d6c : 0x1b4c8a, 2.65, 1.1, 8, tx, 4.75, tz);
      b.sph("gold", 0xffd066, 0.16, 6, 6, tx, 5.38, tz);
    }
  }

  // Potted Resort Palm Trees along the promenade (kept strictly clear of |x| < 6.8)
  const palmTops = [];
  for (let i = 0; i < 10; i++) {
    const side = i % 2 === 0 ? -1 : 1;
    const px = side * 9.8;
    const pz = -14 - i * 20;
    b.cyl("white", 0xf7fbff, 0.75, 0.58, 0.95, 10, px, 0.48, pz);
    b.cyl("trunk", 0x8f623d, 0.24, 0.36, 4.6, 7, px, 2.9, pz, 0, 0, side * 0.08);
    const frondG = new T.Group();
    frondG.position.set(px - side * 0.2, 5.2, pz);
    const fb = createBatch(track, { leaf: { roughness: 0.65, metalness: 0.05 } });
    for (let k = 0; k < 5; k++) {
      const a = (k * TAU) / 5 + rng() * 0.25;
      fb.box("leaf", k % 2 === 0 ? 0x2cb55a : 0x3ad16c, 0.76, 0.14, 2.5, cos(a) * 1.2, -0.1, sin(a) * 1.2, 0.35, -a + PI / 2, 0);
    }
    fb.flush(frondG);
    group.add(frondG);
    palmTops.push({ frondG, ph: rng() * TAU });
  }

  // Grand Nautical Entrance Arch (z = -6), Twin Iconic Funnels (z = -168), Panoramic Bridge (z = -202)
  for (const z of [-6, -202]) {
    for (const side of [-1, 1]) {
      b.box("white", 0xf7fbff, 3.2, 16.5, 4.4, side * 14.5, 8.25, z);
      b.box("navy", 0x163358, 3.4, 2.0, 4.6, side * 14.5, 1.4, z);
      b.box("gold", 0xffc642, 3.4, 0.65, 4.6, side * 14.5, 13.8, z);
    }
    b.box("white", 0xf7fbff, 34, 2.8, 4.6, 0, 17.2, z);
    b.box("navy", 0x163358, 28, 1.15, 4.85, 0, 17.0, z);
  }
  // Twin Iconic Cruise Ship Funnels towering high ahead (z = -168)
  for (const side of [-1, 1]) {
    b.cyl("white", 0xf7fbff, 3.6, 4.8, 24, 14, side * 20.5, 12, -168);
    b.cyl("coral", 0xff5d6c, 3.9, 4.1, 6.2, 14, side * 20.5, 22.8, -168);
    b.cyl("navy", 0x163358, 4.05, 4.05, 3.8, 14, side * 20.5, 27.6, -168);
    b.cyl("gold", 0xffc642, 4.1, 4.1, 0.8, 14, side * 20.5, 25.6, -168);
  }

  // Rotating navigation radar bar atop the panoramic exit bridge
  const radar = new T.Mesh(track.geo(new T.BoxGeometry(8.5, 0.65, 0.9)), b.mats.white);
  radar.position.set(0, 20.2, -202);
  group.add(radar);

  // Warm overhead cafe bistro string-light arches spanning safely above y >= 15.8m
  for (const bz of [-26, -86, -108, -124, -182]) {
    b.torus("glow", 0xffde88, 14.6, 0.12, 5, 20, PI * 0.86, 0, 6.2, bz, 0, 0, PI * 0.07);
  }

  // Distant sunny horizon tropical islands & sailboats
  for (const [ix, iz, ir] of [[-125, -245, 28], [135, -220, 34], [95, -105, 18]]) {
    b.cone("palm", 0x2f8a6e, ir, ir * 0.58, 10, ix, ir * 0.24 - 3.2, iz);
  }

  // Soaring tropical seagulls overhead (y >= 17m)
  const gulls = [];
  const gullGeo = track.geo(new T.BoxGeometry(2.2, 0.14, 0.5));
  const gullMat = track.mat(new T.MeshBasicMaterial({ color: 0xffffff }));
  for (let i = 0; i < 10; i++) {
    const gg = new T.Mesh(gullGeo, gullMat);
    group.add(gg);
    gulls.push({ gg, r: 12 + rng() * 22, y: 17.5 + rng() * 10, z: -20 - i * 18, ph: rng() * TAU, sp: 0.6 + rng() * 0.45 });
  }

  // --- Choreographed Animated Event: Synchronized Pool Fountain Water Arch Tunnel + Breaching Dolphins ---
  const jetCount = 128;
  const jetGeo = track.geo(new T.IcosahedronGeometry(0.42, 0));
  const jetMat = track.mat(new T.MeshBasicMaterial({ color: 0xd9fbff, transparent: true, opacity: 0.86 }));
  const jets = new T.InstancedMesh(jetGeo, jetMat, jetCount);
  const archZs = [-48, -62, -138, -154];
  group.add(jets);

  // Starboard-bow pod of stylized jumping dolphins beside the ship's white wake!
  const dolphins = [];
  const dGeo = track.geo(new T.CylinderGeometry(0.55, 0.25, 3.8, 6));
  dGeo.rotateX(PI / 2);
  const dMat = track.mat(new T.MeshStandardMaterial({ color: 0x3da8d9, roughness: 0.25, metalness: 0.22 }));
  for (let i = 0; i < 3; i++) {
    const dm = new T.Mesh(dGeo, dMat);
    group.add(dm);
    dolphins.push({ dm, x: 40 + i * 5.2, z: -145 - i * 9, ph: i * 0.9 });
  }

  b.flush(group, ["white", "navy", "coral", "linen"]);

  const mat4 = new T.Matrix4();
  const quat = new T.Quaternion();
  const pos = new T.Vector3();
  const scl = new T.Vector3();

  function update(d, t) {
    // Ocean waves & pool ripples smoothly scroll backwards
    seaTex.offset.y = -t * 0.16;
    poolTex.offset.y = -t * 0.08;
    poolTex.offset.x = sin(t * 0.5) * 0.04;

    radar.rotation.y = t * 1.4;

    for (const f of floats) {
      f.fl.position.y = 0.45 + sin(t * 2.1 + f.ph) * 0.1;
      f.fl.position.x = f.baseX + cos(t * 0.8 + f.ph) * 0.6;
    }
    for (const pt of palmTops) {
      pt.frondG.rotation.z = sin(t * 1.4 + pt.ph) * 0.06;
    }
    for (const gl of gulls) {
      const a = t * gl.sp + gl.ph;
      gl.gg.position.set(sin(a) * gl.r, gl.y + sin(a * 2.2) * 1.2, gl.z + cos(a) * 8);
      gl.gg.rotation.y = cos(a) * 0.8;
      gl.gg.rotation.z = sin(t * 7.5 + gl.ph) * 0.28;
    }

    // Choreographed Dancing Pool Water Arch Tunnel (always vaults to y = 17.8m above lane!)
    const active = smooth(d, 22, 52) * (1 - smooth(d, 165, 198));
    jets.visible = active > 0.02;
    if (jets.visible) {
      jetMat.opacity = 0.86 * active;
      let idx = 0;
      const perArch = floor(jetCount / archZs.length);
      for (const az of archZs) {
        for (let k = 0; k < perArch; k++) {
          const side = k < perArch / 2 ? -1 : 1;
          const u = ((k % (perArch / 2)) / (perArch / 2) + t * 0.85) % 1;
          // Fixed parabolic vault from |x|=8.6, y=0.6 up over center (0, 17.8)
          const px = lerp(side * 8.6, side * 0.15, u);
          const py = 0.6 + sin(u * PI * 0.5) * 17.2;
          pos.set(px, py, az + sin(u * 4 + t * 2) * 0.22);
          scl.setScalar(0.55 + (1 - u) * 0.75);
          mat4.compose(pos, quat, scl);
          jets.setMatrixAt(idx++, mat4);
        }
      }
      jets.instanceMatrix.needsUpdate = true;
    }

    // Breaching dolphins arcing cleanly beside the ship
    for (const dl of dolphins) {
      const u = ((t * 0.55 + dl.ph) % 1);
      const jump = sin(u * PI);
      dl.dm.position.set(dl.x, -3.8 + jump * 7.2, dl.z + (u - 0.5) * 14);
      dl.dm.rotation.x = -cos(u * PI) * 0.85;
    }
  }

  function reset() {
    jets.visible = false;
    update(0, 0);
  }

  update(0, 0);
  return { group, update, reset, dispose: () => { track.dispose(); group.clear(); } };
}

/* ============================================================================
 *  Public Entry Point (creates ONLY the requested dream ride on demand)
 * ============================================================================ */

const BUILDERS = [
  buildSpaceStation,
  buildMoonColony,
  buildDreamDimension,
  buildClockworkCity,
  buildCruiseShip,
];

export function createDreamRide(i) {
  const idx = ((Math.round(Number(i) || 0) % BUILDERS.length) + BUILDERS.length) % BUILDERS.length;
  return BUILDERS[idx]();
}
