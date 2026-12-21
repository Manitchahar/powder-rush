import * as T from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";

// Five hand-authored, self-contained 208 m side-route sets for Powder Rush.
// Local space: forward is -Z (z = 0 entrance, z = -208 exit), ground Y = 0, center X = 0.
// Parent provides road (-6..6), obstacles, coins, sky, fog, and moves group.
// Clearance invariant: keep all solid geometry out of x in [-5.6, 5.6], y in [0, 12.2]
// along the playable corridor (and keep camera space at z = -d + 7, y = 4 open).

const { PI, sin, cos, abs, min, max, floor, sqrt, hypot, pow } = Math;
const TAU = PI * 2;

const clamp = (v, lo, hi) => (v < lo ? lo : v > hi ? hi : v);
const lerp = (a, b, k) => a + (b - a) * k;
const smooth = (e0, e1, v) => {
  const k = clamp((v - e0) / (e1 - e0), 0, 1);
  return k * k * (3 - 2 * k);
};

function makeRng(seed) {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// Reusable scratch math created per ride instance (never allocated in update).
function createDisposer() {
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
    dispose(root) {
      if (root) {
        root.traverse((obj) => {
          if (obj.geometry) geos.add(obj.geometry);
          if (obj.material) {
            if (Array.isArray(obj.material)) {
              for (let k = 0; k < obj.material.length; k++) mats.add(obj.material[k]);
            } else {
              mats.add(obj.material);
            }
          }
        });
      }
      for (const m of mats) {
        if (m.map) texs.add(m.map);
        if (m.alphaMap) texs.add(m.alphaMap);
        if (m.emissiveMap) texs.add(m.emissiveMap);
        m.dispose();
      }
      for (const tx of texs) tx.dispose();
      for (const g of geos) g.dispose();
      geos.clear();
      mats.clear();
      texs.clear();
    },
  };
}

// Normalizes geometry for safe merging: non-indexed, position+normal+color, no uv.
function prepGeo(src, hex, topHex = null, jitter = 0, rng = null) {
  let g = src.index ? src.toNonIndexed() : src.clone();
  src.dispose();
  if (jitter > 0 && rng) {
    const p = g.attributes.position;
    // Hash vertex positions so shared corners stay watertight.
    const cache = new Map();
    for (let i = 0; i < p.count; i++) {
      const px = p.getX(i),
        py = p.getY(i),
        pz = p.getZ(i);
      const key =
        ((px * 100) | 0) + "," + ((py * 100) | 0) + "," + ((pz * 100) | 0);
      let d = cache.get(key);
      if (!d) {
        d = [
          (rng() - 0.5) * jitter,
          (rng() - 0.5) * jitter * 0.7,
          (rng() - 0.5) * jitter,
        ];
        cache.set(key, d);
      }
      p.setXYZ(i, px + d[0], py + d[1], pz + d[2]);
    }
    g.computeVertexNormals();
  } else if (!g.attributes.normal) {
    g.computeVertexNormals();
  }
  const p = g.attributes.position;
  const n = p.count;
  const cols = new Float32Array(n * 3);
  const cBot = new T.Color(hex);
  if (topHex !== null) {
    let minY = Infinity,
      maxY = -Infinity;
    for (let i = 0; i < n; i++) {
      const py = p.getY(i);
      if (py < minY) minY = py;
      if (py > maxY) maxY = py;
    }
    const spanY = max(0.001, maxY - minY);
    const cTop = new T.Color(topHex);
    const tmp = new T.Color();
    for (let i = 0; i < n; i++) {
      const k = clamp((p.getY(i) - minY) / spanY, 0, 1);
      tmp.copy(cBot).lerp(cTop, k);
      tmp.toArray(cols, i * 3);
    }
  } else {
    for (let i = 0; i < n; i++) cBot.toArray(cols, i * 3);
  }
  g.setAttribute("color", new T.BufferAttribute(cols, 3));
  for (const attr of Object.keys(g.attributes)) {
    if (attr !== "position" && attr !== "normal" && attr !== "color") {
      g.deleteAttribute(attr);
    }
  }
  return g;
}

// Batched static-geometry builder grouped by material bucket.
function createKit(disposer, rng) {
  const buckets = new Map();
  const vA = new T.Vector3();
  const vB = new T.Vector3();
  const vDir = new T.Vector3();
  const vUp = new T.Vector3(0, 1, 0);
  const q = new T.Quaternion();

  function push(bucket, raw, hex, topHex, x, y, z, rx = 0, ry = 0, rz = 0, jitter = 0) {
    const g = prepGeo(raw, hex, topHex, jitter, rng);
    if (rx || ry || rz) {
      g.rotateX(rx);
      g.rotateZ(rz);
      g.rotateY(ry);
    }
    if (x || y || z) g.translate(x, y, z);
    let arr = buckets.get(bucket);
    if (!arr) {
      arr = [];
      buckets.set(bucket, arr);
    }
    arr.push(g);
    return g;
  }

  return {
    push,
    box(b, c, w, h, d, x, y, z, rx = 0, ry = 0, rz = 0, topC = null) {
      return push(b, new T.BoxGeometry(w, h, d), c, topC, x, y, z, rx, ry, rz);
    },
    cyl(b, c, rt, rb, h, x, y, z, seg = 8, rx = 0, ry = 0, rz = 0, topC = null) {
      return push(
        b,
        new T.CylinderGeometry(rt, rb, h, seg > 6 ? max(5, Math.round(seg * 0.68)) : seg),
        c,
        topC,
        x,
        y,
        z,
        rx,
        ry,
        rz,
      );
    },
    cone(b, c, r, h, x, y, z, seg = 7, rx = 0, ry = 0, rz = 0, topC = null) {
      return push(b, new T.ConeGeometry(r, h, seg > 5 ? max(4, Math.round(seg * 0.7)) : seg), c, topC, x, y, z, rx, ry, rz);
    },
    gem(b, c, sx, sy, sz, x, y, z, detail = 0, rx = 0, ry = 0, rz = 0, topC = null, jitter = 0) {
      return push(
        b,
        new T.IcosahedronGeometry(1, detail > 0 && Math.max(sx, sy, sz) < 6 ? detail - 1 : detail).scale(sx, sy, sz),
        c,
        topC,
        x,
        y,
        z,
        rx,
        ry,
        rz,
        jitter,
      );
    },
    ring(b, c, r, tube, x, y, z, rx = 0, ry = 0, rz = 0, arc = TAU, seg = 16, rSeg = 6) {
      return push(
        b,
        new T.TorusGeometry(r, tube, max(4, rSeg - 1), seg > 10 ? max(8, Math.round(seg * 0.65)) : seg, arc),
        c,
        null,
        x,
        y,
        z,
        rx,
        ry,
        rz,
      );
    },
    limb(b, c, r0, r1, ax, ay, az, bx, by, bz, seg = 7, topC = null) {
      vA.set(ax, ay, az);
      vB.set(bx, by, bz);
      vDir.subVectors(vB, vA);
      const len = vDir.length();
      if (len < 0.001) return null;
      const g = prepGeo(new T.CylinderGeometry(r1, r0, len, seg > 5 ? max(5, Math.round(seg * 0.72)) : seg), c, topC);
      q.setFromUnitVectors(vUp, vDir.normalize());
      g.applyQuaternion(q);
      g.translate((ax + bx) * 0.5, (ay + by) * 0.5, (az + bz) * 0.5);
      let arr = buckets.get(b);
      if (!arr) {
        arr = [];
        buckets.set(b, arr);
      }
      arr.push(g);
      return g;
    },
    // Builds an arch spanning from x = -halfW..+halfW at y = baseY, guaranteed crown clearance.
    arch(b, c, topC, halfW, crownY, thickness, depth, z, segs = 12, yShift = 0) {
      for (let s = 0; s < segs; s++) {
        const a0 = PI - (s / segs) * PI;
        const a1 = PI - ((s + 1) / segs) * PI;
        const x0 = cos(a0) * halfW,
          y0 = yShift + sin(a0) * crownY;
        const x1 = cos(a1) * halfW,
          y1 = yShift + sin(a1) * crownY;
        const cx = (x0 + x1) * 0.5,
          cy = (y0 + y1) * 0.5;
        const segLen = hypot(x1 - x0, y1 - y0) * 1.12;
        const ang = Math.atan2(y1 - y0, x1 - x0);
        const col = topC && s > 2 && s < segs - 3 ? topC : c;
        push(
          b,
          new T.BoxGeometry(segLen, thickness, depth),
          col,
          null,
          cx,
          cy,
          z,
          0,
          0,
          ang,
        );
      }
    },
    // Flat or sculpted ground strip strictly outside |x| >= 6.0 (never overlaps parent road).
    groundStrip(b, side, innerX, outerX, zStart, zEnd, segX, segZ, heightFn, colorFn) {
      const w = outerX - innerX;
      const len = abs(zEnd - zStart);
      const cx = side * (innerX + w * 0.5);
      const cz = (zStart + zEnd) * 0.5;
      const g = new T.PlaneGeometry(w, len, segX, segZ);
      g.rotateX(-PI / 2);
      const p = g.attributes.position;
      const nonIdx = g.toNonIndexed();
      g.dispose();
      const np = nonIdx.attributes.position;
      for (let i = 0; i < np.count; i++) {
        const wx = np.getX(i) + cx;
        const wz = np.getZ(i) + cz;
        const wy = heightFn(wx, wz, abs(wx) - innerX);
        np.setXYZ(i, wx, wy, wz);
      }
      nonIdx.computeVertexNormals();
      const cols = new Float32Array(np.count * 3);
      const tmp = new T.Color();
      for (let i = 0; i < np.count; i += 3) {
        const mx = (np.getX(i) + np.getX(i + 1) + np.getX(i + 2)) / 3;
        const my = (np.getY(i) + np.getY(i + 1) + np.getY(i + 2)) / 3;
        const mz = (np.getZ(i) + np.getZ(i + 1) + np.getZ(i + 2)) / 3;
        const hex = colorFn(mx, my, mz, abs(mx) - innerX);
        tmp.setHex(hex);
        // Subtle per-face shade jitter for crisp faceted low-poly depth.
        const shade = 0.94 + (((mx * 13.7 + mz * 7.3) % 1 + 1) % 1) * 0.12;
        tmp.multiplyScalar(shade);
        tmp.toArray(cols, i * 3);
        tmp.toArray(cols, (i + 1) * 3);
        tmp.toArray(cols, (i + 2) * 3);
      }
      nonIdx.setAttribute("color", new T.BufferAttribute(cols, 3));
      nonIdx.deleteAttribute("uv");
      let arr = buckets.get(b);
      if (!arr) {
        arr = [];
        buckets.set(b, arr);
      }
      arr.push(nonIdx);
      return nonIdx;
    },
    build(parent, matDefs) {
      const created = [];
      for (const [name, list] of buckets) {
        if (!list.length) continue;
        const merged = mergeGeometries(list, false);
        for (let i = 0; i < list.length; i++) list[i].dispose();
        disposer.geo(merged);
        const def = matDefs[name];
        const mat = disposer.mat(def.mat);
        const mesh = new T.Mesh(merged, mat);
        mesh.castShadow = !!def.castShadow;
        mesh.receiveShadow = def.receiveShadow !== false;
        mesh.name = name;
        parent.add(mesh);
        created.push(mesh);
      }
      buckets.clear();
      return created;
    },
  };
}

function makeMatSet(disposer) {
  return {
    matte: {
      mat: new T.MeshStandardMaterial({
        vertexColors: true,
        roughness: 0.88,
        metalness: 0.04,
        flatShading: true,
      }),
      castShadow: false,
      receiveShadow: true,
    },
    matteCast: {
      mat: new T.MeshStandardMaterial({
        vertexColors: true,
        roughness: 0.84,
        metalness: 0.05,
        flatShading: true,
      }),
      castShadow: false,
      receiveShadow: true,
    },
    gloss: {
      mat: new T.MeshStandardMaterial({
        vertexColors: true,
        roughness: 0.22,
        metalness: 0.12,
        flatShading: true,
      }),
      castShadow: false,
      receiveShadow: true,
    },
    metal: {
      mat: new T.MeshStandardMaterial({
        vertexColors: true,
        roughness: 0.34,
        metalness: 0.72,
        flatShading: true,
      }),
      castShadow: false,
      receiveShadow: true,
    },
    glow: {
      mat: new T.MeshBasicMaterial({
        vertexColors: true,
      }),
      castShadow: false,
      receiveShadow: false,
    },
  };
}

// ===========================================================================
// 0: DINOSAUR VALLEY — "STAMPEDE!"
// ===========================================================================
function buildDinosaurValley(disposer) {
  const rng = makeRng(100101);
  const root = new T.Group();
  root.name = "wildride-dino";
  const mats = makeMatSet(disposer);
  const kit = createKit(disposer, rng);
  const dummy = new T.Object3D();

  // Side ground stretching to horizon (strictly outside x in [-6, 6]).
  for (const side of [-1, 1]) {
    kit.groundStrip(
      "matte",
      side,
      6.0,
      235,
      115,
      -370,
      16,
      30,
      (wx, wz, off) => {
        if (off < 2.2) return 0;
        const rim = smooth(2.2, 22, off);
        const ridge = smooth(18, 95, off);
        const roll =
          sin(wz * 0.041 + side * 1.1) * 1.8 +
          cos(wz * 0.019 - wx * 0.03) * 3.1;
        const mesa =
          smooth(28, 70, off) *
          (10 + 18 * (0.5 + 0.5 * sin(wz * 0.023 + side * 2.1)));
        const exitOpen = wz < -230 ? smooth(-230, -330, wz) * 10 : 0;
        return max(0, rim * (0.8 + abs(roll) * 0.45) + ridge * 6 + mesa - exitOpen * 0.4);
      },
      (wx, wy, wz, off) => {
        if (off < 2.4) return 0xc79a5b;
        if (wy > 16) return 0x61443a;
        if (wy > 8) return 0xb55d3c;
        if (off > 12 && sin(wz * 0.09 + wx * 0.06) > 0.1) return 0x3b7d3e;
        return off < 11 ? 0xc08c4e : 0x5c8a44;
      },
    );
    // Thin vertical edge skirt so side ground meets parent road seamlessly.
    kit.box("matte", 0x9c7241, 0.2, 0.7, 320, side * 6.08, -0.35, -104);
  }

  // Distant terraced caldera & twin smoking volcanoes behind exit.
  const makeVolcano = (vx, vz, rBase, h, lavaCol) => {
    kit.cyl("matte", 0x4b3f3c, rBase * 0.24, rBase, h, vx, h * 0.5 - 2, vz, 11, 0, 0.2, 0, 0x362b2a);
    kit.cyl("glow", lavaCol, rBase * 0.21, rBase * 0.16, 2.2, vx, h - 1.5, vz, 10);
    kit.cyl("matte", 0x8f4d36, rBase * 0.85, rBase * 1.18, h * 0.28, vx, h * 0.12 - 2, vz, 10);
  };
  makeVolcano(-58, -310, 56, 76, 0xff7020);
  makeVolcano(72, -335, 68, 92, 0xff5a18);
  kit.gem("matte", 0x5a4640, 80, 32, 34, 0, 12, -352, 1, 0, 0.3, 0, 0x8c563f, 3.5);

  // Entry & exit fossilized ribcage arches (underside strictly >= 13.6m!).
  const buildFossilArch = (az) => {
    for (const side of [-1, 1]) {
      kit.gem("matteCast", 0x7c5a46, 2.4, 1.8, 2.6, side * 8.4, 0.9, az, 1, 0, side * 0.3, 0, 0x9e7a5a, 0.25);
      // Giant bone pillar + curved ribs arching safely high overhead.
      kit.limb("matteCast", 0xeee2c4, 0.72, 0.58, side * 8.2, 0.5, az, side * 9.0, 10.5, az, 7, 0xdfd0ad);
      kit.box("matteCast", 0x8f5b38, 1.2, 0.8, 1.2, side * 7.2, 0.4, az + 2.4);
      kit.cyl("matte", 0x5d3d28, 0.24, 0.28, 4.4, side * 7.2, 2.4, az + 2.4, 6);
      kit.gem("glow", 0xffb83c, 0.55, 0.72, 0.55, side * 7.2, 4.8, az + 2.4, 0);
    }
    kit.arch("matteCast", 0xf2e6cb, 0xe2d2ad, 9.0, 8.2, 0.95, 1.1, az, 14, 10.4);
    kit.arch("matteCast", 0xe5d6b5, 0xd8c6a0, 9.2, 7.6, 0.55, 0.5, az - 2.6, 12, 10.6);
    kit.arch("matteCast", 0xe5d6b5, 0xd8c6a0, 9.2, 7.6, 0.55, 0.5, az + 2.6, 12, 10.6);
    for (let k = 0; k < 5; k++) {
      const a = 0.25 + (k / 4) * (PI - 0.5);
      const vx = cos(a) * 9.0;
      const vy = 10.4 + sin(a) * 8.2 + 0.95;
      kit.box("matteCast", 0xdccbb0, 0.5, 1.1, 0.65, vx, vy, az, 0, 0, a - PI / 2);
    }
  };
  buildFossilArch(-5);
  buildFossilArch(-203);

  // Flanking prehistoric flora (cycads, monkey-puzzle pines, giant ferns, rocks, steaming pools).
  for (let z = -10; z >= -198; z -= 9.5) {
    for (const side of [-1, 1]) {
      const tx = side * (12.2 + rng() * 14);
      const tz = z + (rng() - 0.5) * 4.5;
      const h = 7.5 + rng() * 11;
      // Prehistoric araucaria / tree fern trunk.
      kit.limb(
        "matteCast",
        0x61412c,
        0.72 + rng() * 0.3,
        0.34,
        tx,
        -0.2,
        tz,
        tx + (rng() - 0.5) * 1.4,
        h,
        tz + (rng() - 0.5) * 1.4,
        6,
        0x4b3120,
      );
      const tiers = 2 + (rng() > 0.45 ? 1 : 0);
      for (let tier = 0; tier < tiers; tier++) {
        const ty = max(13.2, h + 6.0 - tier * 1.9);
        const r = 3.1 + tier * 1.1 + rng() * 0.8;
        kit.gem(
          "matte",
          tier === 0 ? 0x4fa34f : 0x2c6e38,
          r,
          0.95 + rng() * 0.45,
          r,
          tx,
          min(ty, h - tier * 1.6 >= 13.0 ? h - tier * 1.6 : ty),
          tz,
          0,
          0,
          rng() * PI,
          0,
          0x6ec25a,
        );
      }
      // Trackside ferns & boulders (strictly |x| >= 7.8 so nothing clips lane).
      const bx = side * (8.2 + rng() * 2.4);
      if (rng() > 0.35) {
        kit.gem("matte", 0x735b4f, 1.1 + rng() * 0.9, 0.7 + rng() * 0.6, 1.1 + rng() * 0.8, bx, 0.35, z, 0, rng(), rng(), rng(), 0x997964, 0.2);
      } else {
        const fy = 0.15;
        kit.cyl("matte", 0x4f3522, 0.35, 0.48, 0.9, bx, fy + 0.3, z, 6);
        for (let f = 0; f < 5; f++) {
          const fa = (f / 5) * TAU + rng() * 0.5;
          kit.box("matte", 0x3b8f42, 0.45, 0.1, 2.2, bx + cos(fa) * 0.9, fy + 0.85, z + sin(fa) * 0.9, 0.25, -fa + PI / 2, 0, 0x74c953);
        }
      }
      // Subtle fossil stone posts marking shoulders.
      if (abs(z) % 19 < 9.5 && side === (floor(abs(z) / 19) % 2 ? 1 : -1)) {
        kit.gem("matte", 0xdccaa5, 0.42, 1.4, 0.42, side * 6.9, 0.6, z + 1.5, 0, 0.08, 0, -side * 0.12);
        kit.gem("glow", 0xf2b544, 0.22, 0.32, 0.22, side * 6.9, 1.5, z + 1.5, 0);
      }
    }
  }
  // Distant canopy clusters along mesas.
  for (let i = 0; i < 42; i++) {
    const side = i % 2 ? 1 : -1;
    const tx = side * (26 + rng() * 44);
    const tz = -15 - rng() * 235;
    const h = 11 + rng() * 14;
    kit.cyl("matte", 0x563926, 0.7, 1.1, h, tx, h * 0.5, tz, 6);
    kit.gem("matte", 0x2a6636, 4.6 + rng() * 2.5, 1.8, 4.6 + rng() * 2.5, tx, h + 0.4, tz, 0, 0, rng() * 3, 0, 0x55a84e);
  }
  // Amber glowing fern-pool geodes along flanks.
  for (const [px, pz] of [[-12.5, -42], [13.2, -78], [-11.8, -126], [12.4, -168]]) {
    kit.cyl("glow", 0x4de0c6, 2.9, 3.2, 0.18, px, 0.06, pz, 10);
    kit.ring("matte", 0x6e5345, 3.1, 0.48, px, 0.18, pz, PI / 2, 0, 0, TAU, 12, 5);
  }

  kit.build(root, mats);

  // --- HERO LANDMARK: Colossal Brachiosaurus Pair (z = -92) ---
  // Left sauropod's sweeping neck arches gracefully HIGH overhead (y = 14.8..20.5m).
  const sauropods = [];
  const makeSauropod = (side, zPos, neckOver) => {
    const g = new T.Group();
    g.position.set(side * 13.5, 0, zPos);
    const k = createKit(disposer, rng);
    k.gem("matteCast", 0x65874a, 3.2, 3.0, 5.4, 0, 6.2, 0, 1, 0, 0, 0, 0x89ad5e);
    k.gem("matte", 0xc9b980, 2.4, 1.6, 4.0, 0, 4.8, 0, 1);
    for (const [lx, lz] of [[-1.6, -2.6], [1.6, -2.6], [-1.7, 2.6], [1.7, 2.6]]) {
      k.limb("matteCast", 0x56743d, 0.85, 1.05, lx, 0, lz, lx, 5.2, lz, 7);
    }
    k.limb("matteCast", 0x65874a, 1.25, 0.32, 0, 6.0, 4.4, side * 1.5, 4.2, 12.2, 7);
    k.build(g, mats);
    const neck = new T.Group();
    neck.position.set(0, 7.6, -3.4);
    const nk = createKit(disposer, rng);
    if (neckOver) {
      // Arches upward and across high above the road: lowest point >= 14.5m over lane!
      nk.limb("matteCast", 0x65874a, 1.55, 1.0, 0, 0, 0, -side * 5.0, 8.2, -1.5, 8, 0x8fb562);
      nk.limb("matteCast", 0x7da054, 1.0, 0.72, -side * 5.0, 8.2, -1.5, -side * 13.8, 9.6, -2.0, 8, 0x99bf68);
      nk.gem("matteCast", 0x8fb562, 1.15, 0.9, 1.65, -side * 14.8, 9.8, -2.0, 1, 0, -side * 1.2);
      nk.gem("glow", 0xffe06b, 0.2, 0.2, 0.2, -side * 14.6, 10.1, -1.1, 0);
      nk.gem("glow", 0xffe06b, 0.2, 0.2, 0.2, -side * 14.6, 10.1, -2.9, 0);
      nk.gem("matte", 0xa8c96b, 0.6, 0.85, 0.9, -side * 14.2, 10.7, -2.0, 0);
    } else {
      nk.limb("matteCast", 0x5c7c44, 1.45, 0.92, 0, 0, 0, -side * 2.5, 9.8, -2.5, 8, 0x82a658);
      nk.gem("matteCast", 0x82a658, 1.05, 0.8, 1.45, -side * 2.9, 10.2, -3.4, 1);
      nk.gem("matte", 0xa0c264, 0.55, 0.7, 0.7, -side * 2.6, 10.9, -3.2, 0);
    }
    nk.build(neck, mats);
    g.add(neck);
    root.add(g);
    sauropods.push({ g, neck, phase: side > 0 ? 1.7 : 0 });
  };
  makeSauropod(-1, -92, true);
  makeSauropod(1, -104, false);

  // --- CHOREOGRAPHED EVENT: THE STAMPEDE HERD (14 articulated dinosaurs) ---
  const herd = [];
  const makeHerdDino = (type, bodyCol, accentCol) => {
    const g = new T.Group();
    const bk = createKit(disposer, rng);
    if (type === "trike") {
      bk.gem("matteCast", bodyCol, 1.25, 1.05, 2.0, 0, 1.55, 0, 1, 0, 0, 0, accentCol);
      bk.gem("matteCast", accentCol, 1.5, 1.35, 0.45, 0, 1.9, -1.9, 0, -0.35, 0, 0);
      bk.gem("matteCast", bodyCol, 0.85, 0.75, 1.05, 0, 1.65, -2.4, 0);
      bk.cone("matteCast", 0xf2e4c4, 0.16, 1.4, -0.62, 2.35, -2.7, 6, -1.15, 0, 0.18);
      bk.cone("matteCast", 0xf2e4c4, 0.16, 1.4, 0.62, 2.35, -2.7, 6, -1.15, 0, -0.18);
      bk.cone("matteCast", 0xf2e4c4, 0.12, 0.65, 0, 1.9, -3.25, 6, -0.8, 0, 0);
      bk.limb("matteCast", bodyCol, 0.48, 0.16, 0, 1.4, 1.6, 0, 0.9, 3.8, 6);
    } else if (type === "stego") {
      bk.gem("matteCast", bodyCol, 1.1, 1.25, 2.2, 0, 1.75, 0, 1);
      bk.limb("matteCast", bodyCol, 0.55, 0.35, 0, 1.4, -1.8, 0, 1.2, -3.2, 6);
      bk.gem("matteCast", bodyCol, 0.42, 0.4, 0.65, 0, 1.2, -3.5, 0);
      bk.limb("matteCast", bodyCol, 0.46, 0.14, 0, 1.45, 1.8, 0, 1.15, 4.3, 6);
      for (let p = 0; p < 5; p++) {
        const pz = -1.6 + p * 0.8;
        const ph = 0.65 + (p === 2 ? 0.5 : p === 1 || p === 3 ? 0.3 : 0);
        bk.box("matteCast", accentCol, 0.18, ph, 0.55, (p % 2 ? 0.28 : -0.28), 2.75 + ph * 0.35, pz, 0.2, 0, 0);
      }
    } else {
      // Agile Raptor / crested runner
      bk.gem("matteCast", bodyCol, 0.65, 0.72, 1.45, 0, 1.55, 0, 1, -0.15, 0, 0, accentCol);
      bk.limb("matteCast", bodyCol, 0.32, 0.22, 0, 1.85, -1.0, 0, 2.45, -2.1, 6);
      bk.gem("matteCast", bodyCol, 0.35, 0.3, 0.75, 0, 2.45, -2.5, 0);
      bk.cone("matteCast", accentCol, 0.14, 0.75, 0, 2.8, -2.1, 5, 0.9, 0, 0);
      bk.limb("matteCast", bodyCol, 0.3, 0.08, 0, 1.5, 1.1, 0, 1.65, 3.9, 6);
    }
    bk.build(g, mats);
    const legs = [];
    const legOffsets = type === "raptor"
      ? [[-0.45, 1.25, -0.15], [0.45, 1.25, -0.15]]
      : [[-0.78, 1.2, -1.1], [0.78, 1.2, -1.1], [-0.78, 1.2, 1.1], [0.78, 1.2, 1.1]];
    for (const [lx, ly, lz] of legOffsets) {
      const lg = new T.Group();
      lg.position.set(lx, ly, lz);
      const lk = createKit(disposer, rng);
      const w = type === "raptor" ? 0.22 : 0.38;
      lk.cyl("matteCast", bodyCol, w, w * 0.85, ly + 0.1, 0, -ly * 0.5, 0, 6);
      lk.build(lg, mats);
      g.add(lg);
      legs.push(lg);
    }
    return { g, legs };
  };

  const palette = [
    ["trike", 0xb85c38, 0xe8a854],
    ["stego", 0x4b7d59, 0xf2b538],
    ["raptor", 0x2f7d6e, 0xf0783c],
    ["trike", 0x99493d, 0xdca064],
    ["raptor", 0x70589c, 0x3de0b8],
    ["stego", 0x3c6978, 0xff9440],
  ];
  for (let i = 0; i < 14; i++) {
    const side = i % 2 ? 1 : -1;
    const spec = palette[i % palette.length];
    const dObj = makeHerdDino(spec[0], spec[1], spec[2]);
    const scale = spec[0] === "raptor" ? 0.85 + rng() * 0.3 : 0.78 + rng() * 0.28;
    dObj.g.scale.setScalar(scale);
    root.add(dObj.g);
    herd.push({
      ...dObj,
      side,
      laneX: side * (7.9 + (i % 4) * 2.55 + rng() * 0.6),
      zOffset: -18 - i * 11.2,
      phase: rng() * TAU,
      speed: 0.72 + (i % 3) * 0.14,
      strideFreq: spec[0] === "raptor" ? 11.5 : 8.2,
    });
  }

  // --- CLIMAX HERO: Colossal T-Rex bursting alongside at d=120..180 ---
  const rex = new T.Group();
  const rk = createKit(disposer, rng);
  rk.gem("matteCast", 0x7c2d2c, 1.85, 2.25, 3.6, 0, 4.9, 0, 1, -0.25, 0, 0, 0xa84336);
  rk.gem("matte", 0xd8b08a, 1.3, 1.25, 2.5, 0, 4.0, -0.3, 1);
  rk.limb("matteCast", 0x7c2d2c, 1.15, 0.28, 0, 4.9, 2.6, 0, 4.4, 9.8, 7);
  rk.limb("matteCast", 0x8f3430, 1.15, 0.92, 0, 5.7, -2.5, 0, 6.9, -4.4, 7);
  // Tiny arms
  rk.limb("matteCast", 0x8f3430, 0.24, 0.14, -1.25, 4.5, -2.1, -1.35, 3.6, -3.2, 5);
  rk.limb("matteCast", 0x8f3430, 0.24, 0.14, 1.25, 4.5, -2.1, 1.35, 3.6, -3.2, 5);
  rk.build(rex, mats);
  // Upper head & hinged roaring jaw
  const rexHead = new T.Group();
  rexHead.position.set(0, 6.9, -4.3);
  const rhk = createKit(disposer, rng);
  rhk.box("matteCast", 0x99352e, 2.1, 1.5, 3.2, 0, 0.55, -1.4);
  rhk.box("matteCast", 0x6b2220, 2.3, 0.5, 1.4, 0, 1.3, -0.8);
  rhk.gem("glow", 0xffcc29, 0.26, 0.26, 0.26, -0.95, 0.85, -1.2, 0);
  rhk.gem("glow", 0xffcc29, 0.26, 0.26, 0.26, 0.95, 0.85, -1.2, 0);
  for (let tIdx = 0; tIdx < 4; tIdx++) {
    rhk.cone("matte", 0xf7f0dc, 0.14, 0.52, -0.78, -0.35, -1.5 - tIdx * 0.45, 4, PI, 0, 0);
    rhk.cone("matte", 0xf7f0dc, 0.14, 0.52, 0.78, -0.35, -1.5 - tIdx * 0.45, 4, PI, 0, 0);
  }
  rhk.build(rexHead, mats);
  const rexJaw = new T.Group();
  rexJaw.position.set(0, -0.15, -0.2);
  const rjk = createKit(disposer, rng);
  rjk.box("matteCast", 0x692323, 1.7, 0.6, 2.7, 0, -0.2, -1.2);
  rjk.box("glow", 0xd93838, 1.25, 0.22, 1.8, 0, 0.12, -1.1);
  rjk.build(rexJaw, mats);
  rexHead.add(rexJaw);
  rex.add(rexHead);
  const rexLegs = [];
  for (const lx of [-1.45, 1.45]) {
    const lg = new T.Group();
    lg.position.set(lx, 4.3, 0.2);
    const lk = createKit(disposer, rng);
    lk.gem("matteCast", 0x7c2d2c, 0.85, 1.45, 1.05, 0, -1.0, 0, 0);
    lk.cyl("matteCast", 0x652323, 0.55, 0.42, 2.6, 0, -2.8, 0.25, 6);
    lk.box("matteCast", 0x4b1818, 1.05, 0.45, 1.75, 0, -4.05, -0.25);
    lk.build(lg, mats);
    rex.add(lg);
    rexLegs.push(lg);
  }
  rex.position.set(10.8, 0, -142);
  root.add(rex);

  // --- AMBIENT: 6 Soaring Pterosaurs overhead (y = 16..27m) ---
  const pteroGeoL = prepGeo(new T.BoxGeometry(3.2, 0.12, 1.1), 0x8f5b3a, 0xc78449);
  pteroGeoL.translate(-1.6, 0, 0);
  disposer.geo(pteroGeoL);
  const pteroGeoR = prepGeo(new T.BoxGeometry(3.2, 0.12, 1.1), 0x8f5b3a, 0xc78449);
  pteroGeoR.translate(1.6, 0, 0);
  disposer.geo(pteroGeoR);
  const pteroBodyGeo = prepGeo(new T.ConeGeometry(0.42, 2.6, 5).rotateX(-PI / 2), 0x70432b, 0xba7c43);
  disposer.geo(pteroBodyGeo);
  const pteros = [];
  for (let i = 0; i < 6; i++) {
    const pg = new T.Group();
    const body = new T.Mesh(pteroBodyGeo, mats.matte.mat);
    const wl = new T.Mesh(pteroGeoL, mats.matte.mat);
    const wr = new T.Mesh(pteroGeoR, mats.matte.mat);
    pg.add(body, wl, wr);
    root.add(pg);
    pteros.push({
      g: pg,
      wl,
      wr,
      cz: -35 - i * 31,
      rx: 18 + (i % 3) * 9,
      rz: 16 + (i % 2) * 8,
      y: 17.5 + (i % 3) * 4.2,
      speed: 0.42 + (i % 3) * 0.11,
      phase: i * 1.17,
    });
  }

  // --- PARTICLES: Stampede Dust Plumes (64) + Volcano Smoke & Pollen (72) ---
  const puffGeo = disposer.geo(new T.IcosahedronGeometry(1, 0));
  const dustMat = disposer.mat(
    new T.MeshBasicMaterial({ color: 0xdec090, transparent: true, opacity: 0.52, depthWrite: false }),
  );
  const dustCount = 64;
  const dust = new T.InstancedMesh(puffGeo, dustMat, dustCount);
  dust.frustumCulled = false;
  root.add(dust);

  const sporeMat = disposer.mat(new T.MeshBasicMaterial({ color: 0xffd27a }));
  const moteCount = 72;
  const motes = new T.InstancedMesh(puffGeo, sporeMat, moteCount);
  motes.frustumCulled = false;
  root.add(motes);

  // Volcano smoke plumes high above exit.
  const smokeMat = disposer.mat(
    new T.MeshBasicMaterial({ color: 0x5c4a46, transparent: true, opacity: 0.55, depthWrite: false }),
  );
  const smokeCount = 18;
  const smoke = new T.InstancedMesh(puffGeo, smokeMat, smokeCount);
  smoke.frustumCulled = false;
  root.add(smoke);

  function update(d, t) {
    // Sauropods gently sway overhead necks.
    for (let i = 0; i < sauropods.length; i++) {
      const s = sauropods[i];
      s.neck.rotation.z = sin(t * 0.85 + s.phase) * 0.045;
      s.neck.rotation.x = cos(t * 0.65 + s.phase) * 0.04;
    }

    // Stampede herd thunders forward parallel to the lane (strictly |x| >= 7.5).
    const stampedeDrive = clamp(d, -20, 220);
    for (let i = 0; i < herd.length; i++) {
      const h = herd[i];
      const travel = stampedeDrive * h.speed + ((t * 9.5 + h.phase * 10) % 210);
      const z = -((travel + abs(h.zOffset)) % 204) - 4;
      const stride = t * h.strideFreq + h.phase;
      const bounce = abs(sin(stride)) * 0.42;
      h.g.position.set(h.laneX + sin(t * 1.4 + h.phase) * 0.45, bounce, z);
      h.g.rotation.x = sin(stride) * 0.07;
      h.g.rotation.y = sin(t * 1.4 + h.phase) * 0.06;
      for (let l = 0; l < h.legs.length; l++) {
        const opp = l === 1 || l === 2 ? PI : 0;
        h.legs[l].rotation.x = sin(stride + opp) * 0.62;
      }

      // 4 dust puffs trailing each dino.
      for (let p = 0; p < 4 && i * 4 + p < dustCount; p++) {
        const u = ((t * 2.2 + p * 0.25 + h.phase) % 1);
        const sc = 0.55 + u * 1.9;
        dummy.position.set(
          h.g.position.x + sin(p * 3.1 + i) * 0.9,
          0.35 + u * 1.65,
          z + 2.2 + u * 6.5,
        );
        dummy.rotation.set(u * 2, u * 1.3, 0);
        dummy.scale.set(sc * 1.15, sc * 0.68, sc * 1.15);
        dummy.updateMatrix();
        dust.setMatrixAt(i * 4 + p, dummy.matrix);
      }
    }
    dust.instanceMatrix.needsUpdate = true;

    // Climax T-Rex runs parallel alongside the lane during d=112..185 (outside x=9.5+).
    const rexProg = smooth(100, 178, d);
    const rexZ = lerp(-134, -176, rexProg);
    const rexStride = t * 6.4;
    const rexX = 10.6 - sin(rexProg * PI) * 1.1; // stays >= 9.5m away from center
    rex.position.set(rexX, abs(sin(rexStride)) * 0.65, rexZ);
    rex.rotation.y = 0.14 + sin(t * 2.3) * 0.08;
    rex.rotation.x = -0.06 + sin(rexStride) * 0.06;
    rexLegs[0].rotation.x = sin(rexStride) * 0.65;
    rexLegs[1].rotation.x = sin(rexStride + PI) * 0.65;
    const roar = pow(0.5 + 0.5 * sin(t * 3.6), 2);
    rexJaw.rotation.x = 0.12 + roar * 0.48;
    rexHead.rotation.z = sin(t * 2.1) * 0.12;

    // Soaring pterosaurs overhead.
    for (let i = 0; i < pteros.length; i++) {
      const p = pteros[i];
      const ang = t * p.speed + p.phase;
      const px = sin(ang) * p.rx;
      const pz = p.cz + cos(ang) * p.rz;
      const py = p.y + sin(ang * 2.0) * 1.8;
      p.g.position.set(px, py, pz);
      p.g.rotation.y = Math.atan2(cos(ang) * p.rx, -sin(ang) * p.rz) + PI;
      const flap = sin(t * 6.2 + p.phase) * 0.55;
      p.wl.rotation.z = flap;
      p.wr.rotation.z = -flap;
    }

    // Golden sunlit pollen / dust motes drifting across corridor.
    for (let i = 0; i < moteCount; i++) {
      const side = i % 2 ? 1 : -1;
      const u = (t * 0.28 + i * 0.137) % 1;
      const mz = -((i * 3.1 + t * 5.0) % 210);
      dummy.position.set(
        side * (7.2 + ((i * 2.7) % 14)) + sin(t + i) * 0.65,
        1.2 + u * 11.0,
        mz,
      );
      dummy.rotation.set(0, t + i, 0);
      const sc = 0.08 + (i % 3) * 0.04;
      dummy.scale.setScalar(sc);
      dummy.updateMatrix();
      motes.setMatrixAt(i, dummy.matrix);
    }
    motes.instanceMatrix.needsUpdate = true;

    // Volcano ash plumes rising over the horizon.
    for (let i = 0; i < smokeCount; i++) {
      const isLeft = i < 9;
      const idx = isLeft ? i : i - 9;
      const u = (t * 0.12 + idx / 9) % 1;
      dummy.position.set(
        (isLeft ? -58 : 72) + u * 18 + sin(t * 0.7 + i) * 4,
        (isLeft ? 74 : 90) + u * 48,
        (isLeft ? -310 : -335) + cos(t * 0.5 + i) * 4,
      );
      const sc = 6 + u * 19;
      dummy.scale.set(sc * 1.3, sc * 0.85, sc);
      dummy.rotation.set(u, t * 0.2 + i, 0);
      dummy.updateMatrix();
      smoke.setMatrixAt(i, dummy.matrix);
    }
    smoke.instanceMatrix.needsUpdate = true;
  }

  // Initialize once so t=0 pose looks great immediately.
  update(0, 0);
  return {
    group: root,
    update,
    reset() {
      update(0, 0);
    },
    dispose() {
      disposer.dispose(root);
    },
  };
}

// ===========================================================================
// 1: GIANT JUNGLE — "GIANT SWINGING PLANTS"
// ===========================================================================
function buildGiantJungle(disposer) {
  const rng = makeRng(200202);
  const root = new T.Group();
  root.name = "wildride-jungle";
  const mats = makeMatSet(disposer);
  const kit = createKit(disposer, rng);
  const dummy = new T.Object3D();

  // Lush moss jungle floor & rising misty mountain ridges.
  for (const side of [-1, 1]) {
    kit.groundStrip(
      "matte",
      side,
      6.0,
      235,
      115,
      -370,
      16,
      30,
      (wx, wz, off) => {
        if (off < 2.2) return 0;
        const trench = -sin(clamp((off - 2.2) / 10, 0, 1) * PI) * 0.85;
        const hills = smooth(14, 72, off) * (6 + 18 * (0.5 + 0.5 * sin(wz * 0.032 + side)));
        const peak = smooth(55, 160, off) * (16 + 24 * (0.5 + 0.5 * cos(wz * 0.017 - side)));
        return max(-0.9, trench + hills + peak);
      },
      (wx, wy, wz, off) => {
        if (off < 2.4) return 0x2f6b36;
        if (wy < -0.3) return 0x16422b;
        if (wy > 22) return 0x274d3d;
        if (wy > 10) return 0x2a6939;
        return sin(wz * 0.14 + wx * 0.1) > 0.25 ? 0x3ea14d : 0x1f5932;
      },
    );
    kit.box("matte", 0x1d4a28, 0.2, 0.7, 320, side * 6.08, -0.35, -104);
  }

  // Distant emerald peaks + towering silver waterfalls beyond exit.
  for (const [mx, mz, mr, mh] of [[-78, -305, 58, 96], [82, -315, 62, 108], [0, -345, 76, 84]]) {
    kit.cone("matte", 0x1f4f38, mr, mh, mx, mh * 0.5 - 4, mz, 9, 0, 0.4, 0, 0x3f8f54);
  }
  const waterfallMat = disposer.mat(
    new T.MeshBasicMaterial({ color: 0x9ef0ff, transparent: true, opacity: 0.72, side: T.DoubleSide }),
  );
  const waterfalls = [];
  for (const [wx, wz, wh] of [[-52, -268, 72], [58, -278, 78]]) {
    const g = disposer.geo(new T.PlaneGeometry(11, wh));
    const m = new T.Mesh(g, waterfallMat);
    m.position.set(wx, wh * 0.46, wz);
    m.rotation.y = wx < 0 ? 0.3 : -0.3;
    root.add(m);
    waterfalls.push(m);
  }

  // Entry & exit gnarled mahogany temple-vine arches (crown >= 14.2m).
  const buildVineArch = (az) => {
    for (const side of [-1, 1]) {
      kit.limb("matteCast", 0x52311d, 1.5, 0.9, side * 9.5, -0.5, az, side * 8.2, 13.8, az, 7, 0x6b4328);
      kit.limb("matte", 0x3b2213, 0.5, 0.25, side * 12.2, 0, az + 1.5, side * 8.6, 5.2, az, 6);
      // Giant glowing turquoise orchids on arch trunks.
      kit.gem("glow", 0x2df0c8, 0.55, 0.45, 0.45, side * 7.5, 4.8, az + 0.8, 0);
      kit.gem("glow", 0xf24b7c, 0.48, 0.42, 0.42, side * 7.8, 7.6, az + 0.7, 0);
    }
    kit.arch("matteCast", 0x5e3820, 0x358f45, 8.6, 6.2, 1.4, 2.2, az, 12, 13.8);
    kit.arch("matte", 0x2f8c44, 0x62cc4f, 9.2, 6.9, 1.0, 3.6, az, 12, 14.4);
  };
  buildVineArch(-5);
  buildVineArch(-203);

  // Colossal kapok trees, buttress roots, giant elephant-ear leaves & glowing mushrooms.
  for (let z = -14; z >= -196; z -= 13) {
    for (const side of [-1, 1]) {
      const tx = side * (11.5 + rng() * 11);
      const h = 21 + rng() * 15;
      kit.limb("matteCast", 0x593420, 1.6 + rng() * 0.6, 0.85, tx, -0.5, z, tx - side * 1.4, h, z, 7, 0x422515);
      // Buttress flare roots reaching toward shoulder (never inside |x| < 6.6).
      kit.limb("matte", 0x4d2c1a, 0.7, 0.28, tx - side * 2.8, 0, z + 1.2, tx - side * 0.4, 4.2, z, 5);
      kit.limb("matte", 0x4d2c1a, 0.7, 0.28, tx + side * 2.5, 0, z - 1.8, tx + side * 0.4, 4.5, z, 5);
      // Huge overhead canopy boughs meeting high above (y >= 17m).
      kit.gem("matte", 0x206136, 6.4 + rng() * 3.2, 2.8, 6.2 + rng() * 2.5, tx - side * 3.2, h, z, 1, 0, rng(), 0, 0x6ed44e);
      if (rng() > 0.42) {
        kit.gem("matte", 0x2c7a3e, 5.2, 2.2, 4.8, tx - side * 7.8, h + 1.6, z + 1.5, 0, 0, rng(), 0, 0x8de058);
      }

      // Trackside giant glowing toadstools & monstera ferns (strictly |x| >= 8.4).
      const mx = side * (8.6 + rng() * 2.5);
      if (rng() > 0.42) {
        const mh = 2.0 + rng() * 3.1;
        const mr = 1.2 + rng() * 1.3;
        kit.cyl("matte", 0xe8ddc2, 0.28, 0.42, mh, mx, mh * 0.5, z + 2, 6);
        kit.cone("matte", rng() > 0.5 ? 0xe03d61 : 0x22b89a, mr, mr * 0.65, mx, mh + mr * 0.22, z + 2, 8, 0, 0, 0, 0xffd066);
        kit.gem("glow", 0xfff2a8, 0.16, 0.14, 0.16, mx + mr * 0.45, mh + 0.25, z + 2.35, 0);
      } else {
        for (let f = 0; f < 5; f++) {
          const fa = (f / 5) * TAU + rng();
          kit.gem("matte", 0x389c4c, 0.72, 0.14, 1.85, mx + sin(fa) * 1.1, 0.8 + rng() * 0.8, z - 2 + cos(fa) * 1.1, 0, 0.35, fa, 0, 0x7ede57);
        }
      }
    }
  }

  // Ancient stepped stone jungle temple ruins (z = -74 right, z = -152 left).
  const buildTemple = (side, tz) => {
    const tx = side * 19.5;
    for (let s = 0; s < 5; s++) {
      const w = 13 - s * 2.1;
      kit.box("matteCast", s % 2 ? 0x5c685e : 0x6f7d6e, w, 2.5, w, tx, 1.2 + s * 2.4, tz);
    }
    kit.box("matte", 0x4b574c, 4.2, 4.4, 2.4, tx - side * 5.2, 11.4, tz);
    kit.gem("glow", 0x30f2cc, 0.6, 0.6, 0.4, tx - side * 6.4, 12.2, tz + 1.0, 0);
    kit.gem("glow", 0x30f2cc, 0.6, 0.6, 0.4, tx - side * 6.4, 12.2, tz - 1.0, 0);
    kit.ring("matte", 0xe8b546, 2.1, 0.38, tx - side * 6.2, 14.5, tz, 0, PI / 2, 0);
  };
  buildTemple(1, -74);
  buildTemple(-1, -152);

  // Subtle dappled golden sun-shafts high overhead (never obscuring rider).
  const shaftGeo = disposer.geo(new T.CylinderGeometry(1.4, 6.2, 26, 8, 1, true));
  const shaftMat = disposer.mat(
    new T.MeshBasicMaterial({ color: 0xe6ff9e, transparent: true, opacity: 0.08, side: T.DoubleSide, depthWrite: false, blending: T.AdditiveBlending }),
  );
  for (let i = 0; i < 6; i++) {
    const sm = new T.Mesh(shaftGeo, shaftMat);
    sm.position.set((i % 2 ? 1 : -1) * 9.5, 19, -28 - i * 31);
    sm.rotation.z = (i % 2 ? -0.35 : 0.35);
    root.add(sm);
  }

  kit.build(root, mats);

  // --- CHOREOGRAPHED EVENT 1: 8 GIANT SWINGING VINE-BULB PENDULUMS ---
  // Pivot at (0, 22.0, z), cord 7.4m + bulb radius 1.65m => lowest point y = 12.95m!
  // Strictly clears the 12m headroom box while swooping dramatically across the sky.
  const pendulums = [];
  const archSupports = createKit(disposer, rng);
  for (let i = 0; i < 8; i++) {
    const pz = -24 - i * 22.5;
    // Giant arching branch supporting each pendulum pivot.
    archSupports.arch("matteCast", 0x56321b, 0x3b9644, 11.8, 7.2, 1.35, 1.4, pz, 12, 15.2);
    const pivot = new T.Group();
    pivot.position.set(0, 22.0, pz);
    const pk = createKit(disposer, rng);
    pk.cyl("matte", 0x357d3b, 0.24, 0.3, 7.4, 0, -3.7, 0, 6);
    pk.gem("matteCast", i % 2 ? 0xd92e5f : 0xe08f24, 1.55, 1.65, 1.55, 0, -7.4, 0, 1, 0, 0, 0, 0xffd54a);
    pk.gem("glow", 0x2ef7c8, 0.55, 0.55, 0.55, 0, -7.4, 1.45, 0);
    pk.gem("glow", 0x2ef7c8, 0.55, 0.55, 0.55, 0, -7.4, -1.45, 0);
    for (let s = 0; s < 6; s++) {
      const a = (s / 6) * TAU;
      pk.cone("matte", 0x8be04c, 0.28, 1.5, cos(a) * 1.55, -7.4, sin(a) * 1.55, 5, 0, 0, -cos(a) * 1.2);
    }
    pk.build(pivot, mats);
    root.add(pivot);
    pendulums.push({ pivot, pz, phase: i * 0.88, freq: 1.55 + (i % 3) * 0.22 });
  }
  archSupports.build(root, mats);

  // --- CHOREOGRAPHED EVENT 2: 10 SNAPPING FLANK FLYTRAP PLANTS ---
  // Anchored at |x| = 11.2..12.4; leaning stops safely outside |x| >= 6.2!
  const flytraps = [];
  for (let i = 0; i < 10; i++) {
    const side = i % 2 ? 1 : -1;
    const fz = -18 - i * 18.8;
    const base = new T.Group();
    base.position.set(side * (11.2 + (i % 3) * 0.6), 0, fz);
    const sk = createKit(disposer, rng);
    sk.gem("matte", 0x2e823d, 1.8, 0.42, 1.8, 0, 0.2, 0, 0);
    sk.limb("matteCast", 0x3b9c48, 0.58, 0.38, 0, 0, 0, -side * 0.8, 4.8, 0, 7, 0x6dd14f);
    sk.build(base, mats);

    const head = new T.Group();
    head.position.set(-side * 0.8, 4.8, 0);
    head.rotation.y = side > 0 ? PI / 2 : -PI / 2;
    const jawTop = new T.Group();
    const jawBot = new T.Group();
    const jt = createKit(disposer, rng);
    jt.gem("matteCast", 0x42ad4a, 1.45, 0.55, 1.65, 0, 0.35, -1.2, 1, 0, 0, 0, 0xe83b66);
    jt.gem("glow", 0xff527a, 1.15, 0.2, 1.35, 0, 0.05, -1.25, 0);
    for (let tIdx = -2; tIdx <= 2; tIdx++) {
      jt.cone("matte", 0xfff3d6, 0.14, 0.55, tIdx * 0.46, -0.25, -2.55, 4, PI, 0, 0);
    }
    jt.build(jawTop, mats);
    const jb = createKit(disposer, rng);
    jb.gem("matteCast", 0x3b9c42, 1.45, 0.52, 1.65, 0, -0.35, -1.2, 1, 0, 0, 0, 0xe83b66);
    jb.gem("glow", 0xff527a, 1.15, 0.2, 1.35, 0, -0.05, -1.25, 0);
    for (let tIdx = -2; tIdx <= 2; tIdx++) {
      jb.cone("matte", 0xfff3d6, 0.14, 0.55, tIdx * 0.46, 0.25, -2.55, 4);
    }
    jb.build(jawBot, mats);
    head.add(jawTop, jawBot);
    base.add(head);
    root.add(base);
    flytraps.push({ base, head, jawTop, jawBot, side, fz, phase: i * 0.7 });
  }

  // --- AMBIENT: 9 Luminous Morpho Butterflies + 84 Bioluminescent Spores ---
  const wingGeoL = disposer.geo(new T.BoxGeometry(0.95, 0.04, 0.7));
  wingGeoL.translate(-0.48, 0, 0);
  const wingGeoR = disposer.geo(new T.BoxGeometry(0.95, 0.04, 0.7));
  wingGeoR.translate(0.48, 0, 0);
  const wingMat = disposer.mat(new T.MeshBasicMaterial({ color: 0x38d8ff, side: T.DoubleSide }));
  const butterflies = [];
  for (let i = 0; i < 9; i++) {
    const bg = new T.Group();
    const wl = new T.Mesh(wingGeoL, wingMat);
    const wr = new T.Mesh(wingGeoR, wingMat);
    bg.add(wl, wr);
    root.add(bg);
    butterflies.push({
      g: bg,
      wl,
      wr,
      side: i % 2 ? 1 : -1,
      zBase: -16 - i * 21,
      phase: i * 1.4,
    });
  }

  const sporeGeo = disposer.geo(new T.IcosahedronGeometry(0.14, 0));
  const sporeMat = disposer.mat(new T.MeshBasicMaterial({ color: 0x7effc6 }));
  const sporeCount = 84;
  const spores = new T.InstancedMesh(sporeGeo, sporeMat, sporeCount);
  spores.frustumCulled = false;
  root.add(spores);

  function update(d, t) {
    // Giant overhead vine-bulbs sweep across the sky in a staggered hypnotic wave.
    for (let i = 0; i < pendulums.length; i++) {
      const p = pendulums[i];
      const prox = 1 - smooth(12, 68, abs(p.pz + d));
      const amp = 0.62 + prox * 0.24;
      p.pivot.rotation.z = sin(t * p.freq + p.phase) * amp;
    }

    // Snapping flank flytraps coil, lunge to edge (never < 6.4m), and SNAP as rider passes!
    for (let i = 0; i < flytraps.length; i++) {
      const f = flytraps[i];
      const rel = f.fz + d; // negative ahead, 0 beside, positive behind
      const alert = 1 - smooth(2, 26, abs(rel + 4));
      const snap = smooth(-8, -1, rel) * (1 - smooth(1, 10, rel));
      const lean = sin(t * 2.2 + f.phase) * 0.08 + alert * 0.2;
      f.base.rotation.z = f.side * lean; // leans slightly inward toward lane edge
      const jawOpen = lerp(0.45 + sin(t * 3.0 + f.phase) * 0.14, 0.92, alert) * (1 - snap * 0.94);
      f.jawTop.rotation.x = -jawOpen;
      f.jawBot.rotation.x = jawOpen;
      f.head.rotation.y = (f.side > 0 ? PI / 2 : -PI / 2) + sin(t * 1.6 + f.phase) * 0.18;
    }

    // Butterflies fluttering safely along flanks.
    for (let i = 0; i < butterflies.length; i++) {
      const b = butterflies[i];
      const bx = b.side * (9.2 + sin(t * 1.1 + b.phase) * 1.2 + (i % 3) * 1.4);
      const by = 2.8 + sin(t * 2.2 + b.phase) * 1.4 + (i % 3) * 1.5;
      const bz = b.zBase + cos(t * 0.8 + b.phase) * 3.5;
      b.g.position.set(bx, by, bz);
      b.g.rotation.y = sin(t * 1.7 + b.phase) * 0.8;
      const fl = sin(t * 16 + b.phase) * 0.95;
      b.wl.rotation.z = fl;
      b.wr.rotation.z = -fl;
    }

    // Bioluminescent spores rising lazily.
    for (let i = 0; i < sporeCount; i++) {
      const side = i % 2 ? 1 : -1;
      const u = (t * 0.22 + i * 0.097) % 1;
      dummy.position.set(
        side * (7.4 + ((i * 3.1) % 13)) + sin(t * 1.2 + i) * 0.75,
        0.8 + u * 13.5,
        -((i * 2.48) % 206),
      );
      const sc = 0.6 + sin(t * 3 + i) * 0.35;
      dummy.scale.setScalar(sc);
      dummy.updateMatrix();
      spores.setMatrixAt(i, dummy.matrix);
    }
    spores.instanceMatrix.needsUpdate = true;

    // Subtle shimmer on distant waterfalls.
    for (let i = 0; i < waterfalls.length; i++) {
      waterfalls[i].material.opacity = 0.62 + sin(t * 4.5 + i) * 0.1;
    }
  }

  update(0, 0);
  return {
    group: root,
    update,
    reset() {
      update(0, 0);
    },
    dispose() {
      disposer.dispose(root);
    },
  };
}

// ===========================================================================
// 2: ARCTIC EXPEDITION — "COLLAPSING ICE"
// ===========================================================================
function buildArcticExpedition(disposer) {
  const rng = makeRng(300303);
  const root = new T.Group();
  root.name = "wildride-arctic";
  const mats = makeMatSet(disposer);
  const kit = createKit(disposer, rng);
  const dummy = new T.Object3D();

  // Vast sunlit snowfield, glowing cyan flank crevasses & jagged glacier walls.
  for (const side of [-1, 1]) {
    kit.groundStrip(
      "matte",
      side,
      6.0,
      235,
      115,
      -370,
      18,
      30,
      (wx, wz, off) => {
        if (off < 1.8) return 0;
        // Crevasse trench right outside shoulders (|x| = 8..16).
        const crevasse = -smooth(2.0, 4.5, off) * (1 - smooth(8.5, 12.5, off)) * 2.2;
        const walls = smooth(11.5, 28, off) * (9 + 14 * (0.5 + 0.5 * sin(wz * 0.045 + side)));
        const peaks = smooth(32, 130, off) * (18 + 38 * (0.5 + 0.5 * cos(wz * 0.02 + side * 2)));
        return crevasse + walls + peaks;
      },
      (wx, wy, wz, off) => {
        if (off < 2.2) return 0xe8f4ff;
        if (wy < -1.1) return 0x2ec4f0;
        if (wy < -0.1) return 0x5aa6d6;
        if (wy > 26) return 0xdaf0ff;
        if (wy > 10) return 0x7cb8e0;
        return 0xeef8ff;
      },
    );
    // Glowing cyan ice floor inside flank crevasse.
    kit.box("glow", 0x3ad9ff, 6.2, 0.25, 212, side * 11.4, -1.75, -104);
    kit.box("matte", 0xcce2f5, 0.2, 0.7, 320, side * 6.08, -0.35, -104);
  }

  // Horizon glacial fjord peaks & frozen tilted Expedition Icebreaker Ship!
  for (const [px, pz, pr, ph] of [[-76, -305, 58, 98], [88, -322, 66, 114], [-14, -342, 72, 84]]) {
    kit.cone("matte", 0x99c6e8, pr, ph, px, ph * 0.5 - 4, pz, 7, 0, 0.3, 0, 0xf2faff);
  }
  // Distant stranded icebreaker ship tilted in pack ice.
  const shipX = 52, shipZ = -238;
  kit.box("matte", 0xd94b26, 12, 8, 36, shipX, 4.5, shipZ, 0.08, -0.45, -0.22);
  kit.box("matte", 0x28384d, 12.6, 2.2, 36.4, shipX, 0.9, shipZ, 0.08, -0.45, -0.22);
  kit.box("matte", 0xf2f7fb, 9.5, 9, 12, shipX - 1.5, 11.2, shipZ + 3, 0.08, -0.45, -0.22);
  kit.box("glow", 0xffcb57, 8.2, 1.8, 0.6, shipX - 4.0, 13.8, shipZ + 8.6, 0.08, -0.45, -0.22);
  kit.cyl("matte", 0x3b495c, 1.3, 1.5, 7, shipX + 0.5, 17.5, shipZ - 1, 8, 0.08, -0.45, -0.22);

  // Entry & Exit Rescue-Orange Polar Expedition Gantry Arches (underside >= 13.4m).
  const buildGantry = (az) => {
    for (const side of [-1, 1]) {
      kit.box("metal", 0xff6a22, 1.2, 14.2, 1.2, side * 7.8, 7.1, az);
      kit.box("metal", 0x2b3648, 2.2, 1.2, 2.2, side * 7.8, 0.6, az);
      kit.gem("glow", 0xffbc3b, 0.45, 0.45, 0.45, side * 7.8, 14.6, az, 0);
    }
    kit.box("metal", 0xff6a22, 17.4, 1.1, 1.2, 0, 14.0, az);
    kit.box("matte", 0x253242, 14.8, 0.45, 0.45, 0, 13.45, az);
    for (let f = -2; f <= 2; f++) {
      kit.cone("matte", f % 2 ? 0xffffff : 0xff6a22, 0.45, 1.1, f * 2.4, 15.1, az, 3, 0, 0, PI / 2);
    }
  };
  buildGantry(-5);
  buildGantry(-203);

  // Parked orange Snowcat rig near entrance (-9.6, -14).
  kit.box("matteCast", 0xff6620, 3.2, 1.6, 5.2, -9.6, 1.5, -14);
  kit.box("matteCast", 0xff7f36, 2.6, 1.4, 2.4, -9.6, 2.9, -15.0);
  kit.box("glow", 0x9ef0ff, 2.2, 0.85, 0.25, -9.6, 3.05, -16.22);
  kit.box("metal", 0x263140, 0.9, 1.1, 5.4, -11.3, 0.65, -14);
  kit.box("metal", 0x263140, 0.9, 1.1, 5.4, -7.9, 0.65, -14);
  kit.gem("glow", 0xffea75, 0.3, 0.3, 0.2, -10.5, 1.6, -16.7, 0);
  kit.gem("glow", 0xffea75, 0.3, 0.3, 0.2, -8.7, 1.6, -16.7, 0);

  // Glowing polar research dome tent (x = -16.5, z = -112).
  kit.gem("matteCast", 0xe8f3ff, 5.4, 3.8, 5.4, -17.5, 0.9, -112, 1, 0, 0, 0, 0xff7e33);
  kit.box("glow", 0xffc65c, 2.2, 1.8, 0.6, -12.6, 1.4, -112, 0, PI / 2, 0);

  // Overhead Glacier Ice Arches studded with high icicles (lowest tip >= 12.7m!).
  for (const az of [-46, -104, -162]) {
    kit.arch("gloss", 0x73c2eb, 0xf0f9ff, 11.4, 7.6, 2.4, 4.2, az, 12, 14.0);
    for (let k = -2; k <= 2; k++) {
      const ix = k * 2.1;
      const archY = 14.0 + sqrt(max(0, 1 - (ix / 11.4) ** 2)) * 7.6 - 1.2;
      const ih = min(archY - 12.8, 2.8 + rng() * 1.4);
      if (ih > 0.4) {
        kit.cone("gloss", 0x9ae2ff, 0.45, ih, ix, archY - ih * 0.5, az, 5, PI, 0, 0, 0xe8faff);
      }
    }
  }

  // Expedition marker poles with amber beacons + faceted ice spires along flanks.
  const beacons = [];
  const beaconGeo = disposer.geo(new T.IcosahedronGeometry(0.22, 0));
  const beaconMat = disposer.mat(new T.MeshBasicMaterial({ color: 0xffb838 }));
  for (let z = -12; z >= -196; z -= 14) {
    for (const side of [-1, 1]) {
      kit.cyl("metal", 0xff6a22, 0.14, 0.16, 2.8, side * 6.5, 1.4, z, 6);
      kit.box("matte", 0x1c2530, 0.34, 0.4, 0.34, side * 6.5, 2.2, z);
      const bMesh = new T.Mesh(beaconGeo, beaconMat);
      bMesh.position.set(side * 6.5, 2.95, z);
      root.add(bMesh);
      beacons.push({ m: bMesh, phase: z * 0.13 + side });
      // Faceted glacial crystals lining far side of crevasse.
      const cx = side * (16 + rng() * 10);
      const ch = 6 + rng() * 11;
      kit.cone("gloss", rng() > 0.4 ? 0x5abce6 : 0x9be2ff, 1.8 + rng() * 1.8, ch, cx, ch * 0.45, z + (rng() - 0.5) * 5, 5, 0, rng(), side * 0.12, 0xf2fbff);
    }
  }

  kit.build(root, mats);

  // Spinning radar dish on right cliff ridge (x = +18, z = -66).
  const dishPivot = new T.Group();
  dishPivot.position.set(18.5, 5.2, -66);
  const dk = createKit(disposer, rng);
  dk.cyl("metal", 0x2a3647, 0.7, 1.1, 5.2, 0, -2.6, 0, 7);
  dk.cone("matteCast", 0xf2f7fb, 3.2, 1.6, 0, 0.6, 0, 10, PI / 2 - 0.4, 0, 0, 0xff6a22);
  dk.gem("glow", 0xff4229, 0.32, 0.32, 0.32, 0, 0.9, 1.4, 0);
  dk.build(dishPivot, mats);
  root.add(dishPivot);

  // --- AMBIENT: 3 Sweeping Polar Aurora Ribbons high overhead (y = 26..42m) ---
  const auroraRibbons = [];
  for (let i = 0; i < 3; i++) {
    const ag = disposer.geo(new T.PlaneGeometry(180, 16, 20, 1));
    const am = disposer.mat(
      new T.MeshBasicMaterial({
        color: i === 1 ? 0x8f6bff : 0x30f5b5,
        transparent: true,
        opacity: 0.24,
        side: T.DoubleSide,
        depthWrite: false,
        blending: T.AdditiveBlending,
      }),
    );
    const mesh = new T.Mesh(ag, am);
    mesh.position.set((i - 1) * 18, 34 + i * 4.5, -135 - i * 42);
    mesh.rotation.x = 0.45;
    mesh.rotation.y = (i - 1) * 0.22;
    root.add(mesh);
    auroraRibbons.push({ mesh, phase: i * 1.9, baseY: mesh.position.y });
  }

  // --- CHOREOGRAPHED EVENT: 12 COLLAPSING ICE MONOLITHS + 2 AVALANCHE WALLS ---
  const monoliths = [];
  for (let i = 0; i < 12; i++) {
    const side = i % 2 ? 1 : -1;
    const mz = -28 - i * 14.2;
    const base = new T.Group();
    // Anchored at |x| = 14.4 -> crashes outward into crevasse flank |x| >= 7.2, never crosses +-5.6!
    base.position.set(side * 14.2, -0.4, mz);
    const mk = createKit(disposer, rng);
    const h = 11.5 + rng() * 5.0;
    mk.box("gloss", 0x67bceb, 3.2, h, 4.4, 0, h * 0.5, 0, 0, rng() * 0.3, 0, 0xf0f9ff);
    mk.box("glow", 0x2de6ff, 0.42, h * 0.72, 4.5, -side * 1.25, h * 0.42, 0);
    mk.gem("matte", 0xf2faff, 2.3, 1.3, 2.9, 0, h + 0.3, 0, 0);
    mk.build(base, mats);
    root.add(base);
    monoliths.push({ base, side, mz, h, phase: i * 0.9 });
  }

  // Curling flanking snow avalanche walls (d = 125..205).
  const avWalls = [];
  for (const side of [-1, 1]) {
    const aw = new T.Group();
    const ak = createKit(disposer, rng);
    for (let k = 0; k < 7; k++) {
      const s = 3.2 + (k % 3) * 1.4;
      ak.gem("matte", 0xf0f8ff, s * 1.1, s * 0.9, s * 1.2, side * (k * 2.2), s * 0.65, (k - 3) * 2.1, 1, 0, 0, 0, 0xbbe0f7);
    }
    ak.build(aw, mats);
    root.add(aw);
    avWalls.push({ aw, side });
  }

  // --- PARTICLES: Tumbling Ice Shards (72) + Collapse Powder (48) + Snowflakes (120) ---
  const shardGeo = disposer.geo(new T.OctahedronGeometry(0.48, 0));
  const shardMat = disposer.mat(new T.MeshStandardMaterial({ color: 0x7fdcff, roughness: 0.2, metalness: 0.1, flatShading: true }));
  const shardCount = 72;
  const shards = new T.InstancedMesh(shardGeo, shardMat, shardCount);
  shards.frustumCulled = false;
  root.add(shards);

  const puffGeo = disposer.geo(new T.IcosahedronGeometry(1, 0));
  const puffMat = disposer.mat(new T.MeshBasicMaterial({ color: 0xeef8ff, transparent: true, opacity: 0.58, depthWrite: false }));
  const puffCount = 48;
  const puffs = new T.InstancedMesh(puffGeo, puffMat, puffCount);
  puffs.frustumCulled = false;
  root.add(puffs);

  const flakeGeo = disposer.geo(new T.BoxGeometry(0.16, 0.16, 0.16));
  const flakeMat = disposer.mat(new T.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.85, depthWrite: false }));
  const flakeCount = 120;
  const flakes = new T.InstancedMesh(flakeGeo, flakeMat, flakeCount);
  flakes.frustumCulled = false;
  root.add(flakes);

  function update(d, t) {
    dishPivot.rotation.y = t * 0.9;

    for (let i = 0; i < beacons.length; i++) {
      const b = beacons[i];
      b.m.scale.setScalar(0.8 + pow(0.5 + 0.5 * sin(t * 5.2 + b.phase), 3) * 0.55);
    }

    for (let i = 0; i < auroraRibbons.length; i++) {
      const a = auroraRibbons[i];
      a.mesh.position.y = a.baseY + sin(t * 0.5 + a.phase) * 2.8;
      a.mesh.material.opacity = 0.16 + 0.1 * sin(t * 0.9 + a.phase);
    }

    // Collapsing ice monoliths shudder, crack, and topple safely outward into flank crevasses!
    for (let i = 0; i < monoliths.length; i++) {
      const m = monoliths[i];
      const trig = -m.mz - d; // distance ahead of rider
      const tremor = smooth(44, 18, trig) * (1 - smooth(18, 6, trig));
      const fall = smooth(24, 2, trig);
      // Tilt inward just enough to loom dramatically while plunging into crevasse (tip stays |x| >= 7.2!).
      const tilt = fall * fall * 0.22 * m.side;
      m.base.rotation.z = tilt + sin(t * 36 + m.phase) * tremor * 0.04;
      m.base.position.y = -0.4 - fall * 5.2;

      // 6 tumbling shards per monolith.
      for (let s = 0; s < 6; s++) {
        const idx = i * 6 + s;
        if (fall <= 0.02) {
          dummy.position.set(0, -50, 0);
          dummy.scale.setScalar(0.01);
        } else {
          const u = fall;
          dummy.position.set(
            m.side * (8.4 + s * 1.15 + u * 2.5),
            max(0.25, m.h * 0.45 + (s % 3) * 1.6 - u * u * 9.0),
            m.mz + (s - 2.5) * 1.5,
          );
          dummy.rotation.set(u * 4 + s, u * 3, s);
          dummy.scale.setScalar(0.75 + (s % 2) * 0.65);
        }
        dummy.updateMatrix();
        shards.setMatrixAt(idx, dummy.matrix);
      }

      // 4 billowing snow powder puffs per monolith.
      for (let p = 0; p < 4; p++) {
        const idx = i * 4 + p;
        if (fall <= 0.05) {
          dummy.position.set(0, -50, 0);
          dummy.scale.setScalar(0.01);
        } else {
          const u = clamp((fall - 0.05) / 0.95, 0, 1);
          dummy.position.set(
            m.side * (8.0 + p * 1.8 + sin(p + i) * 0.9),
            0.7 + u * 4.4 + p * 0.35,
            m.mz + (p - 1.5) * 1.8,
          );
          const sc = 0.8 + u * 2.8;
          dummy.scale.set(sc * 1.25, sc * 0.85, sc);
          dummy.rotation.set(0, t + p, 0);
        }
        dummy.updateMatrix();
        puffs.setMatrixAt(idx, dummy.matrix);
      }
    }
    shards.instanceMatrix.needsUpdate = true;
    puffs.instanceMatrix.needsUpdate = true;

    // Climax snow avalanche waves sweeping down outer glacier slopes (|x| >= 15.5).
    const avProg = smooth(112, 204, d);
    for (let i = 0; i < avWalls.length; i++) {
      const a = avWalls[i];
      a.aw.visible = avProg > 0.01;
      a.aw.position.set(
        a.side * lerp(26, 15.8, avProg),
        lerp(12, 0.2, avProg) + sin(t * 9 + i) * 0.3,
        -lerp(116, 198, avProg),
      );
    }

    // Wind-blown snowflakes drifting diagonally.
    for (let i = 0; i < flakeCount; i++) {
      const sx = ((i * 5.73 + t * 14) % 44) - 22;
      const sy = 16 - ((t * 4.2 + i * 1.37) % 16);
      const sz = -((i * 1.78 + t * 6) % 210);
      dummy.position.set(sx, max(0.3, sy), sz);
      dummy.rotation.set(t + i, t * 0.7, i);
      dummy.scale.setScalar(0.75 + (i % 3) * 0.45);
      dummy.updateMatrix();
      flakes.setMatrixAt(i, dummy.matrix);
    }
    flakes.instanceMatrix.needsUpdate = true;
  }

  update(0, 0);
  return {
    group: root,
    update,
    reset() {
      update(0, 0);
    },
    dispose() {
      disposer.dispose(root);
    },
  };
}

// ===========================================================================
// 3: VOLCANO INTERIOR — "ESCAPE ERUPTION"
// ===========================================================================
function buildVolcanoInterior(disposer) {
  const rng = makeRng(400404);
  const root = new T.Group();
  root.name = "wildride-volcano";
  const mats = makeMatSet(disposer);
  const kit = createKit(disposer, rng);
  const dummy = new T.Object3D();

  // Basalt bank shoulders, glowing molten flank rivers & colossal caldera cliffs.
  for (const side of [-1, 1]) {
    kit.groundStrip(
      "matte",
      side,
      6.0,
      235,
      115,
      -370,
      18,
      30,
      (wx, wz, off) => {
        if (off < 1.3) return 0;
        // Deep molten river channel between |x|=7.3 and |x|=22.
        const river = -smooth(1.3, 3.0, off) * (1 - smooth(13.5, 17.5, off)) * 1.2;
        const cliff = smooth(15.5, 30, off) * (18 + 18 * (0.5 + 0.5 * sin(wz * 0.05 + side)));
        const rim = smooth(34, 110, off) * (24 + 28 * (0.5 + 0.5 * cos(wz * 0.024)));
        return river + cliff + rim;
      },
      (wx, wy, wz, off) => {
        if (off < 1.6) return 0x3b2c32;
        if (wy < -0.5) return 0x52160c;
        if (wy > 22) return 0x261d24;
        if (wy > 8) return 0x452d2b;
        return 0x302328;
      },
    );
    kit.box("matte", 0x2a1f24, 0.25, 0.9, 320, side * 6.08, -0.45, -104);
  }

  // Animated glowing molten rivers flanking both sides (|x| = 7.4..21.4).
  const lavaMat = disposer.mat(
    new T.MeshBasicMaterial({ color: 0xff6212 }),
  );
  const lavaRivers = [];
  for (const side of [-1, 1]) {
    const rGeo = disposer.geo(new T.PlaneGeometry(14.5, 290, 4, 24));
    rGeo.rotateX(-PI / 2);
    const rm = new T.Mesh(rGeo, lavaMat);
    rm.position.set(side * 14.5, -0.52, -110);
    root.add(rm);
    lavaRivers.push(rm);
    // Glowing bright lava vein strips along river core.
    const vGeo = disposer.geo(new T.PlaneGeometry(3.8, 290));
    vGeo.rotateX(-PI / 2);
    const vm = new T.Mesh(vGeo, disposer.mat(new T.MeshBasicMaterial({ color: 0xffcc2a })));
    vm.position.set(side * 14.2, -0.48, -110);
    root.add(vm);
  }

  // Distant caldera core & magma waterfalls behind exit.
  kit.cyl("glow", 0xff5a10, 46, 56, 3, 0, -0.8, -295, 14);
  kit.cyl("matte", 0x291c22, 18, 28, 86, 0, 42, -315, 9, 0, 0.4, 0, 0xff7018);
  kit.cyl("glow", 0xffae24, 15, 11, 2.5, 0, 85, -315, 9);

  // Entry jagged obsidian jaws & exit sunlit breakout frame (crown >= 14.6m!).
  const buildObsidianArch = (az, fiery) => {
    for (const side of [-1, 1]) {
      kit.cone("matteCast", 0x261d24, 2.6, 15.8, side * 10.4, 7.9, az, 6, 0, rng(), side * 0.08, fiery ? 0x6e2412 : 0x5c362c);
      kit.box("glow", fiery ? 0xff7b1c : 0xffc65c, 0.35, 11.2, 0.35, side * 7.8, 5.8, az + 0.9);
    }
    kit.arch("matteCast", 0x291d24, fiery ? 0x9c2c12 : 0x70422e, 10.4, 7.6, 2.4, 3.6, az, 12, 14.6);
  };
  buildObsidianArch(-5, true);
  buildObsidianArch(-203, false);

  // Vaulted cavern basalt ribs overhead (underside strictly >= 14.6m!).
  for (let z = -22; z >= -188; z -= 24) {
    kit.arch("matte", 0x2b2026, 0x5c2519, 19.5, 12.8, 3.1, 4.4, z, 12, 15.2);
    // Glowing sulfur cracks along flank ribs.
    for (const side of [-1, 1]) {
      kit.gem("glow", 0xff9d24, 0.5, 1.4, 0.5, side * 16.2, 19.5, z + 2.2, 0);
    }
  }

  // Hexagonal basalt column clusters & glowing sulfur crystals along river rims.
  for (let z = -12; z >= -196; z -= 10) {
    for (const side of [-1, 1]) {
      const cx = side * (22.5 + rng() * 6);
      const ch = 7 + rng() * 16;
      kit.cyl("matte", 0x2d2126, 1.8 + rng() * 0.8, 2.0 + rng() * 0.8, ch, cx, ch * 0.45, z, 6, 0, rng(), 0, 0x59312a);
      // Shoulder lava warning cairns + sulfur crystals (|x| >= 6.6).
      if (rng() > 0.35) {
        kit.cone("glow", rng() > 0.4 ? 0xffae24 : 0xff5a10, 0.32, 1.3 + rng() * 0.8, side * 6.8, 0.6, z + 2, 5);
        kit.gem("matte", 0x3b2a2e, 0.85, 0.55, 0.85, side * 6.9, 0.2, z + 2, 0, 0, rng(), 0, 0x523838, 0.15);
      }
    }
  }

  // Mid-course landmark: Twin Blazing Lava Waterfalls (z = -98).
  const fallMat = disposer.mat(new T.MeshBasicMaterial({ color: 0xff9c24, side: T.DoubleSide }));
  const lavaFalls = [];
  for (const side of [-1, 1]) {
    const fg = disposer.geo(new T.CylinderGeometry(1.15, 2.2, 26, 8, 1, true));
    const fm = new T.Mesh(fg, fallMat);
    fm.position.set(side * 14.2, 12.6, -98);
    root.add(fm);
    lavaFalls.push(fm);
    kit.ring("glow", 0xffe259, 3.1, 0.55, side * 14.2, -0.3, -98, PI / 2, 0, 0, TAU, 12, 5);
  }

  kit.build(root, mats);

  // --- CHOREOGRAPHED EVENT 1: 12 COLLAPSING STALACTITES / BASALT SPIRES ---
  const spires = [];
  for (let i = 0; i < 12; i++) {
    const side = i % 2 ? 1 : -1;
    const sz = -26 - i * 14.8;
    const sg = new T.Group();
    const sx = side * (11.5 + (i % 3) * 1.9);
    sg.position.set(sx, 20.5, sz);
    const sk = createKit(disposer, rng);
    sk.cone("matteCast", 0x2f2126, 1.5, 6.2, 0, -2.5, 0, 6, PI, 0, 0, 0x8f2c14);
    sk.cone("glow", 0xff7b1c, 0.45, 2.2, 0, -5.0, 0, 5, PI, 0, 0);
    sk.build(sg, mats);
    root.add(sg);
    spires.push({ sg, sx, sz, side });
  }

  // --- CHOREOGRAPHED EVENT 2: 6 HIGH-ARCING PYROCLASTIC MAGMA BOMBS ---
  // Lowest height crossing x in [-5.8, 5.8] is strictly >= 14.2m!
  const bombGeo = disposer.geo(new T.IcosahedronGeometry(1.15, 0));
  const bombMat = disposer.mat(new T.MeshBasicMaterial({ color: 0xffa61c }));
  const bombs = [];
  for (let i = 0; i < 6; i++) {
    const bm = new T.Mesh(bombGeo, bombMat);
    root.add(bm);
    bombs.push({ bm, bz: -34 - i * 29, dir: i % 2 ? 1 : -1, phase: i * 1.1 });
  }

  // --- CHOREOGRAPHED EVENT 3: THE CHASING ERUPTION MAGMA WAVE ---
  // Stays safely BEHIND the camera (z = -d + 16..24) while roaring across both flanks!
  const wave = new T.Group();
  wave.name = "eruption-wave";
  const wk = createKit(disposer, rng);
  for (let k = -5; k <= 5; k++) {
    const h = 11.5 + (5 - abs(k)) * 1.45;
    wk.gem("glow", k % 2 ? 0xff5a10 : 0xffaa1c, 3.8, h * 0.52, 4.2, k * 4.4, h * 0.45, abs(k) * 0.6, 1, 0, 0, 0, 0xffe459);
  }
  wk.build(wave, mats);
  root.add(wave);

  // --- AMBIENT: 10 Flank Lava Geysers + 110 Rising Sparks/Embers ---
  const geyserGeo = disposer.geo(new T.ConeGeometry(1.5, 10, 7));
  const geyserMat = disposer.mat(new T.MeshBasicMaterial({ color: 0xff8c1c, transparent: true, opacity: 0.78 }));
  const geyserCount = 10;
  const geysers = new T.InstancedMesh(geyserGeo, geyserMat, geyserCount);
  geysers.frustumCulled = false;
  root.add(geysers);

  const emberGeo = disposer.geo(new T.IcosahedronGeometry(0.18, 0));
  const emberMat = disposer.mat(new T.MeshBasicMaterial({ color: 0xffcc38 }));
  const emberCount = 110;
  const embers = new T.InstancedMesh(emberGeo, emberMat, emberCount);
  embers.frustumCulled = false;
  root.add(embers);

  function update(d, t) {
    // Magma river heat pulse.
    const pulse = 0.5 + 0.5 * sin(t * 2.8);
    lavaMat.color.setRGB(1.0, 0.34 + pulse * 0.14, 0.05 + pulse * 0.04);
    for (let i = 0; i < lavaFalls.length; i++) {
      lavaFalls[i].rotation.y = t * 1.4 + i;
      lavaFalls[i].scale.set(1 + sin(t * 6 + i) * 0.08, 1, 1 + cos(t * 6 + i) * 0.08);
    }

    // Stalactites crack and plummet into the flank lava rivers (|x| >= 11.5).
    for (let i = 0; i < spires.length; i++) {
      const s = spires[i];
      const trig = -s.sz - d;
      const shake = smooth(46, 22, trig) * (1 - smooth(22, 12, trig));
      const drop = smooth(26, 4, trig);
      s.sg.position.set(
        s.sx + sin(t * 42 + i) * shake * 0.3,
        max(-3.5, 20.5 - drop * drop * 25.0),
        s.sz,
      );
      s.sg.rotation.z = drop * 0.35 * s.side;
    }

    // High-arcing pyroclastic magma bombs soaring strictly >= 14.2m over lane!
    for (let i = 0; i < bombs.length; i++) {
      const b = bombs[i];
      const u = (t * 0.42 + b.phase) % 1;
      const bx = lerp(-20 * b.dir, 20 * b.dir, u);
      // Parabola: at u=0,1 => y=10.0; at u=0.5 (x=0) => y=23.5; at |x|=5.8 => y=22.4!
      const by = 10.0 + sin(u * PI) * 13.5;
      b.bm.position.set(bx, by, b.bz);
      b.bm.rotation.set(t * 2.4 + i, t * 1.9, 0);
      b.bm.scale.setScalar(0.95 + sin(t * 8 + i) * 0.14);
    }

    // Eruption magma wave chasing behind the camera (z_cam = -d + 7, wave at -d + 18..25).
    const intensity = smooth(10, 190, d);
    const waveOffset = lerp(28, 17.5, intensity);
    wave.position.set(sin(t * 4.5) * 0.8, -0.4 + sin(t * 6.2) * 0.55 + intensity * 2.4, -d + waveOffset);
    wave.visible = d > -12 && d < 220;

    // Flank lava geysers erupting rhythmically.
    for (let i = 0; i < geyserCount; i++) {
      const side = i % 2 ? 1 : -1;
      const cyc = (t * 0.65 + i * 0.37) % 1;
      const h = pow(sin(cyc * PI), 1.6);
      dummy.position.set(side * (13.8 + (i % 2) * 2.2), h * 4.4 - 0.8, -20 - i * 18.5);
      dummy.scale.set(0.65 + h * 0.55, max(0.05, h * 1.35), 0.65 + h * 0.55);
      dummy.rotation.set(0, t * 2 + i, 0);
      dummy.updateMatrix();
      geysers.setMatrixAt(i, dummy.matrix);
    }
    geysers.instanceMatrix.needsUpdate = true;

    // Rising glowing embers.
    for (let i = 0; i < emberCount; i++) {
      const side = i % 2 ? 1 : -1;
      const u = (t * 0.48 + i * 0.083) % 1;
      dummy.position.set(
        side * (7.2 + ((i * 2.3) % 15)) + sin(t * 2.4 + i) * 1.1,
        0.2 + u * 16.5,
        -((i * 1.92) % 210),
      );
      dummy.scale.setScalar(0.55 + (1 - u) * 0.85);
      dummy.rotation.set(t * 2, i, 0);
      dummy.updateMatrix();
      embers.setMatrixAt(i, dummy.matrix);
    }
    embers.instanceMatrix.needsUpdate = true;
  }

  update(0, 0);
  return {
    group: root,
    update,
    reset() {
      update(0, 0);
    },
    dispose() {
      disposer.dispose(root);
    },
  };
}

// ===========================================================================
// 4: WILD WEST — "RACE WESTERN TRAIN THROUGH CANYONS"
// ===========================================================================
function buildWildWest(disposer) {
  const rng = makeRng(500505);
  const root = new T.Group();
  root.name = "wildride-west";
  const mats = makeMatSet(disposer);
  const kit = createKit(disposer, rng);
  const dummy = new T.Object3D();

  // Monument Valley red-rock desert & stepped sandstone canyon walls.
  for (const side of [-1, 1]) {
    kit.groundStrip(
      "matte",
      side,
      6.0,
      235,
      115,
      -370,
      18,
      30,
      (wx, wz, off) => {
        if (off < 2.2) return 0;
        // Flat shelf on left side (x = -11.4) for the racing steam railroad!
        if (side < 0 && off < 9.0) return 0;
        const start = side < 0 ? 9.0 : 4.5;
        const rise = smooth(start, start + 14, off);
        const step = Math.floor(rise * 3) / 3;
        const ridge = smooth(28, 120, off) * (14 + 26 * (0.5 + 0.5 * sin(wz * 0.025 + side * 1.4)));
        return max(0, step * 16 + ridge * 0.65);
      },
      (wx, wy, wz, off) => {
        if (off < 2.4) return 0xdfae73;
        if (wy > 18) return 0xa83e26;
        if (wy > 10) return 0xc95c36;
        if (wy > 4) return 0xe0864d;
        return 0xdca76c;
      },
    );
    kit.box("matte", 0xb87e4b, 0.2, 0.7, 320, side * 6.08, -0.35, -104);
  }

  // Iconic distant stepped sandstone buttes & twin Mitten spires!
  const makeButte = (bx, bz, w, d, h) => {
    kit.box("matte", 0xc45633, w * 1.25, h * 0.35, d * 1.25, bx, h * 0.16, bz, 0, rng() * 0.3, 0);
    kit.box("matte", 0xa83e26, w, h * 0.45, d, bx, h * 0.52, bz, 0, rng() * 0.3, 0);
    kit.box("matte", 0xdc7d48, w * 0.85, h * 0.22, d * 0.85, bx, h * 0.84, bz, 0, rng() * 0.3, 0);
  };
  makeButte(-62, -288, 36, 26, 62);
  makeButte(68, -304, 42, 30, 74);
  makeButte(8, -342, 56, 28, 48);

  // Entry Frontier Timber Arch (z = -5) & Exit Canyon Tunnel Portal (z = -203).
  for (const side of [-1, 1]) {
    kit.box("matteCast", 0x6e4324, 1.3, 14.5, 1.3, side * 7.6, 7.2, -5);
    kit.box("matte", 0x4f2e17, 2.0, 0.9, 2.0, side * 7.6, 0.45, -5);
    kit.gem("glow", 0xffbc4a, 0.4, 0.5, 0.4, side * 6.8, 5.2, -4.4, 0);
  }
  kit.box("matteCast", 0x7a4d2c, 16.8, 1.5, 1.1, 0, 14.3, -5);
  kit.box("matte", 0x59341b, 14.0, 0.6, 0.6, 0, 13.4, -5);
  kit.ring("matte", 0x4a2c16, 1.3, 0.16, 0, 16.0, -5, 0, 0, 0);

  // Exit sandstone tunnel framing the left railroad + road arch.
  kit.box("matteCast", 0xa83e26, 8.8, 9.4, 8.0, -11.4, 4.7, -206);
  kit.box("glow", 0x161214, 4.8, 6.2, 8.2, -11.4, 3.1, -206); // dark tunnel mouth
  kit.arch("matteCast", 0xb84c2c, 0xe0864d, 9.2, 7.2, 2.6, 3.8, -203, 10, 14.4);

  // Dedicated Parallel Railroad Track on LEFT flank (x = -11.4)!
  kit.box("matte", 0x8c7a69, 4.6, 0.34, 240, -11.4, 0.12, -104); // ballast bed
  kit.box("metal", 0xbcc7d4, 0.18, 0.22, 240, -12.35, 0.38, -104); // left rail
  kit.box("metal", 0xbcc7d4, 0.18, 0.22, 240, -10.45, 0.38, -104); // right rail
  for (let z = 6; z >= -214; z -= 1.65) {
    kit.box("matte", 0x54341e, 3.1, 0.14, 0.36, -11.4, 0.28, z);
  }
  // Telegraph poles running beside railroad (x = -14.8).
  for (let z = -10; z >= -196; z -= 22) {
    kit.cyl("matte", 0x6b4326, 0.2, 0.26, 8.6, -14.8, 4.3, z, 6);
    kit.box("matte", 0x59361d, 2.4, 0.22, 0.22, -14.8, 7.8, z);
  }

  // Right-flank Frontier Boomtown Strip (z = -72..-118, x = +12..19).
  // Saloon building with striped awning.
  kit.box("matteCast", 0xa8282b, 7.5, 6.2, 11.5, 14.5, 3.1, -92);
  kit.box("matteCast", 0xf0dcc0, 7.7, 2.4, 11.7, 14.5, 7.4, -92); // false front
  kit.box("matte", 0x7a4d2c, 3.2, 0.35, 11.9, 9.8, 3.4, -92, 0, 0, 0.2); // porch roof
  for (let pz = -97; pz <= -87; pz += 3.3) {
    kit.cyl("matte", 0x59341b, 0.16, 0.18, 3.3, 8.4, 1.65, pz, 6);
  }
  kit.gem("glow", 0xffcb5c, 0.3, 0.4, 0.3, 8.4, 2.8, -90, 0);
  kit.gem("glow", 0xffcb5c, 0.3, 0.4, 0.3, 8.4, 2.8, -94, 0);
  // Second weathered frontier cabin / general store.
  kit.box("matteCast", 0x8f5b38, 6.8, 5.4, 9.5, 14.8, 2.7, -110);
  kit.box("matte", 0x4f301b, 7.4, 1.2, 9.9, 14.8, 5.9, -110);
  kit.box("glow", 0xffc65a, 0.3, 1.4, 1.8, 11.3, 2.7, -108);
  kit.box("glow", 0xffc65a, 0.3, 1.4, 1.8, 11.3, 2.7, -112);
  // Iconic Wooden Water Tower (x = +11.6, z = -76).
  for (const [lx, lz] of [[-1.5, -1.5], [1.5, -1.5], [-1.5, 1.5], [1.5, 1.5]]) {
    kit.cyl("matte", 0x5c381f, 0.22, 0.26, 6.2, 11.6 + lx, 3.1, -76 + lz, 6);
  }
  kit.cyl("matteCast", 0x7d4e2d, 2.6, 2.6, 4.6, 11.6, 8.5, -76, 10);
  kit.cone("matteCast", 0x4f301b, 2.9, 2.2, 11.6, 11.9, -76, 10);
  kit.ring("metal", 0x2a2d33, 2.65, 0.14, 11.6, 7.2, -76, PI / 2, 0, 0, TAU, 12, 5);
  kit.ring("metal", 0x2a2d33, 2.65, 0.14, 11.6, 9.6, -76, PI / 2, 0, 0, TAU, 12, 5);

  // High Overhead Wooden Trestle Bridge (z = -132, deck underside strictly >= 14.0m!).
  kit.box("matteCast", 0x6b4324, 34, 1.6, 4.6, 0, 14.9, -132);
  kit.box("matte", 0x4a2d17, 34, 0.45, 5.2, 0, 15.85, -132);
  for (const side of [-1, 1]) {
    kit.box("matteCast", 0x5e381e, 1.4, 14.8, 3.8, side * 7.8, 7.4, -132);
    kit.box("matteCast", 0x5e381e, 1.4, 16.0, 3.8, side * 15.6, 8.0, -132);
    kit.limb("matte", 0x4f2e18, 0.25, 0.25, side * 7.8, 2.0, -132, side * 15.6, 12.2, -132, 5);
    kit.limb("matte", 0x4f2e18, 0.25, 0.25, side * 7.8, 12.2, -132, side * 15.6, 2.0, -132, 5);
  }

  // Saguaro cacti, sagebrush tufts & sandstone boulders lining canyon shoulders.
  for (let z = -12; z >= -196; z -= 11) {
    for (const side of [-1, 1]) {
      const cx = side * (side < 0 ? 15.8 + rng() * 5.0 : 7.4 + rng() * 6.5);
      if (side > 0 && z < -68 && z > -118 && cx < 18) continue; // keep Boomtown clean
      if (rng() > 0.32) {
        const ch = 3.2 + rng() * 3.0;
        kit.cyl("matteCast", 0x46783d, 0.42, 0.48, ch, cx, ch * 0.5, z, 7, 0, 0, 0, 0x5e9c4c);
        kit.cyl("matte", 0x46783d, 0.28, 0.3, 1.6, cx + 0.85, ch * 0.58, z, 6, 0, 0, -PI / 2);
        kit.cyl("matte", 0x46783d, 0.26, 0.3, 1.6, cx + 1.45, ch * 0.58 + 0.75, z, 6);
        if (rng() > 0.45) {
          kit.cyl("matte", 0x46783d, 0.26, 0.28, 1.4, cx - 0.8, ch * 0.44, z, 6, 0, 0, PI / 2);
          kit.cyl("matte", 0x46783d, 0.24, 0.28, 1.4, cx - 1.35, ch * 0.44 + 0.65, z, 6);
        }
      } else {
        kit.gem("matte", 0xb85834, 1.2 + rng() * 0.9, 0.85 + rng() * 0.6, 1.1 + rng() * 0.8, cx, 0.4, z, 0, rng(), rng(), rng(), 0xdc7f4d, 0.2);
      }
      // Subtle wooden shoulder fence posts.
      if (side > 0 && abs(z) % 22 < 11) {
        kit.box("matte", 0x6b4324, 0.24, 1.2, 0.24, 6.65, 0.6, z);
      }
    }
  }

  kit.build(root, mats);

  // Spinning wooden windmill beside water tower (+15.4, -76).
  const windmill = new T.Group();
  windmill.position.set(15.4, 9.2, -76);
  const wmk = createKit(disposer, rng);
  for (let b = 0; b < 8; b++) {
    const a = (b / 8) * TAU;
    wmk.box("matte", 0xcfa46e, 0.38, 2.2, 0.08, cos(a) * 1.4, sin(a) * 1.4, 0, 0, 0.25, a - PI / 2);
  }
  wmk.build(windmill, mats);
  root.add(windmill);

  // --- CHOREOGRAPHED EVENT: FULL 4-4-0 WESTERN STEAM TRAIN ON LEFT RAIL (x = -11.4) ---
  const train = new T.Group();
  const wheels = [];
  const addWheel = (parent, wx, wy, wz, r, col) => {
    const wg = new T.Group();
    wg.position.set(wx, wy, wz);
    const wkit = createKit(disposer, rng);
    wkit.cyl("metal", col, r, r, 0.22, 0, 0, 0, 12, 0, 0, PI / 2);
    wkit.ring("matte", 0xe8b33c, r * 0.82, 0.08, 0, 0, 0, 0, PI / 2, 0, TAU, 10, 4);
    wkit.box("matte", 0xe8b33c, 0.26, r * 1.5, 0.14, 0, 0, 0);
    wkit.build(wg, mats);
    parent.add(wg);
    wheels.push({ wg, r });
  };

  // Steam Locomotive (front facing -Z).
  const loco = new T.Group();
  const lk = createKit(disposer, rng);
  lk.box("metal", 0x22262e, 2.4, 0.75, 8.6, 0, 1.35, 0); // chassis frame
  lk.cyl("metal", 0x1e222a, 1.15, 1.15, 5.2, 0, 2.65, -1.6, 12, PI / 2, 0, 0); // boiler
  lk.ring("metal", 0xe8b33c, 1.18, 0.09, 0, 2.65, -3.1); // brass band
  lk.ring("metal", 0xe8b33c, 1.18, 0.09, 0, 2.65, -1.2);
  lk.cyl("metal", 0x1b1f26, 0.62, 0.34, 1.8, 0, 4.35, -3.3, 10); // flared smokestack
  lk.gem("metal", 0xe8b33c, 0.56, 0.58, 0.56, 0, 3.95, -1.4, 1); // steam dome
  lk.cone("matteCast", 0xcc2824, 1.25, 1.9, 0, 1.0, -5.0, 4, -PI / 2, PI / 4, 0); // crimson cowcatcher
  lk.box("matteCast", 0xa8282b, 2.7, 2.8, 2.8, 0, 3.1, 2.6); // cab
  lk.box("matte", 0x25282e, 3.1, 0.28, 3.4, 0, 4.6, 2.6); // cab roof
  lk.box("glow", 0xffc857, 0.14, 1.0, 1.2, 1.36, 3.3, 2.6); // glowing right cab window
  lk.box("glow", 0xffc857, 0.14, 1.0, 1.2, -1.36, 3.3, 2.6);
  lk.gem("glow", 0xfff0a6, 0.5, 0.5, 0.35, 0, 3.25, -4.35, 0); // bright headlamp
  lk.build(loco, mats);
  // Headlamp additive light cone pointing forward along rail.
  const beamGeo = disposer.geo(new T.ConeGeometry(2.8, 12, 10, 1, true).rotateX(PI / 2));
  const beamMat = disposer.mat(
    new T.MeshBasicMaterial({ color: 0xffe49e, transparent: true, opacity: 0.22, depthWrite: false, blending: T.AdditiveBlending, side: T.DoubleSide }),
  );
  const beam = new T.Mesh(beamGeo, beamMat);
  beam.position.set(0, 2.6, -10.3);
  loco.add(beam);
  for (const wz of [-2.4, -0.6, 1.2]) {
    addWheel(loco, 1.22, 0.92, wz, 0.62, 0xcc2824);
    addWheel(loco, -1.22, 0.92, wz, 0.62, 0xcc2824);
  }
  train.add(loco);

  // Reciprocating brass coupling rod on rider-facing side (+X).
  const rodGeo = disposer.geo(new T.BoxGeometry(0.14, 0.18, 3.8));
  const rodMat = disposer.mat(new T.MeshStandardMaterial({ color: 0xe8b33c, roughness: 0.3, metalness: 0.78 }));
  const rod = new T.Mesh(rodGeo, rodMat);
  rod.position.set(1.38, 0.92, -0.6);
  loco.add(rod);

  // Coal Tender + 2 Passenger/Box Cars + Crimson Caboose.
  const addCar = (zPos, kind) => {
    const cg = new T.Group();
    cg.position.set(0, 0, zPos);
    const ck = createKit(disposer, rng);
    if (kind === "tender") {
      ck.box("metal", 0x262a33, 2.5, 2.2, 5.2, 0, 1.9, 0);
      ck.gem("matte", 0x16181d, 1.15, 0.65, 2.1, 0, 3.1, 0, 0);
    } else if (kind === "coach") {
      ck.box("matteCast", 0x7c4828, 2.65, 2.9, 8.2, 0, 2.45, 0);
      ck.box("matte", 0x3b2a22, 2.85, 0.42, 8.6, 0, 4.05, 0);
      for (let w = -2.4; w <= 2.4; w += 1.6) {
        ck.box("glow", 0xffcb66, 0.12, 0.95, 0.9, 1.34, 2.75, w);
        ck.box("glow", 0xffcb66, 0.12, 0.95, 0.9, -1.34, 2.75, w);
      }
    } else {
      ck.box("matteCast", 0xb82824, 2.65, 2.8, 6.2, 0, 2.4, 0);
      ck.box("matteCast", 0xa0221f, 2.0, 1.1, 2.4, 0, 4.2, 0); // caboose cupola
      ck.box("glow", 0xff4229, 0.35, 0.35, 0.3, 0, 2.8, 3.22); // tail lantern
      ck.box("glow", 0xffcc66, 0.12, 0.8, 1.0, 1.34, 2.8, 0);
    }
    ck.build(cg, mats);
    const wzs = kind === "tender" ? [-1.6, 1.6] : [-2.6, 2.6];
    for (const wz of wzs) {
      addWheel(cg, 1.22, 0.72, wz, 0.44, 0x3a404c);
      addWheel(cg, -1.22, 0.72, wz, 0.44, 0x3a404c);
    }
    train.add(cg);
  };
  addCar(7.6, "tender");
  addCar(15.2, "coach");
  addCar(24.2, "coach");
  addCar(32.2, "caboose");

  train.position.set(-11.4, 0.48, -10);
  root.add(train);

  // --- PARTICLES: Billowing Locomotive Steam Puffs (48) ---
  const puffGeo = disposer.geo(new T.IcosahedronGeometry(1, 0));
  const steamMat = disposer.mat(
    new T.MeshBasicMaterial({ color: 0xf7f4ee, transparent: true, opacity: 0.68, depthWrite: false }),
  );
  const steamCount = 48;
  const steam = new T.InstancedMesh(puffGeo, steamMat, steamCount);
  steam.frustumCulled = false;
  root.add(steam);

  // --- AMBIENT: 6 Rolling Tumbleweeds (|x| >= 7.0) + 5 Circling Hawks + Desert Dust ---
  const twGeo = disposer.geo(new T.IcosahedronGeometry(0.62, 0));
  const twMat = disposer.mat(new T.MeshStandardMaterial({ color: 0xa6834c, roughness: 0.96, wireframe: true }));
  const tumbleweeds = [];
  for (let i = 0; i < 6; i++) {
    const tw = new T.Mesh(twGeo, twMat);
    root.add(tw);
    tumbleweeds.push({ m: tw, zBase: -26 - i * 31, phase: i * 1.3 });
  }

  const hawkWingGeoL = disposer.geo(new T.BoxGeometry(1.9, 0.08, 0.6));
  hawkWingGeoL.translate(-0.95, 0, 0);
  const hawkWingGeoR = disposer.geo(new T.BoxGeometry(1.9, 0.08, 0.6));
  hawkWingGeoR.translate(0.95, 0, 0);
  const hawkMat = disposer.mat(new T.MeshBasicMaterial({ color: 0x3b2820 }));
  const hawks = [];
  for (let i = 0; i < 5; i++) {
    const hg = new T.Group();
    const wl = new T.Mesh(hawkWingGeoL, hawkMat);
    const wr = new T.Mesh(hawkWingGeoR, hawkMat);
    hg.add(wl, wr);
    root.add(hg);
    hawks.push({ g: hg, wl, wr, cz: -40 - i * 38, rx: 22 + i * 4, y: 20 + (i % 3) * 4, phase: i * 1.25 });
  }

  function update(d, t) {
    windmill.rotation.z = t * 1.35;

    // Choreographed Hollywood Canyon Race pacing!
    // Pulls up from behind (d=0..45), surges ahead under trestle (d=45..135), photo finish into tunnel (d=135..205)!
    const relOffset =
      lerp(18, -16, smooth(0, 72, d)) +
      lerp(0, 15, smooth(122, 198, d)) +
      sin(t * 1.4) * 1.5;
    const locoZ = clamp(-d + relOffset, -206, 26);
    train.position.set(-11.4, 0.48, locoZ);

    // Wheel spin & reciprocating brass coupling rod synced to travel!
    const wheelDist = -locoZ;
    for (let i = 0; i < wheels.length; i++) {
      const w = wheels[i];
      w.wg.rotation.x = wheelDist / w.r;
    }
    const ang = wheelDist / 0.62;
    rod.position.set(1.38, 0.92 + sin(ang) * 0.24, -0.6 + cos(ang) * 0.24);

    // Billowing steam puffs trailing from flared smokestack!
    for (let i = 0; i < steamCount; i++) {
      const u = (t * 0.78 + i / steamCount) % 1;
      const sc = 0.45 + u * 2.55;
      dummy.position.set(
        -11.4 + sin(u * 5 + i) * (0.4 + u * 1.8),
        5.5 + u * 7.8,
        locoZ - 3.3 + u * 26.0,
      );
      dummy.rotation.set(u * 2, t + i, 0);
      dummy.scale.set(sc * 1.2, sc * 0.92, sc * 1.2);
      dummy.updateMatrix();
      steam.setMatrixAt(i, dummy.matrix);
    }
    steam.instanceMatrix.needsUpdate = true;

    // Rolling tumbleweeds bouncing along right desert shoulder (|x| >= 7.2).
    for (let i = 0; i < tumbleweeds.length; i++) {
      const tw = tumbleweeds[i];
      const hop = abs(sin(t * 3.8 + tw.phase));
      tw.m.position.set(
        8.2 + sin(t * 0.9 + tw.phase) * 1.0 + (i % 3) * 1.4,
        0.58 + hop * 0.85,
        tw.zBase - ((t * 3.2) % 12),
      );
      tw.m.rotation.set(t * 5.2 + i, t * 2.1, 0);
    }

    // Circling canyon hawks overhead.
    for (let i = 0; i < hawks.length; i++) {
      const h = hawks[i];
      const a = t * 0.36 + h.phase;
      h.g.position.set(sin(a) * h.rx, h.y + sin(a * 2) * 1.2, h.cz + cos(a) * 16);
      h.g.rotation.y = Math.atan2(cos(a) * h.rx, -sin(a) * 16) + PI;
      const fl = sin(t * 3.2 + h.phase) * 0.14;
      h.wl.rotation.z = fl;
      h.wr.rotation.z = -fl;
    }
  }

  update(0, 0);
  return {
    group: root,
    update,
    reset() {
      update(0, 0);
    },
    dispose() {
      disposer.dispose(root);
    },
  };
}

// ===========================================================================
// PUBLIC FACTORY — on-demand creation only.
// ===========================================================================
const BUILDERS = [
  buildDinosaurValley,
  buildGiantJungle,
  buildArcticExpedition,
  buildVolcanoInterior,
  buildWildWest,
];

export function createWildRide(i) {
  const idx = ((Math.floor(Number(i) || 0) % BUILDERS.length) + BUILDERS.length) % BUILDERS.length;
  const disposer = createDisposer();
  return BUILDERS[idx](disposer);
}
