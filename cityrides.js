import * as T from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";

// Five self-contained, art-directed 208 m side-route sets for Powder Rush.
// Local frame: forward -Z (0 to -208), ground Y = 0, road center X = 0.
// Parent provides road/water from x = -6..6, obstacles, coins, sky and fog.
// Clear envelope strictly preserved: |x| < 5.95 has zero geometry below y = 12.6.
//
// Variants:
//   0: Airport               (race jumbo jet taking off)
//   1: Skyscraper Construction (twin cranes swing giant loads)
//   2: Bustling Supermarket   (cart stampede, cereal towers & sky cascade)
//   3: Monsoon City           (flooded neon street, rain, monorail & lightning)
//   4: Floating Market        (boats, stalls, dragon procession & sky lanterns)

const { PI, sin, cos, abs, min, max, sqrt, floor, round, hypot } = Math;

const SET_LEN = 208;
const CLEAR_X = 6.0; // keep [-6..6] clear for parent road/water
const CLEAR_Y = 12.6; // keep overhead >= 12.6m (req: 12m above -4.52..4.52 + 1m)

const clamp = (v, lo, hi) => (v < lo ? lo : v > hi ? hi : v);
const lerp = (a, b, t) => a + (b - a) * t;
const smooth = (e0, e1, x) => {
  const t = clamp((x - e0) / (e1 - e0), 0, 1);
  return t * t * (3 - 2 * t);
};

// Deterministic Mulberry32 PRNG so sets never touch Math.random().
function makeRng(seed) {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// Per-instance resource tracker for airtight dispose().
function createBag() {
  const geos = new Set();
  const mats = new Set();
  const texs = new Set();
  const geo = (g) => {
    geos.add(g);
    return g;
  };
  const mat = (m) => {
    mats.add(m);
    if (m.map) texs.add(m.map);
    return m;
  };
  const tex = (tx) => {
    texs.add(tx);
    return tx;
  };
  const dispose = () => {
    for (const g of geos) g.dispose();
    for (const m of mats) m.dispose();
    for (const tx of texs) tx.dispose();
    geos.clear();
    mats.clear();
    texs.clear();
  };
  return { geo, mat, tex, dispose };
}

// Normalizes geometry for clean mergeGeometries() with vertex colors.
const _tmpCol = new T.Color();
const _vA = new T.Vector3();
const _vB = new T.Vector3();
const _vDir = new T.Vector3();
const _up = new T.Vector3(0, 1, 0);
const _quat = new T.Quaternion();
const _mat4 = new T.Matrix4();
const _scale = new T.Vector3();

function prepGeo(g, hex, opts) {
  if (g.index) g = g.toNonIndexed();
  if (!g.attributes.normal) g.computeVertexNormals();
  if (g.attributes.uv) g.deleteAttribute("uv");
  if (g.attributes.tangent) g.deleteAttribute("tangent");
  if (opts) {
    if (opts.sx !== undefined || opts.sy !== undefined || opts.sz !== undefined)
      g.scale(opts.sx ?? 1, opts.sy ?? 1, opts.sz ?? 1);
    if (opts.rx) g.rotateX(opts.rx);
    if (opts.rz) g.rotateZ(opts.rz);
    if (opts.ry) g.rotateY(opts.ry);
    if (opts.x || opts.y || opts.z)
      g.translate(opts.x ?? 0, opts.y ?? 0, opts.z ?? 0);
  }
  const count = g.attributes.position.count;
  const cols = new Float32Array(count * 3);
  _tmpCol.set(hex);
  const r = _tmpCol.r,
    gr = _tmpCol.g,
    b = _tmpCol.b;
  for (let i = 0; i < cols.length; i += 3) {
    cols[i] = r;
    cols[i + 1] = gr;
    cols[i + 2] = b;
  }
  g.setAttribute("color", new T.BufferAttribute(cols, 3));
  return g;
}

function makeKit() {
  const parts = [];
  const raw = (g, hex, opts) => {
    parts.push(prepGeo(g, hex, opts));
  };
  const box = (hex, w, h, d, x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0) =>
    raw(new T.BoxGeometry(w, h, d), hex, { x, y, z, rx, ry, rz });
  const cyl = (
    hex,
    rt,
    rb,
    h,
    seg,
    x = 0,
    y = 0,
    z = 0,
    rx = 0,
    ry = 0,
    rz = 0,
  ) =>
    raw(new T.CylinderGeometry(rt, rb, h, seg > 6 ? max(5, Math.round(seg * 0.65)) : seg), hex, { x, y, z, rx, ry, rz });
  const cone = (hex, r, h, seg, x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0) =>
    raw(new T.ConeGeometry(r, h, seg > 6 ? max(4, Math.round(seg * 0.65)) : seg), hex, { x, y, z, rx, ry, rz });
  const sphere = (
    hex,
    r,
    ws,
    hs,
    x = 0,
    y = 0,
    z = 0,
    sx = 1,
    sy = 1,
    sz = 1,
  ) =>
    raw(
      new T.SphereGeometry(
        r,
        ws > 6 ? max(6, Math.round(ws * 0.65)) : ws,
        hs > 5 ? max(4, Math.round(hs * 0.65)) : hs,
      ),
      hex,
      { x, y, z, sx, sy, sz },
    );
  const ico = (hex, r, det, x = 0, y = 0, z = 0, sx = 1, sy = 1, sz = 1) =>
    raw(new T.IcosahedronGeometry(r, r < 3 && det > 0 ? det - 1 : det), hex, { x, y, z, sx, sy, sz });
  const torus = (
    hex,
    r,
    tube,
    rs,
    ts,
    x = 0,
    y = 0,
    z = 0,
    rx = 0,
    ry = 0,
    rz = 0,
    arc = PI * 2,
  ) =>
    raw(
      new T.TorusGeometry(
        r,
        tube,
        rs > 5 ? max(4, Math.round(rs * 0.72)) : rs,
        ts > 10 ? max(8, Math.round(ts * 0.62)) : ts,
        arc,
      ),
      hex,
      {
        x,
        y,
        z,
        rx,
        ry,
        rz,
      },
    );
  const extrude = (
    hex,
    shape,
    depth,
    x = 0,
    y = 0,
    z = 0,
    rx = 0,
    ry = 0,
    rz = 0,
    curve = 6,
  ) =>
    raw(
      new T.ExtrudeGeometry(shape, {
        depth,
        bevelEnabled: false,
        curveSegments: min(curve, 3),
      }),
      hex,
      { x, y, z, rx, ry, rz },
    );
  const beam = (hex, x0, y0, z0, x1, y1, z1, r = 0.08, seg = 5) => {
    _vA.set(x0, y0, z0);
    _vB.set(x1, y1, z1);
    _vDir.subVectors(_vB, _vA);
    const len = _vDir.length();
    if (len < 1e-4) return;
    _vDir.multiplyScalar(1 / len);
    _quat.setFromUnitVectors(_up, _vDir);
    const g = new T.CylinderGeometry(r, r, len, seg);
    _vA.add(_vB).multiplyScalar(0.5);
    _mat4.compose(_vA, _quat, _scale.set(1, 1, 1));
    g.applyMatrix4(_mat4);
    raw(g, hex);
  };
  const build = (bag, material) => {
    if (!parts.length) return null;
    const merged = mergeGeometries(parts, false);
    for (const p of parts) p.dispose();
    parts.length = 0;
    bag.geo(merged);
    const mesh = new T.Mesh(merged, material);
    mesh.matrixAutoUpdate = true;
    return mesh;
  };
  return { raw, box, cyl, cone, sphere, ico, torus, extrude, beam, build };
}

function makeCanvasTex(bag, w, h, drawFn, repeatX = 1, repeatY = 1) {
  const c = document.createElement("canvas");
  c.width = w;
  c.height = h;
  const ctx = c.getContext("2d");
  drawFn(ctx, w, h);
  const tx = new T.CanvasTexture(c);
  tx.colorSpace = T.SRGBColorSpace;
  if (repeatX !== 1 || repeatY !== 1) {
    tx.wrapS = tx.wrapT = T.RepeatWrapping;
    tx.repeat.set(repeatX, repeatY);
  }
  tx.anisotropy = 2;
  return bag.tex(tx);
}

function signPlane(bag, w, h, tex, x, y, z, ry = 0, rx = 0, fog = true) {
  const g = bag.geo(new T.PlaneGeometry(w, h));
  const m = bag.mat(
    new T.MeshBasicMaterial({ map: tex, side: T.DoubleSide, fog }),
  );
  const mesh = new T.Mesh(g, m);
  mesh.position.set(x, y, z);
  mesh.rotation.set(rx, ry, 0);
  return mesh;
}

function makeMaterials(bag) {
  const matte = bag.mat(
    new T.MeshStandardMaterial({
      vertexColors: true,
      roughness: 0.86,
      metalness: 0.04,
    }),
  );
  const satin = bag.mat(
    new T.MeshStandardMaterial({
      vertexColors: true,
      roughness: 0.42,
      metalness: 0.14,
    }),
  );
  const metal = bag.mat(
    new T.MeshStandardMaterial({
      vertexColors: true,
      roughness: 0.28,
      metalness: 0.72,
    }),
  );
  const glass = bag.mat(
    new T.MeshStandardMaterial({
      vertexColors: true,
      roughness: 0.12,
      metalness: 0.82,
    }),
  );
  const glow = bag.mat(
    new T.MeshBasicMaterial({
      vertexColors: true,
    }),
  );
  const glowNoFog = bag.mat(
    new T.MeshBasicMaterial({
      vertexColors: true,
      fog: false,
    }),
  );
  return { matte, satin, metal, glass, glow, glowNoFog };
}

function makeWindowTex(bag, opts) {
  const {
    bg = "#1b2435",
    cols = 8,
    rows = 16,
    litColors = ["#ffe6a3", "#88e9ff", "#ffbc6b"],
    litChance = 0.42,
    seed = 11,
    repeatX = 1,
    repeatY = 1,
    mullion = null,
  } = opts;
  const r = makeRng(seed);
  return makeCanvasTex(
    bag,
    256,
    512,
    (ctx, w, h) => {
      ctx.fillStyle = bg;
      ctx.fillRect(0, 0, w, h);
      const cw = w / cols,
        ch = h / rows;
      for (let ry = 0; ry < rows; ry++) {
        const band = r() > 0.84;
        for (let cx = 0; cx < cols; cx++) {
          const padX = cw * 0.16,
            padY = ch * 0.22;
          if (r() < (band ? 0.8 : litChance)) {
            ctx.fillStyle = litColors[floor(r() * litColors.length)];
            ctx.globalAlpha = 0.65 + r() * 0.35;
          } else {
            ctx.fillStyle = "#0e1522";
            ctx.globalAlpha = 0.85;
          }
          ctx.fillRect(cx * cw + padX, ry * ch + padY, cw - padX * 2, ch - padY * 2);
        }
      }
      ctx.globalAlpha = 1;
      if (mullion) {
        ctx.fillStyle = mullion;
        for (let ry = 0; ry <= rows; ry += 4) ctx.fillRect(0, ry * ch, w, 3);
      }
    },
    repeatX,
    repeatY,
  );
}

// Helper: builds a side-ground pair leaving [-6..6] open for parent road/water.
function addSideGrounds(bag, group, matL, matR, innerX = CLEAR_X, outerX = 260, zStart = 55, zEnd = -440, y = 0) {
  const w = outerX - innerX;
  const len = zStart - zEnd;
  const cz = (zStart + zEnd) * 0.5;
  const g = bag.geo(new T.PlaneGeometry(w, len));
  g.rotateX(-PI / 2);
  const ml = new T.Mesh(g, matL);
  ml.position.set(-(innerX + w * 0.5), y, cz);
  const mr = new T.Mesh(g, matR || matL);
  mr.position.set(innerX + w * 0.5, y, cz);
  group.add(ml, mr);
  return [ml, mr];
}

// Helper: adds a textured flat strip on one side (e.g. parallel runway or sidewalk).
function addFlatStrip(bag, group, xCenter, w, zStart, zEnd, y, mat) {
  const len = zStart - zEnd;
  const g = bag.geo(new T.PlaneGeometry(w, len));
  g.rotateX(-PI / 2);
  const m = new T.Mesh(g, mat);
  m.position.set(xCenter, y, (zStart + zEnd) * 0.5);
  group.add(m);
  return m;
}

// Helper: puts a simple overhead gantry frame spanning left/right beyond |x|=6.
function addGantry(matteKit, glowKit, z, deckY, spanHalf, pillarColor, deckColor, beaconColor) {
  // Twin vertical legs anchored cleanly outside |x| = 6.8
  for (const s of [-1, 1]) {
    const px = s * spanHalf;
    matteKit.box(pillarColor, 0.9, deckY + 1.0, 0.9, px, (deckY + 1.0) * 0.5, z);
    matteKit.box(0x28303b, 1.5, 0.55, 1.5, px, 0.275, z);
    // Angled knee brace up at y >= 10.6 near pillar
    matteKit.beam(pillarColor, px, deckY - 2.4, z, px - s * 2.2, deckY, z, 0.14, 5);
  }
  matteKit.box(deckColor, spanHalf * 2 + 1.2, 0.85, 0.9, 0, deckY + 0.42, z);
  matteKit.box(pillarColor, spanHalf * 2 + 0.8, 0.2, 1.1, 0, deckY + 0.95, z);
  if (beaconColor !== undefined) {
    glowKit.sphere(beaconColor, 0.22, 8, 6, -spanHalf + 1.2, deckY + 1.25, z);
    glowKit.sphere(beaconColor, 0.22, 8, 6, spanHalf - 1.2, deckY + 1.25, z);
  }
}

// ============================================================================
// VARIANT 0: AIRPORT — "Runway 27R Takeoff Race"
// ============================================================================
function buildAirport(bag) {
  const group = new T.Group();
  group.name = "cityride-airport";
  const M = makeMaterials(bag);
  const rng = makeRng(1001);

  const matte = makeKit();
  const satin = makeKit();
  const metal = makeKit();
  const glass = makeKit();
  const glow = makeKit();

  // --- Side ground: concrete apron & infield grass ---
  const tarmacTex = makeCanvasTex(
    bag,
    256,
    256,
    (ctx, w, h) => {
      ctx.fillStyle = "#8a94a1";
      ctx.fillRect(0, 0, w, h);
      ctx.strokeStyle = "rgba(42,50,62,0.3)";
      ctx.lineWidth = 2;
      for (let i = 0; i < w; i += 64) {
        ctx.beginPath();
        ctx.moveTo(i, 0);
        ctx.lineTo(i, h);
        ctx.stroke();
        ctx.beginPath();
        ctx.moveTo(0, i);
        ctx.lineTo(w, i);
        ctx.stroke();
      }
      ctx.fillStyle = "rgba(255,255,255,0.03)";
      for (let i = 0; i < 400; i++)
        ctx.fillRect(rng() * w, rng() * h, 2 + rng() * 3, 2);
    },
    18,
    38,
  );
  const tarmacMat = bag.mat(
    new T.MeshStandardMaterial({ map: tarmacTex, roughness: 0.9, metalness: 0.04 }),
  );
  const grassMat = bag.mat(
    new T.MeshStandardMaterial({ color: 0x5c8b47, roughness: 0.95, metalness: 0.0 }),
  );
  // Left tarmac apron (-6..-46), Right tarmac shoulder (6..48)
  addFlatStrip(bag, group, -26, 40, 55, -420, 0, tarmacMat);
  addFlatStrip(bag, group, 27, 42, 55, -420, 0, tarmacMat);
  // Outer grass infield to horizon
  addFlatStrip(bag, group, -153, 214, 55, -440, -0.02, grassMat);
  addFlatStrip(bag, group, 154, 212, 55, -440, -0.02, grassMat);

  // Parallel Takeoff Runway 27R (x = 18..40, z = 45..-400)
  const rwyTex = makeCanvasTex(
    bag,
    256,
    1024,
    (ctx, w, h) => {
      ctx.fillStyle = "#3a424d";
      ctx.fillRect(0, 0, w, h);
      // Edge stripes
      ctx.fillStyle = "#f2f5f8";
      ctx.fillRect(10, 0, 8, h);
      ctx.fillRect(w - 18, 0, 8, h);
      // Tire skid marks near center
      ctx.fillStyle = "rgba(18,22,28,0.34)";
      ctx.fillRect(w * 0.34, 0, w * 0.1, h);
      ctx.fillRect(w * 0.56, 0, w * 0.1, h);
      // Dashed centerline
      ctx.fillStyle = "#f7fbff";
      for (let y = 30; y < h; y += 96) ctx.fillRect(w * 0.5 - 5, y, 10, 52);
    },
    1,
    5,
  );
  const rwyMat = bag.mat(
    new T.MeshStandardMaterial({ map: rwyTex, roughness: 0.85, metalness: 0.05 }),
  );
  addFlatStrip(bag, group, 29, 22, 45, -400, 0.025, rwyMat);

  // Threshold stencil "27R" + piano keys near z = -12
  const threshTex = makeCanvasTex(bag, 256, 256, (ctx, w, h) => {
    ctx.clearRect(0, 0, w, h);
    ctx.fillStyle = "#f4f7fb";
    for (let i = 0; i < 6; i++) {
      if (i === 3) continue;
      ctx.fillRect(22 + i * 36, 150, 18, 90);
    }
    ctx.font = "900 84px sans-serif";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText("27R", w * 0.5, 82);
  });
  const threshMat = bag.mat(
    new T.MeshBasicMaterial({ map: threshTex, transparent: true }),
  );
  const thresh = new T.Mesh(bag.geo(new T.PlaneGeometry(18, 18)), threshMat);
  thresh.rotation.x = -PI / 2;
  thresh.position.set(29, 0.04, -14);
  group.add(thresh);

  // Taxiway yellow stripes beside our lane
  for (const s of [-1, 1]) {
    matte.box(0xf5c42e, 0.28, 0.03, 270, s * 6.32, 0.015, -100);
    // Red-white shoulder blocks along apron edge
    for (let z = 10; z >= -220; z -= 8) {
      matte.box(
        ((z / -8) & 1) === 0 ? 0xe03e32 : 0xf2f4f7,
        0.55,
        0.16,
        3.6,
        s * 6.85,
        0.08,
        z,
      );
    }
  }
  // Yellow service lane edge line on left
  matte.box(0xf5c42e, 0.22, 0.03, 240, -14.8, 0.015, -105);

  // --- Sweeping Curved Passenger Terminal (Left: z = -14..-116, x = -28..-54) ---
  matte.box(0xdcd4c7, 22, 9.5, 98, -42, 4.75, -64); // main concourse
  glass.box(0x286f8c, 1.2, 7.0, 94, -30.8, 4.4, -64); // curtain glass front
  // Mullion ribs along terminal glass
  for (let z = -18; z >= -110; z -= 6.5) {
    metal.box(0xcfd8e2, 0.55, 7.8, 0.45, -30.3, 4.4, z);
  }
  // Warm interior glow strip behind lower terminal windows
  glow.box(0xffe19c, 0.2, 1.6, 92, -31.5, 2.2, -64);
  glow.box(0xffe7b0, 0.2, 1.2, 92, -31.5, 6.2, -64);
  // Iconic cantilevered swoop roof
  for (let i = 0; i < 6; i++) {
    const zc = -22 - i * 16.5;
    satin.box(0xf4f7fb, 30, 1.15, 16.2, -39, 10.6 + sin(i * 0.55) * 1.1, zc, 0, 0, -0.14);
    metal.box(0xd9dde2, 24, 0.45, 0.9, -35, 9.9, zc, 0, 0, -0.14);
  }
  // Terminal signage fascia
  const termSignTex = makeCanvasTex(bag, 512, 64, (ctx, w, h) => {
    ctx.fillStyle = "#10325d";
    ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = "#f7c62b";
    ctx.fillRect(0, 0, w, 6);
    ctx.fillRect(0, h - 6, w, 6);
    ctx.fillStyle = "#ffffff";
    ctx.font = "900 32px sans-serif";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText("TERMINAL 1  ·  DEPARTURES  ↗", w * 0.5, h * 0.5);
  });
  group.add(signPlane(bag, 26, 2.8, termSignTex, -29.8, 8.9, -64, PI / 2));

  // 3 Articulated Jet Bridges
  for (const jz of [-36, -68, -96]) {
    satin.box(0xe9eef4, 10.5, 2.6, 2.8, -25.5, 4.6, jz, 0, 0.14, 0);
    matte.box(0x28323e, 1.2, 3.8, 1.2, -23.5, 1.9, jz);
    matte.box(0x3a434f, 0.9, 2.8, 2.9, -20.2, 4.6, jz - 0.5);
  }

  // Parked regional jet at Gate 2 (-20..-14, z = -68) — angled away from lane!
  {
    const px = -22, pz = -68;
    const fus = new T.CylinderGeometry(1.55, 1.55, 18, 12);
    fus.rotateX(PI / 2);
    satin.raw(fus, 0xf6f8fc, { x: px, y: 3.1, z: pz, ry: 0.45 });
    satin.sphere(0x1452b5, 1.55, 10, 8, px + 3.9, 3.1, pz + 8.0, 1, 1, 1.8);
    // Tail fin
    matte.box(0x1452b5, 0.35, 4.8, 3.8, px - 3.6, 5.4, pz - 7.8, 0.25, 0.45, 0);
    matte.box(0xff6b35, 0.38, 1.6, 2.5, px - 3.8, 6.9, pz - 8.4, 0.25, 0.45, 0);
    // Wings
    metal.box(0xd9e0e8, 16, 0.28, 3.2, px, 2.6, pz - 0.5, 0, 0.45, 0);
    glow.sphere(0xff3333, 0.2, 6, 4, px - 7.3, 2.6, pz + 2.8);
  }

  // --- Iconic 36 m Air Traffic Control Tower (x = -26, z = -134) ---
  {
    const tx = -26, tz = -134;
    matte.cyl(0xdcd4c7, 2.5, 4.2, 26, 12, tx, 13, tz);
    // Decorative vertical flutes
    for (let a = 0; a < 6; a++) {
      const ang = (a / 6) * PI * 2;
      matte.box(
        0xc7bfb2,
        0.55,
        24,
        0.55,
        tx + cos(ang) * 3.1,
        12.5,
        tz + sin(ang) * 3.1,
        0,
        -ang,
        0,
      );
    }
    // Base collar & catwalk
    matte.cyl(0x8d99a6, 5.6, 4.8, 2.2, 12, tx, 26.2, tz);
    metal.torus(0x525d69, 5.75, 0.16, 6, 18, tx, 27.6, tz, PI / 2);
    // Outward-canted control cab glass
    glass.cyl(0x2da1bf, 6.3, 4.6, 4.4, 12, tx, 29.8, tz);
    glow.cyl(0xffe198, 4.2, 3.8, 2.0, 10, tx, 29.4, tz);
    // Roof crown
    satin.cyl(0xf2f6fa, 4.9, 6.6, 1.5, 12, tx, 32.7, tz);
    metal.cyl(0x707b87, 0.25, 0.4, 6.5, 8, tx, 36.4, tz);
    // Base service building
    matte.box(0xd5ccc0, 14, 6, 12, tx - 4, 3, tz);
    glass.box(0x2a6c86, 12, 2.6, 0.4, tx - 4, 3.6, tz + 6.1);
  }
  // Rotating ATC Radar Dish
  const radarPivot = new T.Group();
  radarPivot.position.set(-26, 35.8, -134);
  {
    const rk = makeKit();
    rk.box(0xf4f7fb, 6.2, 1.3, 0.35, 0, 0, 0);
    rk.box(0xe04f2c, 6.2, 0.3, 0.42, 0, 0.5, 0);
    rk.box(0xe04f2c, 6.2, 0.3, 0.42, 0, -0.5, 0);
    rk.cyl(0x5b6570, 0.35, 0.35, 2.1, 8, 0, -1.0, 0);
    const rm = rk.build(bag, M.satin);
    if (rm) radarPivot.add(rm);
  }
  group.add(radarPivot);

  // Obstruction beacons on tower (blinking in update)
  const towerBeacons = [];
  for (const bx of [-26]) {
    const bm = new T.Mesh(
      bag.geo(new T.SphereGeometry(0.45, 8, 6)),
      bag.mat(new T.MeshBasicMaterial({ color: 0xff2b2b, fog: false })),
    );
    bm.position.set(bx, 39.8, -134);
    group.add(bm);
    towerBeacons.push(bm);
  }

  // --- Cargo Hangar & Golf-ball Radome (x = -36, z = -175) ---
  {
    const hx = -36, hz = -176;
    matte.box(0xc9d0d8, 22, 10, 32, hx, 5, hz);
    const arch = new T.CylinderGeometry(11.1, 11.1, 32.2, 16, 1, false, 0, PI);
    arch.rotateZ(PI / 2);
    arch.rotateY(PI / 2);
    satin.raw(arch, 0xeef3f8, { x: hx, y: 10, z: hz });
    // Glowing open hangar bay
    glow.box(0xffdca0, 0.4, 8.2, 20, hx + 11.1, 4.1, hz);
    // White geodesic radome nearby
    matte.cyl(0x56606d, 0.6, 0.8, 9, 8, -22, 4.5, -196);
    satin.ico(0xf7faff, 4.8, 2, -22, 12.2, -196);
  }

  // --- Right-side Fire Station & Fuel Tanks (x = 58, z = -54..-150) ---
  {
    matte.box(0xc8372e, 14, 7.2, 28, 56, 3.6, -54);
    satin.box(0xf4f7fb, 14.6, 1.0, 29, 56, 7.4, -54);
    matte.box(0x28323e, 0.4, 5.0, 5.5, 48.9, 2.5, -46);
    matte.box(0x28323e, 0.4, 5.0, 5.5, 48.9, 2.5, -54);
    matte.box(0x28323e, 0.4, 5.0, 5.5, 48.9, 2.5, -62);
    // Fuel tanks
    for (const fz of [-104, -122, -140]) {
      satin.cyl(0xf2f5f8, 5.4, 5.4, 9.5, 16, 56, 4.75, fz);
      satin.cyl(0xd9dee6, 5.6, 5.6, 0.6, 16, 56, 9.5, fz);
      matte.box(0xdd3333, 11.2, 0.45, 0.45, 56, 5.5, fz);
    }
    // Hangar block far right ahead
    matte.box(0xbcc4ce, 24, 12, 40, 62, 6, -186);
    satin.box(0x1452b5, 24.4, 2.4, 40.4, 62, 11.2, -186);
  }

  // Distant rolling perimeter hills to horizon
  for (let i = 0; i < 24; i++) {
    const side = i < 12 ? (i % 2 === 0 ? -1 : 1) : 0;
    const hx = side ? side * (115 + rng() * 90) : -140 + rng() * 280;
    const hz = side ? 20 - rng() * 340 : -295 - rng() * 95;
    const hr = 24 + rng() * 44;
    const hh = 10 + rng() * 26;
    matte.ico(
      rng() > 0.5 ? 0x628b5b : 0x51784e,
      1,
      1,
      hx,
      -4,
      hz,
      hr,
      hh,
      hr * 0.8,
    );
  }

  // Distance remaining aviation markers along left edge
  for (const [mz, label] of [
    [-46, "1"],
    [-98, "2"],
    [-152, "3"],
  ]) {
    matte.box(0x1e252e, 0.45, 1.9, 1.9, -9.2, 0.95, mz);
    matte.cyl(0x525c68, 0.08, 0.08, 0.9, 6, -9.2, 0.45, mz);
    const mt = makeCanvasTex(bag, 128, 128, (ctx, w, h) => {
      ctx.fillStyle = "#14191f";
      ctx.fillRect(0, 0, w, h);
      ctx.strokeStyle = "#f7c62b";
      ctx.lineWidth = 8;
      ctx.strokeRect(6, 6, w - 12, h - 12);
      ctx.fillStyle = "#ffffff";
      ctx.font = "900 80px sans-serif";
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText(label, w * 0.5, h * 0.54);
    });
    group.add(signPlane(bag, 1.75, 1.75, mt, -8.94, 1.15, mz, PI / 2));
  }

  // Overhead Departure Gantries (height 14.2m — strictly above 12m headroom!)
  const signGantryTex = makeCanvasTex(bag, 512, 96, (ctx, w, h) => {
    ctx.fillStyle = "#0e5a36";
    ctx.fillRect(0, 0, w, h);
    ctx.strokeStyle = "#f7c62b";
    ctx.lineWidth = 6;
    ctx.strokeRect(4, 4, w - 8, h - 8);
    ctx.fillStyle = "#f7c62b";
    ctx.font = "900 42px sans-serif";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText("RUNWAY 27R  ·  TAKEOFF  ↗", w * 0.5, h * 0.52);
  });
  for (const gz of [-24, -158]) {
    addGantry(metal, glow, gz, 14.0, 9.8, 0x8e99a6, 0x103a2a, 0xffb324);
    group.add(signPlane(bag, 13.5, 2.3, signGantryTex, 0, 14.45, gz + 0.52));
  }

  // Approach light masts framing far end of parallel runway (x = 18..40, safe!)
  for (const az of [-205, -225, -245]) {
    metal.box(0x8893a0, 22, 0.4, 0.4, 29, 4.8, az);
    for (const ax of [20, 24.5, 29, 33.5, 38]) {
      metal.cyl(0x6e7884, 0.12, 0.16, 4.8, 6, ax, 2.4, az);
      glow.sphere(0xffefaa, 0.34, 6, 4, ax, 5.2, az);
    }
  }

  // Fluttering orange/white windsocks
  const windsocks = [];
  for (const [wx, wz] of [
    [-10.8, -32],
    [-10.8, -118],
    [13.4, -76],
    [13.4, -172],
  ]) {
    metal.cyl(0xf2f4f7, 0.08, 0.12, 5.2, 6, wx, 2.6, wz);
    const sock = new T.Group();
    sock.position.set(wx, 5.1, wz);
    const sk = makeKit();
    for (let s = 0; s < 4; s++) {
      sk.cyl(
        s % 2 === 0 ? 0xff5a1f : 0xf7faff,
        0.38 - s * 0.06,
        0.44 - s * 0.06,
        0.68,
        8,
        0.35 + s * 0.65,
        0,
        0,
        0,
        0,
        PI / 2,
      );
    }
    const sm = sk.build(bag, M.matte);
    if (sm) sock.add(sm);
    group.add(sock);
    windsocks.push({ sock, phase: wx * 0.2 + wz * 0.1 });
  }

  // Instanced blue/white edge lights along our lane (x = ±6.35)
  const edgeCount = 46;
  const edgeGeo = bag.geo(new T.SphereGeometry(0.16, 6, 4));
  const edgeMat = bag.mat(new T.MeshBasicMaterial({ color: 0xffffff, fog: true }));
  const edgeInst = new T.InstancedMesh(edgeGeo, edgeMat, edgeCount);
  const _col = new T.Color();
  const _obj = new T.Object3D();
  for (let i = 0; i < edgeCount; i++) {
    const s = i % 2 === 0 ? -1 : 1;
    const z = 14 - floor(i / 2) * 10.5;
    _obj.position.set(s * 6.32, 0.28, z);
    _obj.scale.set(1, 1, 1);
    _obj.updateMatrix();
    edgeInst.setMatrixAt(i, _obj.matrix);
    _col.set(i % 6 < 2 ? 0x3bc8ff : 0xffe8a3);
    edgeInst.setColorAt(i, _col);
    matte.cyl(0x3a434e, 0.07, 0.09, 0.26, 5, s * 6.32, 0.13, z);
  }
  edgeInst.instanceMatrix.needsUpdate = true;
  if (edgeInst.instanceColor) edgeInst.instanceColor.needsUpdate = true;
  group.add(edgeInst);

  // Chasing sequential runway edge strobes ("rabbit lights") along x = 17.4
  const rabbitCount = 16;
  const rabbitGeo = bag.geo(new T.SphereGeometry(0.32, 7, 5));
  const rabbitMat = bag.mat(
    new T.MeshBasicMaterial({ color: 0xffffff, fog: false }),
  );
  const rabbitInst = new T.InstancedMesh(rabbitGeo, rabbitMat, rabbitCount);
  for (let i = 0; i < rabbitCount; i++) {
    _obj.position.set(17.4, 0.48, -12 - i * 14);
    _obj.updateMatrix();
    rabbitInst.setMatrixAt(i, _obj.matrix);
    rabbitInst.setColorAt(i, _col.set(0x70c6ff));
  }
  rabbitInst.instanceMatrix.needsUpdate = true;
  group.add(rabbitInst);

  // --- Ambient moving luggage tug trains on left service lane (x = -12.6) ---
  function makeTug(color) {
    const g = new T.Group();
    const k = makeKit();
    k.box(color, 1.5, 0.9, 2.5, 0, 0.65, 0);
    k.box(0xf4f7fb, 1.35, 0.9, 1.3, 0, 1.45, 0.2);
    k.box(0x28323c, 0.35, 0.45, 0.35, -0.5, 0.3, 0.9, 0, 0, PI / 2);
    k.box(0x28323c, 0.35, 0.45, 0.35, 0.5, 0.3, 0.9, 0, 0, PI / 2);
    // Towed baggage carts
    for (let c = 1; c <= 2; c++) {
      const cz = c * 3.1;
      k.box(0x7e8a96, 1.6, 0.35, 2.4, 0, 0.45, cz);
      k.box(0xe24a3b, 0.7, 0.55, 0.7, -0.3, 0.9, cz - 0.4);
      k.box(0x2266b8, 0.65, 0.5, 0.85, 0.35, 0.88, cz + 0.35);
      k.box(0xf5c42e, 0.55, 0.42, 0.6, 0, 1.35, cz - 0.2);
    }
    const m = k.build(bag, M.satin);
    if (m) g.add(m);
    const beacon = new T.Mesh(
      bag.geo(new T.SphereGeometry(0.18, 6, 4)),
      bag.mat(new T.MeshBasicMaterial({ color: 0xffb324, fog: false })),
    );
    beacon.position.set(0, 2.1, 0.2);
    g.add(beacon);
    return g;
  }
  const tugA = makeTug(0xf5b81d);
  const tugB = makeTug(0xe9edf2);
  tugA.position.set(-12.6, 0, -40);
  tugB.position.set(-12.6, 0, -145);
  group.add(tugA, tugB);

  // --- Distant cruising high-altitude plane + contrail ---
  const highPlane = new T.Group();
  {
    const hk = makeKit();
    hk.cyl(0xf8fbff, 0.65, 0.65, 8.5, 8, 0, 0, 0, PI / 2);
    hk.box(0xe8eef6, 11, 0.16, 1.8, 0, 0, 0.3);
    hk.box(0x1452b5, 0.2, 2.2, 1.6, 0, 1.1, 3.6);
    const hm = hk.build(bag, M.satin);
    if (hm) highPlane.add(hm);
    const trail = new T.Mesh(
      bag.geo(new T.PlaneGeometry(0.75, 42)),
      bag.mat(
        new T.MeshBasicMaterial({
          color: 0xffffff,
          transparent: true,
          opacity: 0.45,
          side: T.DoubleSide,
          depthWrite: false,
        }),
      ),
    );
    trail.rotation.x = -PI / 2;
    trail.position.set(0, 0, 25);
    highPlane.add(trail);
  }
  highPlane.position.set(-60, 62, -165);
  highPlane.rotation.y = -PI / 2.2;
  group.add(highPlane);

  // --- HERO EVENT: 4-Engine Widebody Jumbo Jet Racing & Taking Off ---
  const jet = new T.Group();
  jet.name = "hero-jumbo-jet";
  const jetGear = new T.Group();
  const contrails = [];
  {
    const jk = makeKit();
    const jg = makeKit();
    // Main fuselage (32m long, forward -Z)
    jk.cyl(0xf5f8fc, 2.75, 2.75, 22, 16, 0, 3.9, 0, PI / 2);
    // Iconic widebody 747 upper deck hump
    jk.sphere(0xf5f8fc, 2.45, 14, 10, 0, 4.75, -7.2, 0.92, 0.82, 2.45);
    // Nose cone & tail cone
    jk.sphere(0xf5f8fc, 2.75, 14, 10, 0, 3.9, -11.0, 0.98, 0.95, 2.25);
    jk.cyl(0xf5f8fc, 0.85, 2.75, 9.2, 14, 0, 4.2, 15.6, PI / 2);
    // Bold cobalt airline stripe + coral cheatline
    jk.cyl(0x1452b5, 2.8, 2.8, 22.1, 14, 0, 3.7, 0, PI / 2);
    jk.cyl(0xf5f8fc, 2.82, 2.82, 22.2, 14, 0, 4.5, 0, PI / 2);
    jk.box(0xff6b35, 5.65, 0.42, 22.5, 0, 3.7, 0);
    // Cockpit windows
    jk.box(0x102235, 2.2, 0.72, 1.8, 0, 5.95, -11.1, 0.35, 0, 0);
    // Tall swept vertical tail fin
    const finShape = new T.Shape();
    finShape.moveTo(0, 0);
    finShape.lineTo(5.8, 0);
    finShape.lineTo(8.8, 8.6);
    finShape.lineTo(5.0, 8.6);
    finShape.closePath();
    jk.extrude(0x1452b5, finShape, 0.55, -0.275, 4.9, 12.2, 0, -PI / 2, 0);
    // Coral chevron stripe on fin
    jk.box(0xff6b35, 0.62, 2.0, 4.2, 0, 10.6, 17.5, 0.35, 0, 0);
    // Horizontal stabilizers
    for (const s of [-1, 1]) {
      jk.box(0xdfe6ee, 7.2, 0.35, 3.4, s * 3.8, 4.3, 17.0, 0, s * -0.42, s * 0.08);
    }
    // Swept main wings (30m span) + upturned winglets
    for (const s of [-1, 1]) {
      jk.box(0xe6ecf2, 14.5, 0.52, 5.2, s * 7.6, 2.8, 1.6, 0, s * -0.34, s * 0.09);
      jk.box(0x1452b5, 0.34, 2.6, 2.0, s * 14.8, 4.4, 4.2, 0.25, s * -0.34, s * 0.14);
      // Wingtip nav light
      jg.sphere(s < 0 ? 0xff2b2b : 0x26ff6b, 0.32, 6, 4, s * 15.0, 5.4, 4.3);
      // Twin underwing turbofan engines per side
      for (const [ex, ez, scale] of [
        [5.6, -1.6, 1.0],
        [10.2, 0.8, 0.9],
      ]) {
        jk.box(0xbcc6d1, 0.48, 1.2, 2.2, s * ex, 2.2, ez);
        jk.cyl(0xf2f5f9, 1.08 * scale, 1.0 * scale, 3.8, 12, s * ex, 1.4, ez, PI / 2);
        jk.cyl(0x1a2430, 0.86 * scale, 0.86 * scale, 3.9, 10, s * ex, 1.4, ez, PI / 2);
        // Subtle warm jet exhaust core
        jg.sphere(0xffb55a, 0.62 * scale, 8, 6, s * ex, 1.4, ez + 2.0, 1, 1, 1.6);
      }
    }
    // Bright nose landing light beam
    jg.sphere(0xfffbe0, 0.45, 8, 6, 0, 2.35, -14.8);
    // Landing gear bogies (folded cleanly on lift-off)
    const gk = makeKit();
    gk.cyl(0x555e6a, 0.22, 0.22, 2.2, 6, 0, 1.1, -11.5);
    gk.box(0x1c2128, 0.95, 0.85, 0.85, 0, 0.42, -11.5);
    for (const s of [-1, 1]) {
      gk.cyl(0x555e6a, 0.26, 0.26, 2.2, 6, s * 3.1, 1.1, 2.0);
      gk.box(0x1c2128, 1.35, 1.0, 1.9, s * 3.1, 0.5, 2.0);
    }
    const jm = jk.build(bag, M.satin);
    const jgm = jg.build(bag, M.glowNoFog);
    const gm = gk.build(bag, M.metal);
    if (jm) jet.add(jm);
    if (jgm) jet.add(jgm);
    if (gm) jetGear.add(gm);
    jet.add(jetGear);

    // Wingtip contrail ribbons (fade in as jet climbs!)
    const trailGeo = bag.geo(new T.PlaneGeometry(0.9, 28));
    for (const s of [-1, 1]) {
      const tm = bag.mat(
        new T.MeshBasicMaterial({
          color: 0xfff5e0,
          transparent: true,
          opacity: 0,
          side: T.DoubleSide,
          depthWrite: false,
        }),
      );
      const tmesh = new T.Mesh(trailGeo, tm);
      tmesh.rotation.x = -PI / 2;
      tmesh.position.set(s * 14.9, 5.2, 18.2);
      jet.add(tmesh);
      contrails.push(tmesh);
    }
  }
  jet.position.set(29, 0, 10);
  group.add(jet);

  // Tire-smoke puffs bursting at rotation!
  const smokePuffs = [];
  const smokeGeo = bag.geo(new T.IcosahedronGeometry(1, 0));
  for (let i = 0; i < 8; i++) {
    const sm = bag.mat(
      new T.MeshBasicMaterial({
        color: 0xf4f7fb,
        transparent: true,
        opacity: 0,
        depthWrite: false,
      }),
    );
    const m = new T.Mesh(smokeGeo, sm);
    m.position.set(29 + (i % 2 === 0 ? -3.1 : 3.1), 0.7, -86 - i * 4.5);
    group.add(m);
    smokePuffs.push(m);
  }

  // Merge static batches
  for (const [kit, mat] of [
    [matte, M.matte],
    [satin, M.satin],
    [metal, M.metal],
    [glass, M.glass],
    [glow, M.glow],
  ]) {
    const mesh = kit.build(bag, mat);
    if (mesh) group.add(mesh);
  }

  function update(d, t) {
    // Rotating ATC radar dish
    radarPivot.rotation.y = t * 1.15;
    // Blinking obstruction beacon
    const blink = sin(t * 4.2) > 0.25 ? 1 : 0.15;
    for (const b of towerBeacons) b.scale.setScalar(0.75 + blink * 0.45);
    // Windsocks ripple gently in crosswind
    for (const w of windsocks) {
      w.sock.rotation.y = 0.25 + sin(t * 1.9 + w.phase) * 0.18;
      w.sock.rotation.z = -0.14 + sin(t * 4.5 + w.phase) * 0.08;
    }
    // Tug trains cruising along service road
    tugA.position.z = -((t * 7.2 + 25) % 210) + 12;
    tugB.position.z = -((t * 6.5 + 135) % 210) + 12;
    // High-altitude jet cruising
    const hp = ((t * 12) % 340) - 170;
    highPlane.position.set(hp, 62, -172 - hp * 0.12);
    // Chasing rabbit strobe lights forward along parallel runway
    const head = (t * 18) % rabbitCount;
    for (let i = 0; i < rabbitCount; i++) {
      let dist = i - head;
      if (dist < 0) dist += rabbitCount;
      const hot = dist < 1.3 ? 1 : 0;
      _col.setHex(hot ? 0xffffff : 0x2c6db5);
      rabbitInst.setColorAt(i, _col);
    }
    if (rabbitInst.instanceColor) rabbitInst.instanceColor.needsUpdate = true;

    // Choreographed Jumbo Jet Takeoff Race (d: -180..230)
    // Neck-and-neck from d = 10..95, rotates at d = 95, climbs & banks high overhead!
    const u = smooth(-40, 220, d);
    const rot = smooth(88, 138, d);
    const climb = smooth(94, 210, d);
    const bankAcross = smooth(135, 225, d);

    // Parallel runway x=29, then gracefully banks left high above y=18..46m
    const jetX = lerp(29, -12, bankAcross * bankAcross);
    const jetY = climb * climb * 44;
    // Keep it framed slightly ahead of the rider during the race
    const jetZ = lerp(8, -222, u) - 6 * (1 - rot);
    jet.position.set(jetX, jetY, jetZ);
    jet.rotation.x = lerp(0, 0.24, rot) + 0.04 * bankAcross; // pitch nose up!
    jet.rotation.z = lerp(0, 0.26, bankAcross); // graceful bank left
    jet.rotation.y = lerp(0, 0.14, bankAcross);

    // Tuck landing gear once airborne
    const retract = smooth(112, 138, d);
    jetGear.scale.set(1, 1 - retract * 0.96, 1 - retract * 0.5);
    jetGear.position.y = retract * 1.4;
    jetGear.visible = retract < 0.98;

    // Contrails blossom during climb-out
    for (const cm of contrails) cm.material.opacity = climb * 0.55;

    // Tire smoke burst on rotation
    const sp = smooth(88, 128, d);
    for (let i = 0; i < smokePuffs.length; i++) {
      const m = smokePuffs[i];
      const localP = clamp(sp * 1.4 - i * 0.12, 0, 1);
      m.material.opacity = sin(localP * PI) * 0.48;
      const sc = 0.8 + localP * 3.8;
      m.scale.set(sc, sc * 0.55, sc);
      m.position.y = 0.5 + localP * 2.2;
    }
  }

  return {
    group,
    update,
    reset() {
      update(0, 0);
    },
    dispose() {
      bag.dispose();
    },
  };
}

// ============================================================================
// VARIANT 1: SKYSCRAPER CONSTRUCTION — "Apex Tower Rise"
// ============================================================================
function buildConstruction(bag) {
  const group = new T.Group();
  group.name = "cityride-construction";
  const M = makeMaterials(bag);
  const rng = makeRng(2002);

  const matte = makeKit();
  const satin = makeKit();
  const metal = makeKit();
  const glass = makeKit();
  const glow = makeKit();

  // --- Side ground: poured concrete site deck to horizon ---
  const deckTex = makeCanvasTex(
    bag,
    256,
    256,
    (ctx, w, h) => {
      ctx.fillStyle = "#8a8f96";
      ctx.fillRect(0, 0, w, h);
      ctx.strokeStyle = "rgba(38,42,48,0.28)";
      ctx.lineWidth = 2;
      for (let i = 0; i < w; i += 64) {
        ctx.strokeRect(i, 0, 64, h);
        ctx.strokeRect(0, i, w, 64);
      }
      ctx.fillStyle = "rgba(255,255,255,0.035)";
      for (let i = 0; i < 400; i++)
        ctx.fillRect(rng() * w, rng() * h, 3, 2);
    },
    18,
    38,
  );
  const deckMat = bag.mat(
    new T.MeshStandardMaterial({ map: deckTex, roughness: 0.92, metalness: 0.05 }),
  );
  addSideGrounds(bag, group, deckMat, deckMat, CLEAR_X, 260, 55, -440, 0);

  // Yellow-black hazard jersey barriers & orange cones lining both edges
  for (let z = 12; z >= -220; z -= 6.0) {
    for (const s of [-1, 1]) {
      const bx = s * 6.55;
      matte.box(0xb5bac0, 0.72, 1.05, 4.4, bx, 0.525, z);
      matte.box(
        ((z / -6) & 1) === 0 ? 0xf5a418 : 0x22262b,
        0.78,
        0.34,
        4.1,
        bx,
        0.92,
        z,
      );
      if ((floor(abs(z)) % 18) === 0) {
        matte.cone(0xf26419, 0.28, 0.78, 8, s * 7.7, 0.39, z + 2.2);
        satin.box(0xf4f7fb, 0.34, 0.14, 0.34, s * 7.7, 0.44, z + 2.2);
      }
    }
  }

  // Stacked shipping-container site offices (Left: z = -18..-42, x = -12.5)
  for (let lvl = 0; lvl < 2; lvl++) {
    satin.box(lvl === 0 ? 0x2462a6 : 0xeef3f8, 3.8, 3.0, 12.5, -13.2, 1.5 + lvl * 3.0, -28);
    glow.box(0xffe198, 0.12, 1.2, 2.1, -11.25, 1.7 + lvl * 3.0, -24.5);
    glow.box(0xffe198, 0.12, 1.2, 2.1, -11.25, 1.7 + lvl * 3.0, -31.5);
  }
  // Stacked rebar bundles & cinder-block pallets
  for (const [px, pz] of [
    [-9.8, -56],
    [10.2, -38],
    [10.0, -108],
    [-9.6, -138],
  ]) {
    matte.box(0xc78f4f, 2.2, 0.24, 2.2, px, 0.12, pz);
    matte.box(0x9ca2a8, 1.9, 1.4, 1.9, px, 0.94, pz);
    metal.box(0x9f3926, 0.4, 0.35, 7.5, px + (px < 0 ? -1.4 : 1.4), 0.22, pz + 3.5);
  }

  // --- Hero Half-Built Skyscraper A (Left: x = -20..-42, z = -18..-122) ---
  {
    const tx = -30, tz = -72;
    const floors = 12, fh = 4.0;
    // Lower 4 floors clad in reflective teal glass curtain wall
    const glassTex = makeWindowTex(bag, {
      bg: "#1d5870",
      cols: 6,
      rows: 4,
      litColors: ["#9ce8ff", "#fff0be"],
      litChance: 0.4,
      seed: 201,
      mullion: "#8bb2c2",
    });
    const cladMat = bag.mat(
      new T.MeshStandardMaterial({
        map: glassTex,
        roughness: 0.18,
        metalness: 0.65,
      }),
    );
    const clad = new T.Mesh(bag.geo(new T.BoxGeometry(20, 16, 44)), cladMat);
    clad.position.set(tx, 8, tz);
    group.add(clad);

    // Exposed concrete core rising 56m
    matte.box(0x8e939a, 9, 56, 16, tx - 1, 28, tz);
    // Open steel-beam floor slabs & columns rising up
    for (let f = 4; f < floors; f++) {
      const fy = f * fh;
      matte.box(0xa6abb2, 20.5, 0.55, 44, tx, fy, tz);
      // Blue protective safety netting wrapping middle construction stories
      if (f >= 5 && f <= 8) {
        satin.box(0x1b87d6, 0.22, fh - 0.6, 44.2, tx + 10.2, fy + fh * 0.5, tz);
        satin.box(0x1b87d6, 20.4, fh - 0.6, 0.22, tx, fy + fh * 0.5, tz + 22.1);
      }
      // Red-oxide perimeter steel columns
      for (let cz = -20; cz <= 20; cz += 10) {
        metal.box(0x9f3926, 0.55, fh, 0.55, tx + 9.8, fy + fh * 0.5, tz + cz);
      }
    }
    // Exposed steel rebar crowning the top
    for (let cx = -8; cx <= 8; cx += 4) {
      metal.cyl(0x9f3926, 0.14, 0.14, 5.2, 5, tx + cx, floors * fh + 2.4, tz + 18);
      metal.cyl(0x9f3926, 0.14, 0.14, 5.2, 5, tx + cx, floors * fh + 2.4, tz - 18);
    }
    // Construction hoist track on inner facade
    metal.box(0x525a64, 0.65, 44, 0.65, -18.8, 22, -62);
    metal.box(0x525a64, 0.65, 44, 0.65, -18.8, 22, -59.5);
  }

  // --- Hero Half-Built Skyscraper B (Right: x = 20..42, z = -42..-166) ---
  {
    const tx = 31, tz = -108;
    const floors = 14, fh = 4.2;
    matte.box(0x888d94, 10, 62, 18, tx + 1, 31, tz);
    for (let f = 0; f < floors; f++) {
      const fy = f * fh;
      matte.box(0xa4a9b0, 21, 0.55, 52, tx, fy, tz);
      for (let cz = -24; cz <= 24; cz += 12) {
        metal.box(0x9f3926, 0.58, fh, 0.58, tx - 10.1, fy + fh * 0.5, tz + cz);
        // Dramatic X-bracing diagonals on front side
        if (f % 2 === 0 && cz < 24) {
          metal.beam(0x9f3926, tx - 10.1, fy, tz + cz, tx - 10.1, fy + fh, tz + cz + 12, 0.16, 4);
          metal.beam(0x9f3926, tx - 10.1, fy + fh, tz + cz, tx - 10.1, fy, tz + cz + 12, 0.16, 4);
        }
      }
      // Work floodlights glowing inside open decks
      if (f === 3 || f === 6 || f === 9) {
        glow.box(0xfff1be, 0.25, 0.6, 12, tx - 9.4, fy + 2.8, tz);
      }
    }
    // Bright orange safety wrap band on floors 7-8
    satin.box(0xea5d1c, 0.25, 8.2, 52.4, tx - 10.4, 33.6, tz);
  }

  // --- Surrounding City Skyline to Horizon ---
  const skyTex = makeWindowTex(bag, {
    bg: "#263142",
    cols: 6,
    rows: 16,
    litColors: ["#ffe29e", "#9ce2ff", "#ffffff"],
    litChance: 0.34,
    seed: 205,
  });
  const skyTexMat = bag.mat(
    new T.MeshStandardMaterial({
      map: skyTex,
      roughness: 0.45,
      metalness: 0.38,
    }),
  );
  const skylinePositions = [];
  for (let i = 0; i < 42; i++) {
    let bx, bz, bw, bd, bh;
    if (i < 26) {
      const s = i % 2 === 0 ? -1 : 1;
      bx = s * (58 + rng() * 105);
      bz = 25 - rng() * 340;
      bw = 18 + rng() * 24;
      bd = 18 + rng() * 26;
      bh = 36 + rng() * 88;
    } else {
      bx = -135 + rng() * 270;
      bz = -235 - rng() * 120;
      bw = 22 + rng() * 28;
      bd = 20 + rng() * 26;
      bh = 42 + rng() * 96;
    }
    skylinePositions.push([bx, bz, bw, bd, bh]);
  }
  const bGeo = bag.geo(new T.BoxGeometry(1, 1, 1));
  const bInst = new T.InstancedMesh(bGeo, skyTexMat, skylinePositions.length);
  const _obj = new T.Object3D();
  const _col = new T.Color();
  for (let i = 0; i < skylinePositions.length; i++) {
    const [bx, bz, bw, bd, bh] = skylinePositions[i];
    _obj.position.set(bx, bh * 0.5, bz);
    _obj.scale.set(bw, bh, bd);
    _obj.updateMatrix();
    bInst.setMatrixAt(i, _obj.matrix);
    _col.setHSL(0.58, 0.08, 0.72 + rng() * 0.25);
    bInst.setColorAt(i, _col);
  }
  bInst.instanceMatrix.needsUpdate = true;
  if (bInst.instanceColor) bInst.instanceColor.needsUpdate = true;
  group.add(bInst);

  // --- Overhead Safety Truss Gantries (y = 13.8m — clear headroom!) ---
  const warnTex = makeCanvasTex(bag, 512, 80, (ctx, w, h) => {
    ctx.fillStyle = "#f5a418";
    ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = "#181a1e";
    for (let x = -40; x < w + 40; x += 48) {
      ctx.beginPath();
      ctx.moveTo(x, 0);
      ctx.lineTo(x + 22, 0);
      ctx.lineTo(x + 2, h);
      ctx.lineTo(x - 20, h);
      ctx.closePath();
      ctx.fill();
    }
    ctx.fillStyle = "#181a1e";
    ctx.fillRect(88, 12, w - 176, h - 24);
    ctx.fillStyle = "#f5a418";
    ctx.font = "900 32px sans-serif";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText("CAUTION · OVERHEAD WORK", w * 0.5, h * 0.52);
  });
  for (const gz of [-36, -148]) {
    addGantry(metal, glow, gz, 13.8, 9.6, 0xea5d1c, 0x252a30, 0xffaa1d);
    group.add(signPlane(bag, 12.6, 2.0, warnTex, 0, 14.3, gz + 0.52));
  }

  // --- Parked Concrete Mixer Truck (x = 12.5, z = -24) with spinning drum ---
  {
    const tx = 12.5, tz = -24;
    satin.box(0xf4f7fb, 2.5, 1.0, 7.6, tx, 0.9, tz);
    satin.box(0xf5a418, 2.4, 2.1, 2.4, tx, 2.1, tz - 2.6);
    glass.box(0x284e66, 2.1, 0.95, 0.3, tx, 2.5, tz - 3.72);
    for (const wz of [-2.4, 1.4, 2.8]) {
      matte.cyl(0x1f2328, 0.55, 0.55, 2.75, 10, tx, 0.55, tz + wz, 0, 0, PI / 2);
    }
  }
  const mixerDrum = new T.Group();
  mixerDrum.position.set(12.5, 2.45, -22.6);
  mixerDrum.rotation.x = 0.28;
  {
    const mk = makeKit();
    for (let s = 0; s < 5; s++) {
      mk.cyl(
        s % 2 === 0 ? 0xf2f5f8 : 0xea5d1c,
        1.15 - (s === 4 ? 0.3 : 0),
        1.15 - (s === 0 ? 0.3 : 0),
        0.92,
        12,
        0,
        0,
        -1.8 + s * 0.9,
        PI / 2,
      );
    }
    const mm = mk.build(bag, M.satin);
    if (mm) mixerDrum.add(mm);
  }
  group.add(mixerDrum);

  // --- Moving Hoist Elevator on Left Skyscraper ---
  const hoistCab = new T.Group();
  {
    const hk = makeKit();
    hk.box(0xf5a418, 2.8, 3.0, 4.0, 0, 0, 0);
    hk.box(0x22262b, 2.95, 0.25, 4.15, 0, 1.55, 0);
    const hm = hk.build(bag, M.satin);
    if (hm) hoistCab.add(hm);
    const hw = new T.Mesh(
      bag.geo(new T.BoxGeometry(0.18, 1.5, 2.8)),
      bag.mat(new T.MeshBasicMaterial({ color: 0xffe296 })),
    );
    hw.position.set(1.42, 0.2, 0);
    hoistCab.add(hw);
  }
  hoistCab.position.set(-17.4, 8, -60.75);
  group.add(hoistCab);

  // --- Moving Forklift gliding down left apron (x = -10.8) ---
  const forklift = new T.Group();
  {
    const fk = makeKit();
    fk.box(0xf5a418, 1.5, 1.0, 2.6, 0, 0.85, 0);
    fk.box(0x22262b, 1.3, 1.25, 1.2, 0, 1.9, 0.3);
    fk.box(0x3a4149, 0.16, 2.6, 0.16, -0.45, 1.4, -1.4);
    fk.box(0x3a4149, 0.16, 2.6, 0.16, 0.45, 1.4, -1.4);
    fk.box(0xb5864c, 1.35, 0.9, 1.2, 0, 0.78, -2.1); // carried crate
    const fm = fk.build(bag, M.satin);
    if (fm) forklift.add(fm);
  }
  forklift.position.set(-10.8, 0, -90);
  group.add(forklift);

  // --- Welding Arc Flash Pulses on steel frames ---
  const weldFlashes = [];
  for (const [wx, wy, wz] of [
    [20.8, 22, -96],
    [-20.0, 28, -56],
    [20.8, 34, -124],
  ]) {
    const wm = new T.Mesh(
      bag.geo(new T.SphereGeometry(0.9, 8, 6)),
      bag.mat(
        new T.MeshBasicMaterial({
          color: 0xb6eaff,
          transparent: true,
          opacity: 0,
          fog: false,
        }),
      ),
    );
    wm.position.set(wx, wy, wz);
    group.add(wm);
    weldFlashes.push(wm);
  }

  // --- Ambient golden dust motes ---
  const moteCount = 60;
  const moteGeo = bag.geo(new T.BoxGeometry(0.14, 0.14, 0.14));
  const moteMat = bag.mat(
    new T.MeshBasicMaterial({
      color: 0xffe4ad,
      transparent: true,
      opacity: 0.65,
    }),
  );
  const moteInst = new T.InstancedMesh(moteGeo, moteMat, moteCount);
  const moteSeeds = [];
  for (let i = 0; i < moteCount; i++) {
    moteSeeds.push([
      (rng() - 0.5) * 32,
      2 + rng() * 18,
      -rng() * 208,
      rng() * PI * 2,
    ]);
  }
  group.add(moteInst);

  // --- Helper: Build a detailed Latticed Tower Crane ---
  function makeTowerCrane(x, z, mastH, jibLen, color, loadType) {
    const base = new T.Group();
    base.position.set(x, 0, z);
    const mastKit = makeKit();
    // Concrete footing pad
    mastKit.box(0x888f96, 5.2, 1.4, 5.2, 0, 0.7, 0);
    // Tall latticed mast
    const segs = floor(mastH / 3.2);
    const hw = 1.05;
    for (const sx of [-hw, hw]) {
      for (const sz of [-hw, hw]) {
        mastKit.box(color, 0.24, mastH, 0.24, sx, mastH * 0.5, sz);
      }
    }
    for (let s = 0; s < segs; s++) {
      const y0 = s * 3.2,
        y1 = y0 + 3.2;
      mastKit.beam(color, -hw, y0, -hw, hw, y1, -hw, 0.08, 4);
      mastKit.beam(color, hw, y0, hw, -hw, y1, hw, 0.08, 4);
      mastKit.beam(color, -hw, y0, hw, -hw, y1, -hw, 0.08, 4);
      mastKit.beam(color, hw, y0, -hw, hw, y1, hw, 0.08, 4);
    }
    const mastMesh = mastKit.build(bag, M.satin);
    if (mastMesh) base.add(mastMesh);

    // Slewing jib pivot at top
    const slew = new T.Group();
    slew.position.set(0, mastH, 0);
    const jk = makeKit();
    // Operator cab
    jk.box(color, 1.9, 2.3, 2.3, 1.4, 1.1, 0);
    jk.box(0x1f3649, 1.95, 1.1, 1.2, 1.4, 1.3, 0.45);
    // Turntable & apex tower peak
    jk.box(color, 2.6, 0.9, 2.6, 0, 0.45, 0);
    jk.beam(color, -1, 0.8, -1, 0, 7.6, 0, 0.16, 4);
    jk.beam(color, 1, 0.8, -1, 0, 7.6, 0, 0.16, 4);
    jk.beam(color, -1, 0.8, 1, 0, 7.6, 0, 0.16, 4);
    jk.beam(color, 1, 0.8, 1, 0, 7.6, 0, 0.16, 4);
    // Horizontal latticed jib (+Z forward) & counter-jib (-Z back)
    const counter = 11.5;
    jk.beam(color, -0.85, 1.2, -counter, -0.85, 1.2, jibLen, 0.15, 4);
    jk.beam(color, 0.85, 1.2, -counter, 0.85, 1.2, jibLen, 0.15, 4);
    jk.beam(color, 0, 3.0, -counter, 0, 3.0, jibLen, 0.15, 4);
    for (let j = -counter; j < jibLen; j += 3.5) {
      jk.beam(color, -0.85, 1.2, j, 0, 3.0, j + 1.75, 0.08, 4);
      jk.beam(color, 0.85, 1.2, j, 0, 3.0, j + 1.75, 0.08, 4);
      jk.beam(color, -0.85, 1.2, j, 0.85, 1.2, j, 0.07, 4);
    }
    // Concrete counterweight stack
    jk.box(0x888d94, 2.8, 2.2, 4.2, 0, 1.8, -counter + 1.5);
    // Stay pendant cables from apex
    jk.beam(0x282d34, 0, 7.5, 0, 0, 3.0, jibLen * 0.72, 0.07, 4);
    jk.beam(0x282d34, 0, 7.5, 0, 0, 2.6, -counter + 0.5, 0.07, 4);
    const jibMesh = jk.build(bag, M.satin);
    if (jibMesh) slew.add(jibMesh);

    // Warning beacon on peak
    const peakBeacon = new T.Mesh(
      bag.geo(new T.SphereGeometry(0.4, 8, 6)),
      bag.mat(new T.MeshBasicMaterial({ color: 0xff3b2f, fog: false })),
    );
    peakBeacon.position.set(0, 8.1, 0);
    slew.add(peakBeacon);

    // Sliding trolley + pendulum-suspended giant load (bottom always >= 14.5m!)
    const trolley = new T.Group();
    trolley.position.set(0, 0.9, jibLen * 0.55);
    const tk = makeKit();
    tk.box(0x22262b, 1.5, 0.7, 2.2, 0, 0, 0);
    const tm = tk.build(bag, M.metal);
    if (tm) trolley.add(tm);

    const pendulum = new T.Group();
    const cableLen = mastH - 18.2; // ensures load hangs safely at y ~ 15..18m!
    const lk = makeKit();
    lk.beam(0x22252a, -0.35, 0, 0, -0.35, -cableLen, 0, 0.06, 4);
    lk.beam(0x22252a, 0.35, 0, 0, 0.35, -cableLen, 0, 0.06, 4);
    // Yellow hook block
    lk.box(0xf5a418, 1.1, 1.0, 0.65, 0, -cableLen, 0);
    lk.beam(0x2b3036, 0, -cableLen - 0.3, 0, -3.4, -cableLen - 2.6, 0, 0.07, 4);
    lk.beam(0x2b3036, 0, -cableLen - 0.3, 0, 3.4, -cableLen - 2.6, 0, 0.07, 4);
    if (loadType === "beams") {
      // Giant bundled stack of red-oxide steel I-beams!
      for (let i = 0; i < 4; i++) {
        const ly = -cableLen - 2.8 - (i >> 1) * 0.95;
        const lz = (i % 2 === 0 ? -1 : 1) * 0.65;
        lk.box(0xb83c24, 15.5, 0.72, 0.9, 0, ly, lz);
        lk.box(0xe2562e, 15.6, 0.18, 1.02, 0, ly + 0.3, lz);
      }
      lk.box(0xf5a418, 0.45, 2.2, 2.4, -4.5, -cableLen - 3.2, 0);
      lk.box(0xf5a418, 0.45, 2.2, 2.4, 4.5, -cableLen - 3.2, 0);
    } else {
      // Massive precast concrete facade panel
      lk.box(0xd5d8dc, 11.5, 3.6, 1.1, 0, -cableLen - 4.2, 0);
      lk.box(0xf5a418, 11.6, 0.35, 1.2, 0, -cableLen - 2.5, 0);
      lk.box(0x26485d, 3.2, 1.8, 1.18, -3.0, -cableLen - 4.2, 0);
      lk.box(0x26485d, 3.2, 1.8, 1.18, 3.0, -cableLen - 4.2, 0);
    }
    const lm = lk.build(bag, M.satin);
    if (lm) pendulum.add(lm);
    trolley.add(pendulum);
    slew.add(trolley);
    base.add(slew);
    group.add(base);
    return { slew, trolley, pendulum, peakBeacon };
  }

  // Hero Cranes: towering directly over the construction corridor!
  const craneA = makeTowerCrane(-20.5, -88, 39, 36, 0xf5a418, "beams");
  const craneB = makeTowerCrane(21.5, -154, 44, 34, 0xea5d1c, "panel");

  for (const [kit, mat] of [
    [matte, M.matte],
    [satin, M.satin],
    [metal, M.metal],
    [glass, M.glass],
    [glow, M.glow],
  ]) {
    const mesh = kit.build(bag, mat);
    if (mesh) group.add(mesh);
  }

  function update(d, t) {
    // Rotating concrete mixer drum
    mixerDrum.rotation.z = t * 1.4;
    // Hoist elevator cycling up & down left skyscraper
    hoistCab.position.y = 6 + (0.5 + 0.5 * sin(t * 0.42)) * 28;
    // Forklift gently cycling along left apron
    forklift.position.z = -55 - ((t * 5.2) % 90);
    // Welding arc flash pulses
    for (let i = 0; i < weldFlashes.length; i++) {
      const f = max(0, sin(t * (7.3 + i * 2.1) + i * 1.9));
      const hot = f > 0.88 ? (f - 0.88) / 0.12 : 0;
      weldFlashes[i].material.opacity = hot * 0.88;
      weldFlashes[i].scale.setScalar(0.6 + hot * 1.4);
    }
    // Dust motes drifting lazily
    for (let i = 0; i < moteCount; i++) {
      const [mx, my, mz, ph] = moteSeeds[i];
      _obj.position.set(
        mx + sin(t * 0.5 + ph) * 1.2,
        my + cos(t * 0.35 + ph) * 0.8,
        mz,
      );
      _obj.scale.setScalar(0.8 + 0.3 * sin(t * 1.6 + ph));
      _obj.updateMatrix();
      moteInst.setMatrixAt(i, _obj.matrix);
    }
    moteInst.instanceMatrix.needsUpdate = true;

    // Choreographed Twin Tower Cranes swinging giant loads cleanly overhead!
    const sweepA = smooth(8, 165, d);
    craneA.slew.rotation.y = lerp(0.5, 2.35, sweepA) + sin(t * 0.35) * 0.08;
    craneA.trolley.position.z = 16 + sin(sweepA * PI) * 12;
    craneA.pendulum.rotation.x = sin(t * 1.35) * 0.06;
    craneA.pendulum.rotation.z = cos(t * 1.05) * 0.05;
    craneA.peakBeacon.scale.setScalar(sin(t * 4.0) > 0.2 ? 1.2 : 0.7);

    const sweepB = smooth(65, 215, d);
    craneB.slew.rotation.y = lerp(-0.6, -2.5, sweepB) - sin(t * 0.3) * 0.07;
    craneB.trolley.position.z = 17 + sin(sweepB * PI) * 9;
    craneB.pendulum.rotation.x = sin(t * 1.1 + 1.2) * 0.055;
    craneB.pendulum.rotation.z = cos(t * 0.9 + 0.7) * 0.05;
    craneB.peakBeacon.scale.setScalar(sin(t * 4.0 + 1.6) > 0.2 ? 1.2 : 0.7);
  }

  return {
    group,
    update,
    reset() {
      update(0, 0);
    },
    dispose() {
      bag.dispose();
    },
  };
}

// ============================================================================
// VARIANT 2: BUSTLING SUPERMARKET — "MEGA MART Supercenter"
// ============================================================================
function buildSupermarket(bag) {
  const group = new T.Group();
  group.name = "cityride-supermarket";
  const M = makeMaterials(bag);
  const rng = makeRng(3003);

  const matte = makeKit();
  const satin = makeKit();
  const metal = makeKit();
  const glow = makeKit();

  // --- Side ground: gleaming terrazzo supermarket floor ---
  const floorTex = makeCanvasTex(
    bag,
    256,
    256,
    (ctx, w, h) => {
      ctx.fillStyle = "#f2eee6";
      ctx.fillRect(0, 0, w, h);
      const s = 64;
      for (let y = 0; y < 4; y++) {
        for (let x = 0; x < 4; x++) {
          ctx.fillStyle = (x + y) % 2 === 0 ? "#efeae0" : "#e3e8ea";
          ctx.fillRect(x * s, y * s, s, s);
          ctx.strokeStyle = "rgba(180,185,190,0.45)";
          ctx.strokeRect(x * s, y * s, s, s);
        }
      }
      // Subtle terrazzo speckles
      for (let i = 0; i < 250; i++) {
        ctx.fillStyle = i % 3 === 0 ? "#cfd6d9" : "#d8c9b4";
        ctx.fillRect(rng() * w, rng() * h, 2, 2);
      }
    },
    10,
    40,
  );
  const floorMat = bag.mat(
    new T.MeshStandardMaterial({ map: floorTex, roughness: 0.24, metalness: 0.08 }),
  );
  addSideGrounds(bag, group, floorMat, floorMat, CLEAR_X, 95, 55, -265, 0);

  // Outer perimeter store walls (bright clean supercenter enclosure!)
  matte.box(0xf5f1e8, 2, 20, 320, -48, 10, -105);
  matte.box(0xf5f1e8, 2, 20, 320, 48, 10, -105);
  matte.box(0xf5f1e8, 100, 20, 2, 0, 10, -252);
  // Crisp retail color ribbon stripes along perimeter walls
  matte.box(0xe53935, 2.3, 2.2, 320, -47.8, 13.8, -105);
  matte.box(0x00a8a8, 2.3, 1.4, 320, -47.8, 11.8, -105);
  matte.box(0xe53935, 2.3, 2.2, 320, 47.8, 13.8, -105);
  matte.box(0xffd12a, 2.3, 1.4, 320, 47.8, 11.8, -105);

  // Giant Vaulted Skylight Warehouse Ceiling (y = 18.8m — huge airy headroom!)
  matte.box(0xebeef2, 98, 0.8, 320, 0, 19.2, -105);
  for (let z = 12; z >= -236; z -= 22) {
    // Bow steel roof trusses at y = 16.8m
    metal.box(0xcfd6dd, 96, 0.75, 0.65, 0, 17.2, z);
    // Bright recessed fluorescent strip light panels
    glow.box(0xfffbe8, 18, 0.25, 1.8, 0, 18.6, z - 6);
    glow.box(0xfffbe8, 16, 0.25, 1.6, -24, 18.6, z - 6);
    glow.box(0xfffbe8, 16, 0.25, 1.6, 24, 18.6, z - 6);
  }

  // Festive hanging promotional bunting flags up high at y = 15.6m
  const buntCols = [0xe53935, 0xffd12a, 0x00a8a8, 0xff7f24, 0x2b7de9];
  for (let z = -14; z >= -196; z -= 26) {
    metal.beam(0x9aa3ad, -22, 16.4, z, 22, 16.4, z, 0.05, 4);
    for (let x = -18; x <= 18; x += 3.0) {
      matte.cone(
        buntCols[abs(floor(x)) % buntCols.length],
        0.72,
        1.4,
        3,
        x,
        15.65,
        z,
        PI,
      );
    }
  }

  // --- Colourful Procedural Cereal & Grocery Shelf Textures ---
  function makeCerealShelfTex(seed, palette, titles) {
    const r = makeRng(seed);
    return makeCanvasTex(bag, 512, 256, (ctx, w, h) => {
      ctx.fillStyle = "#2b3036";
      ctx.fillRect(0, 0, w, h);
      const rows = 4,
        rh = h / rows;
      for (let ry = 0; ry < rows; ry++) {
        // White metal shelf lip with yellow price tags
        ctx.fillStyle = "#f2f4f6";
        ctx.fillRect(0, (ry + 1) * rh - 10, w, 10);
        for (let tx = 14; tx < w; tx += 64) {
          ctx.fillStyle = "#ffd12a";
          ctx.fillRect(tx, (ry + 1) * rh - 9, 24, 8);
        }
        // Row of colorful cereal boxes!
        let cx = 6;
        while (cx < w - 18) {
          const bw = 28 + floor(r() * 20);
          const bh = rh - 16 - floor(r() * 6);
          const col = palette[floor(r() * palette.length)];
          ctx.fillStyle = col;
          ctx.fillRect(cx, (ry + 1) * rh - 10 - bh, bw, bh);
          ctx.fillStyle = "rgba(255,255,255,0.88)";
          ctx.beginPath();
          ctx.arc(
            cx + bw * 0.5,
            (ry + 1) * rh - 10 - bh * 0.42,
            bw * 0.28,
            0,
            PI * 2,
          );
          ctx.fill();
          ctx.fillStyle = "#182028";
          ctx.font = "900 8px sans-serif";
          ctx.textAlign = "center";
          ctx.fillText(
            titles[floor(r() * titles.length)],
            cx + bw * 0.5,
            (ry + 1) * rh - 10 - bh * 0.72,
          );
          cx += bw + 4;
        }
      }
    });
  }

  const shelfTexA = makeCerealShelfTex(
    310,
    ["#e53935", "#ffd12a", "#2b7de9", "#ff7f24", "#7e46c9"],
    ["CRUNCH", "OATS", "CHOCO", "HONEY", "POPS"],
  );
  const shelfTexB = makeCerealShelfTex(
    320,
    ["#00a8a8", "#ff5c8a", "#43b54b", "#ffd12a", "#e53935"],
    ["BERRY", "SNAPS", "FIBER", "YUM!", "MINT"],
  );
  const shelfMatA = bag.mat(
    new T.MeshStandardMaterial({ map: shelfTexA, roughness: 0.48, metalness: 0.05 }),
  );
  const shelfMatB = bag.mat(
    new T.MeshStandardMaterial({ map: shelfTexB, roughness: 0.48, metalness: 0.05 }),
  );

  // Towering flanking supermarket shelving units (|x| = 12.6, 10.6m tall!)
  // Leaves generous 6..11m shopping aisle on each side for gliding carts!
  const shelfRuns = [
    [-12.8, -54, 24, shelfMatA],
    [-12.8, -88, 24, shelfMatB],
    [-12.8, -124, 24, shelfMatA],
    [-12.8, -158, 22, shelfMatB],
    [12.8, -54, 24, shelfMatB],
    [12.8, -88, 24, shelfMatA],
    [12.8, -124, 24, shelfMatB],
    [12.8, -158, 22, shelfMatA],
  ];
  for (const [sx, sz, slen, smat] of shelfRuns) {
    const face = new T.Mesh(bag.geo(new T.BoxGeometry(3.4, 9.6, slen)), smat);
    face.position.set(sx, 4.8, sz);
    group.add(face);
    // Crisp white shelving end-posts & top trim
    metal.box(0xe2e6eb, 3.7, 0.45, slen + 0.5, sx, 9.75, sz);
    // Bright yellow SALE! starburst header flag jutting slightly toward lane
    const side = sx < 0 ? 1 : -1;
    satin.box(0xffd12a, 1.5, 1.1, 0.16, sx + side * 2.2, 8.6, sz + slen * 0.25);
    satin.box(0xe53935, 1.5, 1.1, 0.16, sx + side * 2.2, 6.2, sz - slen * 0.25);
    // Giant hero cereal box resting proudly on top shelf endcap
    satin.box(
      sx < 0 ? 0xff7f24 : 0x2b7de9,
      2.2,
      2.8,
      1.1,
      sx,
      11.2,
      sz + slen * 0.45,
    );
  }
  // Background deeper aisle rows filling the warehouse cleanly
  for (let row = 0; row < 2; row++) {
    const rx = 24 + row * 11;
    for (const s of [-1, 1]) {
      for (const rz of [-48, -96, -144, -192]) {
        const bgS = new T.Mesh(
          bag.geo(new T.BoxGeometry(3.4, 9.2, 32)),
          row % 2 === 0 ? shelfMatB : shelfMatA,
        );
        bgS.position.set(s * rx, 4.6, rz);
        group.add(bgS);
      }
    }
  }

  // --- Produce & Bakery Opening Section (z = -12..-38) ---
  for (const s of [-1, 1]) {
    const px = s * 11.4;
    // Wooden display tables + colourful fruit mounds
    for (let z = -14; z >= -34; z -= 6.5) {
      matte.box(0x9c6b3b, 3.2, 1.25, 5.2, px, 0.625, z);
      const fc =
        z === -14 ? 0xff7f24 : z === -20.5 ? 0xe53935 : z === -27 ? 0x43b54b : 0xffd12a;
      for (let i = 0; i < 6; i++) {
        satin.ico(
          fc,
          0.62,
          0,
          px + (i % 2 === 0 ? -0.6 : 0.6),
          1.55,
          z - 1.6 + floor(i / 2) * 1.6,
        );
      }
    }
    // Striped red/white market awning overhead (y = 5.4m, x = ±11.4, clear!)
    for (let a = 0; a < 6; a++) {
      satin.box(
        a % 2 === 0 ? 0xe53935 : 0xfcfcfc,
        4.8,
        0.24,
        4.2,
        px,
        5.5,
        -12 - a * 4.2,
        0,
        0,
        s * 0.2,
      );
    }
    metal.cyl(0x88919a, 0.1, 0.1, 5.5, 6, px - s * 2.0, 2.75, -13);
    metal.cyl(0x88919a, 0.1, 0.1, 5.5, 6, px - s * 2.0, 2.75, -34);
  }

  // --- Giant Red Soda Pyramid Endcaps (x = ±8.6, z = -40 & -108) ---
  for (const [ex, ez, c1, c2] of [
    [-8.6, -40, 0xe53935, 0xf5f5f5],
    [8.6, -40, 0x2b7de9, 0xffd12a],
    [-8.6, -106, 0x00a8a8, 0xffffff],
    [8.6, -106, 0xff7f24, 0xffd12a],
  ]) {
    for (let layer = 0; layer < 4; layer++) {
      const sz = 2.6 - layer * 0.55;
      satin.box(layer % 2 === 0 ? c1 : c2, sz, 0.9, sz, ex, 0.45 + layer * 0.9, ez);
    }
  }

  // --- Overhead Aisle & Department Signs (y = 13.3m — clear headroom!) ---
  const aisleSignDefs = [
    [-28, "MEGA MART  ·  FRESH PRODUCE", "#1f8a4c", "#ffffff"],
    [-72, "CEREAL  ·  AISLE 4  ·  SALE!", "#e53935", "#ffd12a"],
    [-124, "SNACKS & SODA  ·  AISLE 5", "#2b7de9", "#ffffff"],
    [-186, "CHECKOUT  ·  EXPRESS EXIT  →", "#1f2b38", "#4bff91"],
  ];
  for (const [az, text, bg, fg] of aisleSignDefs) {
    const tex = makeCanvasTex(bag, 512, 80, (ctx, w, h) => {
      ctx.fillStyle = bg;
      ctx.fillRect(0, 0, w, h);
      ctx.strokeStyle = "#ffffff";
      ctx.lineWidth = 5;
      ctx.strokeRect(4, 4, w - 8, h - 8);
      ctx.fillStyle = fg;
      ctx.font = "900 32px sans-serif";
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText(text, w * 0.5, h * 0.52);
    });
    // Suspended steel cables up to roof trusses
    metal.beam(0x7c8690, -5.8, 14.3, az, -5.8, 17.5, az, 0.06, 4);
    metal.beam(0x7c8690, 5.8, 14.3, az, 5.8, 17.5, az, 0.06, 4);
    group.add(signPlane(bag, 13.2, 2.2, tex, 0, 13.9, az));
  }

  // --- Checkout Lanes at Far End (z = -182..-206) ---
  for (const s of [-1, 1]) {
    for (let i = 0; i < 3; i++) {
      const cx = s * (8.5 + i * 5.2);
      satin.box(0x28323e, 1.35, 1.0, 7.2, cx, 0.5, -194);
      matte.box(0xe53935, 1.4, 0.35, 1.2, cx, 1.15, -197);
      metal.cyl(0xc8d0d8, 0.08, 0.08, 4.0, 6, cx, 2.0, -191.2);
      glow.box(0x5dff7a, 0.9, 0.9, 0.9, cx, 4.2, -191.2);
    }
  }

  // --- Overhead Sky-Conveyor Bridge at z = -104, y = 13.8m ---
  {
    metal.box(0x3a434e, 30, 0.55, 2.2, 0, 13.8, -104);
    metal.box(0xf5a418, 30, 0.25, 2.4, 0, 14.15, -104);
  }
  const convBoxes = [];
  const cCols = [0xffd12a, 0xe53935, 0x2b7de9, 0xff7f24, 0x00a8a8, 0x8b46d6];
  for (let i = 0; i < 10; i++) {
    const bm = new T.Mesh(
      bag.geo(new T.BoxGeometry(1.5, 1.8, 0.8)),
      bag.mat(new T.MeshStandardMaterial({ color: cCols[i % cCols.length], roughness: 0.4 })),
    );
    bm.position.set(-14 + i * 3.1, 15.0, -104);
    group.add(bm);
    convBoxes.push(bm);
  }

  // --- Spinning Hanging Promo Stars high overhead (y = 14.5m) ---
  const promoStars = [];
  for (const [sx, sz, col] of [
    [-7.5, -52, 0xffd12a],
    [7.5, -92, 0xe53935],
    [-7.5, -142, 0x00a8a8],
  ]) {
    const ps = new T.Mesh(
      bag.geo(new T.OctahedronGeometry(1.1, 0)),
      bag.mat(new T.MeshBasicMaterial({ color: col })),
    );
    ps.position.set(sx, 14.8, sz);
    group.add(ps);
    promoStars.push(ps);
  }

  // --- Helper: Build Detailed Shopping Cart (chrome wire + groceries!) ---
  function makeCart(scale, handleCol) {
    const g = new T.Group();
    const k = makeKit();
    // Base frame & wheels
    k.box(0xbcc6d1, 1.15 * scale, 0.1 * scale, 1.65 * scale, 0, 0.25 * scale, 0);
    for (const wx of [-0.5, 0.5]) {
      for (const wz of [-0.65, 0.65]) {
        k.cyl(0x22262b, 0.14 * scale, 0.14 * scale, 0.1 * scale, 8, wx * scale, 0.14 * scale, wz * scale, 0, 0, PI / 2);
      }
    }
    // Wire basket rails
    k.box(0xcfd8e2, 1.2 * scale, 0.08 * scale, 1.65 * scale, 0, 0.85 * scale, 0);
    k.box(0xdbe3ec, 1.3 * scale, 0.08 * scale, 1.85 * scale, 0, 1.55 * scale, 0);
    for (const sx of [-0.62, 0.62]) {
      for (const sz of [-0.82, 0, 0.82]) {
        k.beam(0xd0d8e2, sx * scale, 0.25 * scale, sz * scale, sx * scale, 1.55 * scale, sz * scale, 0.04 * scale, 4);
      }
    }
    // Bright plastic handle
    k.box(handleCol, 1.38 * scale, 0.12 * scale, 0.14 * scale, 0, 1.68 * scale, 0.98 * scale);
    // Overflowing colorful cereal boxes & baguette inside!
    k.box(0xffd12a, 0.45 * scale, 0.72 * scale, 0.24 * scale, -0.25 * scale, 1.48 * scale, -0.25 * scale, 0.12, 0.2, 0);
    k.box(0xe53935, 0.44 * scale, 0.68 * scale, 0.25 * scale, 0.26 * scale, 1.55 * scale, 0.15 * scale, -0.1, -0.18, 0.08);
    k.box(0x2b7de9, 0.42 * scale, 0.6 * scale, 0.35 * scale, 0, 1.4 * scale, -0.45 * scale);
    k.cyl(0xd89f54, 0.09 * scale, 0.09 * scale, 1.05 * scale, 7, 0.35 * scale, 1.82 * scale, 0.4 * scale, 0.25, 0, 0.2);
    const m = k.build(bag, M.satin);
    if (m) g.add(m);
    return g;
  }

  // Ambient smaller side carts + Floor Polisher Robot
  const sideCarts = [
    { mesh: makeCart(0.95, 0xe53935), x: -7.8, baseZ: -38, speed: 6.2 },
    { mesh: makeCart(0.95, 0x2b7de9), x: 8.1, baseZ: -120, speed: 5.4 },
  ];
  for (const sc of sideCarts) {
    sc.mesh.position.set(sc.x, 0, sc.baseZ);
    group.add(sc.mesh);
  }
  const robot = new T.Group();
  {
    const rk = makeKit();
    rk.box(0x00a8a8, 1.3, 0.85, 1.9, 0, 0.45, 0);
    rk.box(0xf4f7fb, 1.15, 0.4, 1.3, 0, 0.95, 0.1);
    const rm = rk.build(bag, M.satin);
    if (rm) robot.add(rm);
    const dome = new T.Mesh(
      bag.geo(new T.SphereGeometry(0.18, 6, 4)),
      bag.mat(new T.MeshBasicMaterial({ color: 0xffb324 })),
    );
    dome.position.set(0, 1.25, 0.2);
    robot.add(dome);
  }
  robot.position.set(9.8, 0, -68);
  group.add(robot);

  // --- HERO EVENT: Dual Giant Runaway Cart Stampede + Overhead Cereal O's Cascade ---
  const heroCartL = makeCart(2.15, 0xffd12a); // giant golden/yellow runaway cart on left!
  const heroCartR = makeCart(2.05, 0xe53935); // giant red runaway cart on right!
  group.add(heroCartL, heroCartR);

  // Bursting giant colorful Cereal O's cascading high overhead at z = -104 (y = 12.8..16.5m)
  const oCount = 34;
  const oGeo = bag.geo(new T.TorusGeometry(0.42, 0.18, 5, 9));
  const oMat = bag.mat(new T.MeshStandardMaterial({ color: 0xffffff, roughness: 0.35 }));
  const oInst = new T.InstancedMesh(oGeo, oMat, oCount);
  const oSeeds = [];
  const _obj = new T.Object3D();
  const _col = new T.Color();
  const oCols = [0xffd12a, 0xff7f24, 0xff5c8a, 0x00c8c8, 0x8b46d6, 0x5cd65c];
  for (let i = 0; i < oCount; i++) {
    oSeeds.push({
      x: (rng() - 0.5) * 18,
      yBase: 13.0 + rng() * 3.4,
      z: -94 - rng() * 24,
      ph: rng() * PI * 2,
      sp: 1.4 + rng() * 1.8,
    });
    oInst.setColorAt(i, _col.setHex(oCols[i % oCols.length]));
  }
  if (oInst.instanceColor) oInst.instanceColor.needsUpdate = true;
  group.add(oInst);

  for (const [kit, mat] of [
    [matte, M.matte],
    [satin, M.satin],
    [metal, M.metal],
    [glow, M.glow],
  ]) {
    const mesh = kit.build(bag, mat);
    if (mesh) group.add(mesh);
  }

  function update(d, t) {
    // Rolling side carts & polisher robot
    for (const sc of sideCarts) {
      sc.mesh.position.z = -((t * sc.speed - sc.baseZ) % 180) - 10;
    }
    robot.position.z = -18 - (0.5 + 0.5 * sin(t * 0.25)) * 120;
    // Overhead conveyor boxes marching continuously across ceiling
    for (let i = 0; i < convBoxes.length; i++) {
      convBoxes[i].position.x = (((t * 4.5 + i * 3.1) % 31) - 15.5);
    }
    // Spinning promo stars
    for (let i = 0; i < promoStars.length; i++) {
      promoStars[i].rotation.y = t * (1.1 + i * 0.2);
    }

    // Hero Event: Giant runaway shopping carts racing neck-and-neck beside lane!
    const uL = smooth(10, 195, d);
    const uR = smooth(25, 210, d);
    heroCartL.position.set(
      -8.5 + sin(t * 2.1) * 0.14,
      abs(sin(t * 7.8)) * 0.16,
      lerp(6, -196, uL),
    );
    heroCartL.rotation.z = sin(t * 3.9) * 0.05;
    heroCartR.position.set(
      8.6 + cos(t * 2.3) * 0.14,
      abs(cos(t * 7.4)) * 0.16,
      lerp(14, -204, uR),
    );
    heroCartR.rotation.z = cos(t * 3.7) * 0.05;

    // Cereal O's swirling playfully high above the clear 12m envelope!
    const burst = 0.65 + 0.35 * smooth(62, 130, d);
    for (let i = 0; i < oCount; i++) {
      const s = oSeeds[i];
      _obj.position.set(
        s.x + sin(t * s.sp + s.ph) * 1.4,
        s.yBase + sin(t * (s.sp * 0.8) + s.ph) * 0.9,
        s.z + cos(t * 0.9 + s.ph) * 1.2,
      );
      _obj.rotation.set(t * s.sp + s.ph, t * 0.9 + s.ph, 0);
      _obj.scale.setScalar(burst * (0.85 + 0.25 * sin(t * 2 + s.ph)));
      _obj.updateMatrix();
      oInst.setMatrixAt(i, _obj.matrix);
    }
    oInst.instanceMatrix.needsUpdate = true;
  }

  return {
    group,
    update,
    reset() {
      update(0, 0);
    },
    dispose() {
      bag.dispose();
    },
  };
}

// ============================================================================
// VARIANT 3: MONSOON CITY — "Neon Flood Avenue"
// ============================================================================
function buildMonsoonCity(bag) {
  const group = new T.Group();
  group.name = "cityride-monsoon";
  const M = makeMaterials(bag);
  const rng = makeRng(4004);

  const matte = makeKit();
  const satin = makeKit();
  const metal = makeKit();
  const glow = makeKit();
  const glowNF = makeKit();

  // --- Side ground: Flooded neon-reflecting water sheet seamlessly flanking [-6..6] ---
  const floodTex = makeCanvasTex(
    bag,
    256,
    256,
    (ctx, w, h) => {
      ctx.fillStyle = "#16304c";
      ctx.fillRect(0, 0, w, h);
      // Shimmering vertical neon rain reflection streaks
      const cols = ["rgba(255,42,133,0.16)", "rgba(0,240,255,0.16)", "rgba(255,156,26,0.14)"];
      for (let i = 0; i < 42; i++) {
        ctx.fillStyle = cols[i % cols.length];
        ctx.fillRect(rng() * w, rng() * h, 6 + rng() * 14, 30 + rng() * 70);
      }
    },
    10,
    24,
  );
  const floodMat = bag.mat(
    new T.MeshStandardMaterial({
      map: floodTex,
      roughness: 0.14,
      metalness: 0.65,
    }),
  );
  addSideGrounds(bag, group, floodMat, floodMat, CLEAR_X, 260, 55, -440, 0.0);

  // Raised partially submerged sidewalks & yellow-black wet curbs (|x| >= 7.2)
  for (const s of [-1, 1]) {
    matte.box(0x2a313b, 4.2, 0.48, 285, s * 9.3, 0.24, -105);
    for (let z = 14; z >= -224; z -= 8) {
      matte.box(
        ((z / -8) & 1) === 0 ? 0xdba01c : 0x1e2228,
        0.38,
        0.52,
        3.8,
        s * 7.22,
        0.26,
        z,
      );
    }
  }

  // --- Streetfront Shophouses + Vertical Neon Sign Blades ---
  const neonSigns = [
    ["RAMEN", "#ff2a85", "#fff2f8"],
    ["CYBER", "#00f0ff", "#071d26"],
    ["OPEN 24H", "#ff9c1a", "#1f1202"],
    ["ARCADE", "#8a4fff", "#f4efff"],
    ["TEA BAR", "#7dff3a", "#0d2405"],
    ["NOODLES", "#ff3b5c", "#ffffff"],
  ];
  const neonMeshes = [];
  const winTexDark = makeWindowTex(bag, {
    bg: "#121824",
    cols: 6,
    rows: 14,
    litColors: ["#ff9c1a", "#00e5ff", "#ff4da6", "#ffe3a8"],
    litChance: 0.46,
    seed: 404,
  });
  const towerMat = bag.mat(
    new T.MeshStandardMaterial({
      map: winTexDark,
      roughness: 0.3,
      metalness: 0.42,
    }),
  );

  for (let i = 0; i < 14; i++) {
    const s = i % 2 === 0 ? -1 : 1;
    const z = -12 - floor(i / 2) * 28;
    const w = 12,
      d = 22,
      h = 14 + rng() * 14;
    const bx = s * 17.5;
    const bm = new T.Mesh(bag.geo(new T.BoxGeometry(w, h, d)), towerMat);
    bm.position.set(bx, h * 0.5, z);
    group.add(bm);
    // Corrugated tin awning jutting over flooded sidewalk
    metal.box(
      i % 3 === 0 ? 0x2f4358 : 0x5c2e41,
      4.4,
      0.24,
      19,
      s * 9.8,
      4.4,
      z,
      0,
      0,
      s * 0.22,
    );
    // Glowing warm shopfront interior behind awning
    glow.box(
      i % 2 === 0 ? 0xffb347 : 0x00d9f5,
      0.25,
      3.1,
      14,
      s * 11.4,
      2.1,
      z,
    );
    // AC compressor boxes bolted to upper facade
    matte.box(0x525a64, 0.85, 0.72, 1.15, s * 11.1, 7.6, z - 4);
    matte.box(0x525a64, 0.85, 0.72, 1.15, s * 11.1, 9.8, z + 5);

    // Tall vertical glowing Neon Blade Sign!
    const [label, bg, fg] = neonSigns[i % neonSigns.length];
    const nt = makeCanvasTex(bag, 128, 384, (ctx, cw, ch) => {
      ctx.fillStyle = "#0b0e14";
      ctx.fillRect(0, 0, cw, ch);
      ctx.strokeStyle = bg;
      ctx.lineWidth = 10;
      ctx.strokeRect(8, 8, cw - 16, ch - 16);
      ctx.fillStyle = bg;
      ctx.fillRect(18, 18, cw - 36, ch - 36);
      ctx.fillStyle = fg;
      ctx.font = "900 38px sans-serif";
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      const chars = label.split("");
      chars.forEach((chStr, ci) => {
        ctx.fillText(chStr, cw * 0.5, 58 + ci * (280 / max(chars.length, 1)));
      });
    });
    const nm = signPlane(bag, 2.1, 6.2, nt, s * 9.8, 8.2, z + 8, 0, 0, false);
    nm.userData.phase = i * 1.1;
    group.add(nm);
    neonMeshes.push(nm);
  }

  // Dense Tall Skyscraper Canyon behind shophouses & to horizon
  const skyGeo = bag.geo(new T.BoxGeometry(1, 1, 1));
  const skyCount = 44;
  const skyInst = new T.InstancedMesh(skyGeo, towerMat, skyCount);
  const _obj = new T.Object3D();
  const _col = new T.Color();
  for (let i = 0; i < skyCount; i++) {
    let bx, bz, bw, bd, bh;
    if (i < 28) {
      const s = i % 2 === 0 ? -1 : 1;
      bx = s * (38 + rng() * 95);
      bz = 20 - rng() * 320;
      bw = 18 + rng() * 22;
      bd = 18 + rng() * 24;
      bh = 44 + rng() * 92;
    } else {
      bx = -130 + rng() * 260;
      bz = -235 - rng() * 120;
      bw = 22 + rng() * 30;
      bd = 20 + rng() * 28;
      bh = 52 + rng() * 96;
    }
    _obj.position.set(bx, bh * 0.5, bz);
    _obj.scale.set(bw, bh, bd);
    _obj.updateMatrix();
    skyInst.setMatrixAt(i, _obj.matrix);
    _col.setHSL(0.62 + rng() * 0.14, 0.28, 0.6 + rng() * 0.3);
    skyInst.setColorAt(i, _col);
  }
  skyInst.instanceMatrix.needsUpdate = true;
  if (skyInst.instanceColor) skyInst.instanceColor.needsUpdate = true;
  group.add(skyInst);

  // Curved Neon Streetlamps & Glowing Water-Puddle Halos
  for (let z = -10; z >= -208; z -= 22) {
    for (const s of [-1, 1]) {
      const lx = s * 7.6;
      metal.cyl(0x28323e, 0.14, 0.2, 8.6, 6, lx, 4.3, z);
      metal.beam(0x28323e, lx, 8.5, z, lx - s * 1.4, 8.9, z, 0.1, 5);
      const lCol = (abs(z) / 22) % 2 < 1 ? 0x00f0ff : 0xff2a85;
      glowNF.box(lCol, 0.9, 0.22, 0.45, lx - s * 1.4, 8.82, z);
      // Soft glowing reflection disc on wet side surface
      const refl = new T.Mesh(
        bag.geo(new T.CircleGeometry(2.6, 12)),
        bag.mat(
          new T.MeshBasicMaterial({
            color: lCol,
            transparent: true,
            opacity: 0.22,
            depthWrite: false,
          }),
        ),
      );
      refl.rotation.x = -PI / 2;
      refl.position.set(s * 6.9, 0.04, z);
      group.add(refl);
    }
  }

  // Tangled overhead neon-city power cables (strictly at y >= 13.2m!)
  for (const cz of [-28, -68, -128, -168]) {
    metal.beam(0x14181f, -11.5, 13.6, cz, 11.5, 13.4, cz + 2.5, 0.045, 4);
    metal.beam(0x14181f, -11.5, 14.1, cz - 1.4, 11.5, 13.9, cz, 0.045, 4);
  }

  // Bobbing half-submerged orange cones & glowing drift lanterns along flood edge
  const bobbers = [];
  for (let i = 0; i < 12; i++) {
    const s = i % 2 === 0 ? -1 : 1;
    const bm = new T.Mesh(
      bag.geo(
        i % 3 === 0
          ? new T.SphereGeometry(0.28, 7, 5)
          : new T.ConeGeometry(0.28, 0.72, 7),
      ),
      bag.mat(
        new T.MeshBasicMaterial({
          color: i % 3 === 0 ? 0xffae34 : 0xff5a1f,
        }),
      ),
    );
    bm.position.set(s * (6.45 + rng() * 0.45), 0.22, -16 - i * 16.5);
    group.add(bm);
    bobbers.push({ mesh: bm, ph: i * 0.9 });
  }

  // --- Side-ledge moving Auto-Rickshaws / Scooters (|x| = 9.2) ---
  const scooters = [];
  for (let i = 0; i < 2; i++) {
    const sg = new T.Group();
    const sk = makeKit();
    sk.box(i === 0 ? 0xf7b91e : 0x00c9b1, 1.35, 1.45, 2.3, 0, 1.0, 0);
    sk.box(0x1c2026, 1.38, 0.42, 2.4, 0, 1.72, 0);
    const sm = sk.build(bag, M.satin);
    if (sm) sg.add(sm);
    const hl = new T.Mesh(
      bag.geo(new T.SphereGeometry(0.2, 6, 4)),
      bag.mat(new T.MeshBasicMaterial({ color: 0xfff8d4, fog: false })),
    );
    hl.position.set(0, 0.95, -1.22);
    const tl = new T.Mesh(
      bag.geo(new T.BoxGeometry(0.9, 0.16, 0.12)),
      bag.mat(new T.MeshBasicMaterial({ color: 0xff2b55, fog: false })),
    );
    tl.position.set(0, 0.85, 1.2);
    sg.add(hl, tl);
    sg.position.set(i === 0 ? -9.2 : 9.2, 0.35, -50 - i * 80);
    group.add(sg);
    scooters.push({ mesh: sg, speed: i === 0 ? 9.5 : 8.2, offset: i * 95 });
  }

  // --- Slanted Instanced Monsoon Rain Streaks (420 fast lightweight streaks!) ---
  const rainCount = 420;
  const rainGeo = bag.geo(new T.BoxGeometry(0.03, 1.65, 0.03));
  const rainMat = bag.mat(
    new T.MeshBasicMaterial({
      color: 0xaadfff,
      transparent: true,
      opacity: 0.42,
      depthWrite: false,
    }),
  );
  const rainInst = new T.InstancedMesh(rainGeo, rainMat, rainCount);
  const rainSeeds = [];
  for (let i = 0; i < rainCount; i++) {
    rainSeeds.push([
      (rng() - 0.5) * 44,
      rng() * 24,
      (rng() - 0.5) * 56,
      19 + rng() * 9,
    ]);
  }
  group.add(rainInst);

  // Expanding Rain Ripple Rings on the Flooded Side Water (|x| = 6.5..18)
  const rippleCount = 28;
  const rippleGeo = bag.geo(new T.RingGeometry(0.45, 0.56, 10));
  rippleGeo.rotateX(-PI / 2);
  const rippleMat = bag.mat(
    new T.MeshBasicMaterial({
      color: 0x8de8ff,
      transparent: true,
      opacity: 0.5,
      depthWrite: false,
    }),
  );
  const rippleInst = new T.InstancedMesh(rippleGeo, rippleMat, rippleCount);
  const rippleSeeds = [];
  for (let i = 0; i < rippleCount; i++) {
    const s = i % 2 === 0 ? -1 : 1;
    rippleSeeds.push([s * (6.8 + rng() * 5.2), -8 - rng() * 195, rng()]);
  }
  group.add(rippleInst);

  // --- HERO EVENT 1: Elevated Monorail Viaduct + Glowing Speeding Train (z = -92, y = 13.8m) ---
  {
    const vz = -92;
    matte.box(0x28303b, 62, 1.25, 4.4, 0, 14.0, vz);
    glowNF.box(0x00f0ff, 62, 0.16, 4.55, 0, 13.45, vz);
    for (const px of [-14, 14, -30, 30]) {
      matte.box(0x303844, 2.2, 13.8, 2.2, px, 6.9, vz);
    }
  }
  const monorail = new T.Group();
  monorail.position.set(-40, 14.7, -92);
  {
    const mk = makeKit();
    const mg = makeKit();
    for (let c = 0; c < 5; c++) {
      const cx = c * 7.6;
      mk.box(0xd5dee8, 7.1, 2.8, 2.7, cx, 1.4, 0);
      mk.box(0x1e2c3e, 7.15, 0.48, 2.78, cx, 0.35, 0);
      mg.box(0xffe19c, 6.2, 1.05, 2.82, cx, 1.65, 0);
      mg.box(0x00f0ff, 7.12, 0.18, 2.86, cx, 0.14, 0);
    }
    const mm = mk.build(bag, M.satin);
    const mgm = mg.build(bag, M.glowNoFog);
    if (mm) monorail.add(mm);
    if (mgm) monorail.add(mgm);
  }
  group.add(monorail);

  // --- HERO EVENT 2: Forked Lightning Bolt + Sky Flash Plane ---
  const lightning = new T.Group();
  {
    const lk = makeKit();
    const pts = [
      [0, 92, 0],
      [-5, 76, 0],
      [4, 62, 0],
      [-7, 46, 0],
      [2, 32, 0],
      [-4, 16, 0],
    ];
    for (let i = 0; i < pts.length - 1; i++) {
      lk.beam(0xeaf8ff, ...pts[i], ...pts[i + 1], 0.55 - i * 0.05, 5);
    }
    lk.beam(0x9ce8ff, 4, 62, 0, 16, 48, 0, 0.28, 4);
    lk.beam(0x9ce8ff, -7, 46, 0, -18, 34, 0, 0.24, 4);
    const lm = lk.build(bag, M.glowNoFog);
    if (lm) lightning.add(lm);
  }
  lightning.position.set(18, 0, -196);
  lightning.visible = false;
  group.add(lightning);

  const flashMat = bag.mat(
    new T.MeshBasicMaterial({
      color: 0xc2ecff,
      transparent: true,
      opacity: 0,
      fog: false,
      depthWrite: false,
      side: T.DoubleSide,
    }),
  );
  const flashBackdrop = new T.Mesh(bag.geo(new T.PlaneGeometry(340, 140)), flashMat);
  flashBackdrop.position.set(0, 62, -245);
  group.add(flashBackdrop);

  for (const [kit, mat] of [
    [matte, M.matte],
    [satin, M.satin],
    [metal, M.metal],
    [glow, M.glow],
    [glowNF, M.glowNoFog],
  ]) {
    const mesh = kit.build(bag, mat);
    if (mesh) group.add(mesh);
  }

  function update(d, t) {
    // Scroll neon reflection texture subtly on flooded side water
    floodTex.offset.y = -(t * 0.08) % 1;
    // Pulsing neon signs (gentle staggered flicker)
    for (const nm of neonMeshes) {
      const f = 0.85 + 0.15 * sin(t * 5.2 + nm.userData.phase);
      nm.material.color.setScalar(f);
    }
    // Bobbing cones & drift lanterns
    for (const b of bobbers) {
      b.mesh.position.y = 0.22 + sin(t * 2.8 + b.ph) * 0.08;
      b.mesh.rotation.z = sin(t * 2.1 + b.ph) * 0.16;
    }
    // Moving side scooters/rickshaws
    for (const sc of scooters) {
      sc.mesh.position.z = -((t * sc.speed + sc.offset) % 210) + 10;
    }
    // Keep rain window centered right around rider distance d!
    const focusZ = -clamp(d, -20, 210);
    for (let i = 0; i < rainCount; i++) {
      const [rx, ry, rz, sp] = rainSeeds[i];
      const y = ((ry - t * sp) % 24 + 24) % 24;
      _obj.position.set(rx, y, focusZ + rz);
      _obj.rotation.set(0, 0, 0.14); // wind-slanted rain!
      _obj.scale.set(1, 1, 1);
      _obj.updateMatrix();
      rainInst.setMatrixAt(i, _obj.matrix);
    }
    rainInst.instanceMatrix.needsUpdate = true;

    // Expanding rain ripples
    for (let i = 0; i < rippleCount; i++) {
      const [rx, rz, ph] = rippleSeeds[i];
      const p = (t * 0.85 + ph) % 1;
      _obj.position.set(rx, 0.05, rz);
      _obj.rotation.set(0, 0, 0);
      _obj.scale.setScalar(0.35 + p * 2.2);
      _obj.updateMatrix();
      rippleInst.setMatrixAt(i, _obj.matrix);
    }
    rippleInst.instanceMatrix.needsUpdate = true;

    // Hero Event 1: Monorail blasts across the elevated viaduct right overhead!
    const mu = smooth(34, 128, d);
    monorail.position.x = lerp(-62, 54, mu);

    // Hero Event 2: Synchronized lightning bolt flash (peak around d=82..116 + gentle cycle)
    const cycle = (t % 7.5) / 7.5;
    const ambFlash = cycle > 0.92 && cycle < 0.97 ? sin(((cycle - 0.92) / 0.05) * PI) : 0;
    const eventFlash =
      d > 68 && d < 126 ? max(0, sin(((d - 68) / 14) * PI)) * 0.9 : 0;
    const bolt = max(ambFlash, eventFlash > 0.65 ? (eventFlash - 0.65) / 0.35 : 0);
    lightning.visible = bolt > 0.12;
    lightning.position.x = d > 95 ? -14 : 18;
    flashMat.opacity = bolt * 0.38;
  }

  return {
    group,
    update,
    reset() {
      update(0, 0);
    },
    dispose() {
      bag.dispose();
    },
  };
}

// ============================================================================
// VARIANT 4: FLOATING MARKET — "Emerald Lotus Canal"
// ============================================================================
function buildFloatingMarket(bag) {
  const group = new T.Group();
  group.name = "cityride-floating-market";
  const M = makeMaterials(bag);
  const rng = makeRng(5005);

  const matte = makeKit();
  const satin = makeKit();
  const metal = makeKit();
  const glow = makeKit();

  // --- Expansive shimmering canal water flanking [-6..6] to horizon ---
  const canalTex = makeCanvasTex(
    bag,
    256,
    256,
    (ctx, w, h) => {
      ctx.fillStyle = "#19808f";
      ctx.fillRect(0, 0, w, h);
      for (let i = 0; i < 60; i++) {
        ctx.fillStyle =
          i % 2 === 0 ? "rgba(120,235,230,0.16)" : "rgba(10,80,96,0.2)";
        ctx.fillRect(rng() * w, rng() * h, 14 + rng() * 34, 4 + rng() * 4);
      }
    },
    14,
    26,
  );
  const canalMat = bag.mat(
    new T.MeshStandardMaterial({
      map: canalTex,
      roughness: 0.18,
      metalness: 0.25,
    }),
  );
  addSideGrounds(bag, group, canalMat, canalMat, CLEAR_X, 260, 55, -440, 0.0);

  // --- Wooden Stilt Village Banks & Covered Market Piers (|x| = 15..26) ---
  for (let i = 0; i < 14; i++) {
    const s = i % 2 === 0 ? -1 : 1;
    const z = -10 - floor(i / 2) * 29;
    const px = s * 19.5;
    // Wooden boardwalk pier deck on bamboo stilts
    matte.box(0x8d5e34, 11.5, 0.45, 25, px - s * 1.5, 1.35, z);
    for (let pz = -10; pz <= 10; pz += 6.5) {
      matte.cyl(0x6b4626, 0.22, 0.26, 1.8, 6, px - s * 6.5, 0.65, z + pz);
    }
    // Traditional teak stilt house with tiered terracotta/thatch roof
    const houseCol = i % 3 === 0 ? 0xa96f3a : i % 3 === 1 ? 0x8f5932 : 0xbd8a52;
    matte.box(houseCol, 7.6, 5.2, 16, px + s * 1.2, 4.1, z);
    const roofCol = i % 2 === 0 ? 0xb83c2b : 0x9c462e;
    satin.cone(roofCol, 8.8, 3.8, 4, px + s * 1.2, 8.5, z, 0, PI / 4, 0);
    satin.cone(roofCol, 5.6, 2.8, 4, px + s * 1.2, 10.6, z, 0, PI / 4, 0);
    // Warm veranda lantern glow
    glow.sphere(0xffca4d, 0.36, 7, 5, px - s * 3.1, 3.6, z - 4.5);
    glow.sphere(0xff7540, 0.36, 7, 5, px - s * 3.1, 3.6, z + 4.5);
  }

  // --- Curved Coconut Palms & Lush Jungle Backdrop ---
  function addPalm(x, z, h, lean) {
    const segs = 5;
    let cx = x,
      cy = 0;
    for (let s = 0; s < segs; s++) {
      const sh = h / segs;
      const nx = cx + lean * (s * 0.28);
      const ny = cy + sh;
      matte.beam(0x8e6742, cx, cy, z, nx, ny, z, 0.34 - s * 0.04, 6);
      cx = nx;
      cy = ny;
    }
    for (let f = 0; f < 6; f++) {
      const ang = (f / 6) * PI * 2;
      matte.box(
        f % 2 === 0 ? 0x2f8f43 : 0x4db552,
        4.6,
        0.18,
        0.95,
        cx + cos(ang) * 2.1,
        cy - 0.3,
        z + sin(ang) * 2.1,
        0,
        -ang,
        -0.32,
      );
    }
  }
  for (let i = 0; i < 36; i++) {
    const s = i % 2 === 0 ? -1 : 1;
    const tx = s * (28 + rng() * 32);
    const tz = 18 - rng() * 265;
    addPalm(tx, tz, 11 + rng() * 8, -s * (0.8 + rng() * 1.1));
  }
  // Lush canopy bush mounds backing the village
  for (let i = 0; i < 36; i++) {
    const s = i % 2 === 0 ? -1 : 1;
    matte.ico(
      i % 2 === 0 ? 0x2a7c3d : 0x3f9d4c,
      1,
      1,
      s * (34 + rng() * 44),
      3.5,
      16 - rng() * 260,
      7 + rng() * 8,
      5 + rng() * 6,
      7 + rng() * 8,
    );
  }
  // Postcard distant limestone karst peaks framing the horizon ahead!
  for (const [kx, kz, kr, kh] of [
    [-72, -258, 28, 72],
    [-22, -295, 34, 88],
    [34, -278, 30, 78],
    [82, -248, 26, 66],
    [-112, -222, 24, 58],
    [118, -230, 26, 64],
  ]) {
    matte.cone(0x4b7466, kr, kh, 7, kx, kh * 0.42, kz, 0, kx * 0.05, 0);
    matte.ico(0x3a6452, kr * 0.65, 1, kx, kh * 0.08, kz, 1.1, 0.5, 1.1);
  }

  // --- Floating Pink Lotus Clusters along calm canal banks ---
  for (let i = 0; i < 24; i++) {
    const s = i % 2 === 0 ? -1 : 1;
    const lx = s * (12.2 + rng() * 2.4);
    const lz = -8 - i * 8.5;
    matte.cyl(0x2d8a42, 0.65, 0.65, 0.06, 8, lx, 0.04, lz);
    if (i % 2 === 0) {
      satin.ico(0xff6da2, 0.28, 0, lx + 0.15, 0.18, lz);
    }
  }

  // --- Helper: Build Detailed Market Sampan Boat ---
  const parasolCols = [0xe83d3b, 0xffab1f, 0xd92f7b, 0x1fa673, 0x14b8b8];
  const fruitCols = [0xffae19, 0xe83d3b, 0xff5fa2, 0x52c744, 0xffd12a];
  function makeSampan(seedIdx, hasParasol, isVendor) {
    const bg = new T.Group();
    const bk = makeKit();
    // Curved teak wooden hull
    bk.box(0x7c4f2b, 1.85, 0.62, 5.4, 0, 0.28, 0);
    bk.cone(0x8f5b31, 0.96, 1.5, 4, 0, 0.45, -3.1, -PI / 2 + 0.16, PI / 4, 0);
    bk.cone(0x8f5b31, 0.96, 1.5, 4, 0, 0.45, 3.1, PI / 2 - 0.16, PI / 4, 0);
    // Painted festive hull stripe
    bk.box(parasolCols[seedIdx % parasolCols.length], 1.92, 0.16, 4.6, 0, 0.42, 0);
    // Overflowing tropical fruit mounds!
    for (let f = 0; f < 5; f++) {
      bk.ico(
        fruitCols[(seedIdx + f) % fruitCols.length],
        0.46,
        0,
        (f % 2 === 0 ? -0.35 : 0.35),
        0.82,
        -1.1 + f * 0.52,
      );
    }
    if (isVendor) {
      // Vendor silhouette + iconic conical straw hat (nón lá)
      bk.cyl(0x28568f, 0.24, 0.32, 0.95, 7, 0, 1.1, 1.45);
      bk.cone(0xe6be72, 0.58, 0.36, 10, 0, 1.82, 1.45);
    }
    if (hasParasol) {
      const pc = parasolCols[seedIdx % parasolCols.length];
      bk.cyl(0x6e4a28, 0.06, 0.06, 2.5, 5, 0, 1.55, -0.2);
      bk.cone(pc, 1.95, 0.62, 10, 0, 2.85, -0.2);
    }
    const bm = bk.build(bag, M.satin);
    if (bm) bg.add(bm);
    return bg;
  }

  // Bustling moored market boat rows flanking both sides of the open central canal
  const boats = [];
  for (let i = 0; i < 20; i++) {
    const s = i % 2 === 0 ? -1 : 1;
    const bx = s * (7.9 + (i % 3 === 0 ? 1.5 : 0));
    const bz = -10 - floor(i / 2) * 19.5;
    const boat = makeSampan(i, i % 2 === 0 || i % 3 === 0, true);
    boat.position.set(bx, 0, bz);
    boat.rotation.y = (rng() - 0.5) * 0.25;
    group.add(boat);
    boats.push({ mesh: boat, ph: i * 0.72, baseRot: boat.rotation.y });
  }

  // Rising white noodle-steam wisps from cooking boats
  const steamPuffs = [];
  const steamGeo = bag.geo(new T.IcosahedronGeometry(0.45, 0));
  for (const [sx, sz] of [
    [-8.2, -48],
    [8.2, -110],
    [-8.2, -162],
  ]) {
    for (let p = 0; p < 3; p++) {
      const sm = bag.mat(
        new T.MeshBasicMaterial({
          color: 0xffffff,
          transparent: true,
          opacity: 0.45,
          depthWrite: false,
        }),
      );
      const m = new T.Mesh(steamGeo, sm);
      m.position.set(sx, 1.6 + p, sz);
      group.add(m);
      steamPuffs.push({ mesh: m, baseX: sx, baseZ: sz, ph: p * 0.33 + sx * 0.1 });
    }
  }

  // --- Festive Overhead Wooden Market Arches & Hanging Lantern Strings (y >= 13.0m!) ---
  const archTex = makeCanvasTex(bag, 512, 80, (ctx, w, h) => {
    ctx.fillStyle = "#b82520";
    ctx.fillRect(0, 0, w, h);
    ctx.strokeStyle = "#ffd15c";
    ctx.lineWidth = 6;
    ctx.strokeRect(5, 5, w - 10, h - 10);
    ctx.fillStyle = "#ffd875";
    ctx.font = "900 34px sans-serif";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText("✦  FLOATING MARKET  ✦", w * 0.5, h * 0.52);
  });
  for (const az of [-28, -108, -184]) {
    addGantry(matte, glow, az, 13.2, 10.6, 0xa8241f, 0xd89f38, 0xffca4d);
    group.add(signPlane(bag, 11.4, 2.0, archTex, 0, 13.65, az + 0.52));
  }

  // Hanging lantern garland strings across high canal
  const lanternCols = [0xffca4d, 0xff6e42, 0xff4c7c, 0xffdf7a];
  for (const lz of [-54, -82, -138, -162]) {
    metal.beam(0x523822, -11.5, 13.4, lz, 11.5, 13.4, lz, 0.05, 4);
    for (let x = -9; x <= 9; x += 2.25) {
      const sag = 0.45 * (1 - (x / 10) * (x / 10));
      glow.sphere(
        lanternCols[abs(floor(x)) % lanternCols.length],
        0.38,
        7,
        5,
        x,
        13.05 - sag,
        lz,
      );
    }
  }

  // Circling white egrets gliding peacefully high above the karst skyline
  const birds = [];
  for (let i = 0; i < 6; i++) {
    const bg = new T.Group();
    const wing = new T.Mesh(
      bag.geo(new T.BoxGeometry(2.6, 0.08, 0.55)),
      bag.mat(new T.MeshBasicMaterial({ color: 0xfefefe })),
    );
    bg.add(wing);
    group.add(bg);
    birds.push({ mesh: bg, wing, ph: i * 1.05, r: 16 + i * 5.5, h: 24 + i * 2.2 });
  }

  // --- HERO EVENT 1: Twin Ornate Dragon Racing Boats gliding beside rider! ---
  function makeDragonBoat(accent) {
    const dg = new T.Group();
    const dk = makeKit();
    const dgl = makeKit();
    // Long sleek lacquered hull (11m long)
    dk.box(0xb8241e, 1.9, 0.85, 10.6, 0, 0.42, 0);
    dk.box(0xffc940, 2.02, 0.18, 10.8, 0, 0.72, 0);
    // Swept carved Dragon Head prow (-Z forward)
    dk.cone(0xffc940, 0.85, 2.6, 6, 0, 1.45, -6.1, -PI / 2 + 0.55, 0, 0);
    dk.sphere(accent, 0.72, 8, 6, 0, 1.95, -6.9, 0.9, 0.9, 1.3);
    // Golden silk canopy roof + glowing lanterns along sides
    dk.box(accent, 2.15, 0.25, 5.2, 0, 3.1, 0.4);
    for (const cx of [-0.9, 0.9]) {
      for (const cz of [-1.8, 2.6]) {
        dk.cyl(0xffc940, 0.07, 0.07, 2.35, 5, cx, 1.9, cz);
      }
    }
    for (let z = -3.8; z <= 3.8; z += 1.9) {
      dgl.sphere(0xffd04a, 0.26, 6, 4, -1.08, 1.4, z);
      dgl.sphere(0xffd04a, 0.26, 6, 4, 1.08, 1.4, z);
    }
    const dm = dk.build(bag, M.satin);
    const dgm = dgl.build(bag, M.glow);
    if (dm) dg.add(dm);
    if (dgm) dg.add(dgm);
    return dg;
  }
  const dragonL = makeDragonBoat(0x169e7d);
  const dragonR = makeDragonBoat(0xd9306e);
  group.add(dragonL, dragonR);

  // --- HERO EVENT 2: 36 Rising Glowing Sky-Lanterns Festival Release! ---
  const skyLanternCount = 36;
  const slGeo = bag.geo(new T.CylinderGeometry(0.46, 0.34, 0.92, 6));
  const slMat = bag.mat(
    new T.MeshBasicMaterial({ color: 0xffffff, fog: false }),
  );
  const slInst = new T.InstancedMesh(slGeo, slMat, skyLanternCount);
  const slSeeds = [];
  const _obj = new T.Object3D();
  const _col = new T.Color();
  for (let i = 0; i < skyLanternCount; i++) {
    const s = i % 2 === 0 ? -1 : 1;
    slSeeds.push({
      x: s * (7.5 + rng() * 14),
      z: -62 - rng() * 112,
      delay: rng() * 0.55,
      ph: rng() * PI * 2,
      scale: 0.8 + rng() * 0.55,
    });
    slInst.setColorAt(
      i,
      _col.setHex(i % 3 === 0 ? 0xffd359 : i % 3 === 1 ? 0xff8d3b : 0xffefad),
    );
  }
  if (slInst.instanceColor) slInst.instanceColor.needsUpdate = true;
  group.add(slInst);

  for (const [kit, mat] of [
    [matte, M.matte],
    [satin, M.satin],
    [metal, M.metal],
    [glow, M.glow],
  ]) {
    const mesh = kit.build(bag, mat);
    if (mesh) group.add(mesh);
  }

  function update(d, t) {
    canalTex.offset.y = (t * 0.045) % 1;
    // Gentle harmonic bobbing for every market sampan
    for (const b of boats) {
      b.mesh.position.y = sin(t * 1.9 + b.ph) * 0.09;
      b.mesh.rotation.z = sin(t * 1.5 + b.ph) * 0.05;
      b.mesh.rotation.x = cos(t * 1.2 + b.ph) * 0.03;
    }
    // Rising noodle steam
    for (const s of steamPuffs) {
      const p = (t * 0.55 + s.ph) % 1;
      s.mesh.position.set(
        s.baseX + sin(t * 1.6 + s.ph) * 0.25,
        1.4 + p * 3.4,
        s.baseZ,
      );
      s.mesh.scale.setScalar(0.5 + p * 1.4);
      s.mesh.material.opacity = (1 - p) * 0.42;
    }
    // Circling white egrets
    for (const b of birds) {
      const a = t * 0.38 + b.ph;
      b.mesh.position.set(cos(a) * b.r, b.h + sin(t * 1.4 + b.ph) * 1.1, -135 + sin(a) * 42);
      b.mesh.rotation.y = -a;
      b.wing.scale.y = 1 + sin(t * 7.5 + b.ph) * 2.5;
    }

    // Hero Event 1: Twin Dragon Boats gliding forward along side channels!
    const duL = smooth(12, 180, d);
    const duR = smooth(24, 195, d);
    dragonL.position.set(-11.8, sin(t * 2.6) * 0.1, lerp(4, -172, duL));
    dragonL.rotation.x = cos(t * 2.6) * 0.03;
    dragonR.position.set(11.8, cos(t * 2.4) * 0.1, lerp(14, -182, duR));
    dragonR.rotation.x = sin(t * 2.4) * 0.03;

    // Hero Event 2: Rising Sky-Lantern Festival spiral release!
    const release = smooth(32, 180, d);
    for (let i = 0; i < skyLanternCount; i++) {
      const s = slSeeds[i];
      const lift = clamp((release - s.delay * 0.6) * 1.65, 0, 1);
      const y = 3.2 + lift * 36 + sin(t * 0.9 + s.ph) * 0.8;
      // Gently drift inward high overhead once safely above y = 13m!
      const swirl = lift > 0.35 ? sin(t * 0.45 + s.ph) * 4.5 * lift : 0;
      _obj.position.set(
        s.x + swirl,
        y,
        s.z + cos(t * 0.5 + s.ph) * 2.2,
      );
      _obj.rotation.set(0, t * 0.3 + s.ph, sin(t * 1.1 + s.ph) * 0.08);
      _obj.scale.setScalar(s.scale * (0.35 + 0.65 * clamp(lift * 2.5, 0, 1)));
      _obj.updateMatrix();
      slInst.setMatrixAt(i, _obj.matrix);
    }
    slInst.instanceMatrix.needsUpdate = true;
  }

  return {
    group,
    update,
    reset() {
      update(0, 0);
    },
    dispose() {
      bag.dispose();
    },
  };
}

// ============================================================================
// PUBLIC FACTORY
// ============================================================================
export function createCityRide(i) {
  const idx = ((floor(Number(i) || 0) % 5) + 5) % 5;
  const bag = createBag();
  let ride;
  if (idx === 0) ride = buildAirport(bag);
  else if (idx === 1) ride = buildConstruction(bag);
  else if (idx === 2) ride = buildSupermarket(bag);
  else if (idx === 3) ride = buildMonsoonCity(bag);
  else ride = buildFloatingMarket(bag);
  // Seed initial pose so frame 0 looks composed before first update().
  ride.reset();
  return ride;
}
