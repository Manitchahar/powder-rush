import * as T from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";

// ---------------------------------------------------------------------------
// Powder Rush — The Abyss (208 m stylized living underwater course)
// Exports: createAbyss() => { group, update(d, t, dt, x, y), reset() }
//
// Local space contract (placed by parent):
//   Forward is -Z (entry z = 0, exit z = -208).
//   Ground Y = 0, corridor center X = 0.
//   Guaranteed clear lane: |x| <= 5.52 (solid props kept outside |x| >= 6.0),
//   headroom >= 14.0 m (overhead arches/creatures kept >= 15.5 m above lane).
//   Parent renders obstacles, coins, swimming, fog, and floor within |x| <= 6.
//
// Performance: merged static buffers + instanced dynamic actors + GPU vertex
//   animation, zero per-frame heap allocations, zero external assets.
// ---------------------------------------------------------------------------

const { sin, cos, abs, min, max, sqrt, floor, pow, atan2, hypot, PI } = Math;
const TAU = PI * 2;
const LENGTH = 208;

const clamp = (v, lo, hi) => (v < lo ? lo : v > hi ? hi : v);
const lerp = (a, b, k) => a + (b - a) * k;
const freeze = (o) => { o.updateMatrix(); o.matrixAutoUpdate = false; return o; };
const smoothstep = (e0, e1, v) => {
  const k = clamp((v - e0) / (e1 - e0), 0, 1);
  return k * k * (3 - 2 * k);
};

// Deterministic PRNG so the world looks identically handcrafted every run.
function mulberry32(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// Safe helper: only calls toNonIndexed() when indexed (avoids Three.js console warnings).
const toNonIdx = (g) => (g.index ? g.toNonIndexed() : g);

// Fast 2D smooth value noise for organic terrain & coral variation.
const hash2 = (x, z) => {
  const n = sin(x * 127.1 + z * 311.7) * 43758.5453123;
  return n - floor(n);
};
function noise2(x, z) {
  const ix = floor(x),
    iz = floor(z);
  const fx = x - ix,
    fz = z - iz;
  const ux = fx * fx * (3 - 2 * fx);
  const uz = fz * fz * (3 - 2 * fz);
  const a = hash2(ix, iz);
  const b = hash2(ix + 1, iz);
  const c = hash2(ix, iz + 1);
  const d = hash2(ix + 1, iz + 1);
  return lerp(lerp(a, b, ux), lerp(c, d, ux), uz);
}
const fbm2 = (x, z) =>
  noise2(x, z) * 0.56 +
  noise2(x * 2.13 + 7.1, z * 2.07 + 3.4) * 0.3 +
  noise2(x * 4.31 + 1.9, z * 4.19 + 11.2) * 0.14;

// Normalize and collect geometries into 4 merged static buckets.
function createKit() {
  const buckets = {
    faceted: [],
    smooth: [],
    metal: [],
    emissive: [],
  };
  const cA = new T.Color();
  const cB = new T.Color();
  const cOut = new T.Color();
  const tmpEuler = new T.Euler();
  const tmpMat = new T.Matrix4();
  const tmpPos = new T.Vector3();
  const tmpScale = new T.Vector3();
  const tmpQuat = new T.Quaternion();

  function add(
    bucket,
    rawGeo,
    colorHex,
    x = 0,
    y = 0,
    z = 0,
    rx = 0,
    ry = 0,
    rz = 0,
    sx = 1,
    sy = 1,
    sz = 1,
    topColorHex = null,
    emissiveBoost = 1,
  ) {
    const g = rawGeo.index ? rawGeo.toNonIndexed() : rawGeo.clone();
    if (g.attributes.uv) g.deleteAttribute("uv");

    // Compute local Y bounds before transforming so vertical gradients read cleanly.
    const pos = g.attributes.position;
    let yMin = Infinity,
      yMax = -Infinity;
    if (topColorHex !== null) {
      for (let i = 0; i < pos.count; i++) {
        const py = pos.getY(i);
        if (py < yMin) yMin = py;
        if (py > yMax) yMax = py;
      }
    }
    const ySpan = max(yMax - yMin, 1e-4);

    // Apply transform.
    tmpEuler.set(rx, ry, rz, "YXZ");
    tmpQuat.setFromEuler(tmpEuler);
    tmpPos.set(x, y, z);
    tmpScale.set(sx, sy, sz);
    tmpMat.compose(tmpPos, tmpQuat, tmpScale);

    // Assign vertex colors prior to transform (so local gradients match asset shape).
    const cols = new Float32Array(pos.count * 3);
    cA.setHex(colorHex);
    const useBaseAO = bucket === "faceted" || bucket === "smooth";
    if (topColorHex !== null) {
      cB.setHex(topColorHex);
      for (let i = 0; i < pos.count; i++) {
        const k = clamp((pos.getY(i) - yMin) / ySpan, 0, 1);
        const ao = useBaseAO ? 0.72 + 0.28 * smoothstep(0.0, 0.34, k) : 1.0;
        cOut.copy(cA).lerp(cB, k);
        cols[i * 3] = cOut.r * emissiveBoost * ao;
        cols[i * 3 + 1] = cOut.g * emissiveBoost * ao;
        cols[i * 3 + 2] = cOut.b * emissiveBoost * ao;
      }
    } else {
      for (let i = 0; i < pos.count; i++) {
        cols[i * 3] = cA.r * emissiveBoost;
        cols[i * 3 + 1] = cA.g * emissiveBoost;
        cols[i * 3 + 2] = cA.b * emissiveBoost;
      }
    }
    g.setAttribute("color", new T.BufferAttribute(cols, 3));
    g.applyMatrix4(tmpMat);
    if (!rawGeo.index && rawGeo.attributes.normal && bucket === "faceted") {
      // Keep flat per-triangle normals for non-indexed faceted geometry.
      g.computeVertexNormals();
    } else {
      g.computeVertexNormals();
    }
    buckets[bucket].push(g);
    rawGeo.dispose();
  }

  // Raw geometry pusher for custom pre-colored terrain / lofted meshes.
  function addRaw(bucket, rawGeo) {
    const g = rawGeo.index ? rawGeo.toNonIndexed() : rawGeo;
    if (g.attributes.uv) g.deleteAttribute("uv");
    if (!g.attributes.normal) g.computeVertexNormals();
    buckets[bucket].push(g);
  }

  function flush(group) {
    // Merge faceted + smooth (pre-computed flat vs smooth normals preserved in vertex buffer) into 1 Lambert draw call.
    const solidList = [...buckets.faceted, ...buckets.smooth];
    const specs = [
      [
        solidList,
        new T.MeshLambertMaterial({
          vertexColors: true,
        }),
        "abyss-solid",
        true,
      ],
      [
        buckets.metal,
        new T.MeshStandardMaterial({
          vertexColors: true,
          roughness: 0.24,
          metalness: 0.86,
        }),
        "abyss-metal",
        false,
      ],
      [
        buckets.emissive,
        new T.MeshBasicMaterial({
          vertexColors: true,
          toneMapped: false,
        }),
        "abyss-emissive",
        false,
      ],
    ];
    for (const [list, mat, name, recv] of specs) {
      if (!list.length) continue;
      const merged = mergeGeometries(list, false);
      for (const g of list) g.dispose();
      const mesh = freeze(new T.Mesh(merged, mat));
      mesh.name = name;
      mesh.frustumCulled = false;
      if (recv) mesh.receiveShadow = true;
      group.add(mesh);
    }
  }

  return { add, addRaw, flush };
}

// Shared seabed elevation helper so every prop nests firmly into the terrain.
function bankHeight(x, z) {
  const ax = abs(x);
  if (ax <= 6.0) return -0.08;
  const dist = ax - 6.0;
  // Smooth blend from flush near lane edge to dramatic terraced canyon cliffs.
  const baseRise =
    smoothstep(0.0, 5.5, dist) * 1.15 +
    smoothstep(4.5, 16.0, dist) * 5.6 +
    smoothstep(13.0, 32.0, dist) * 17.5 +
    smoothstep(26.0, 44.0, dist) * 12.0;

  const n1 = fbm2(x * 0.085 + 3.1, z * 0.065 + 1.7);
  const n2 = fbm2(x * 0.19 - 5.2, z * 0.15 + 9.3);
  let h =
    -0.08 +
    baseRise +
    smoothstep(1.2, 8.0, dist) * (n1 * 3.8 + n2 * 1.6 - 1.5);

  // Subtle carved amphitheater alcoves around the hero landmarks.
  // 1. Shipwreck cove on left (x ≈ -14, z ≈ -50)
  const shipDist = hypot((x + 14.5) * 0.9, (z + 50) * 0.42);
  h = lerp(h, min(h, 0.35 + max(0, abs(x) - 14.5) * 0.32), smoothstep(10, 4, shipDist));

  // 2. Temple flat terrace on right (x ≈ 17, z ≈ -104)
  const shrineDist = hypot((x - 18.0) * 0.8, (z + 104) * 0.48);
  h = lerp(h, 3.6, smoothstep(11, 5.2, shrineDist) * 0.82);

  // 3. Colossus perch on left (x ≈ -16.5, z ≈ -102)
  const titanDist = hypot((x + 17.0) * 0.85, (z + 102) * 0.5);
  h = lerp(h, 3.0, smoothstep(9.5, 4.5, titanDist) * 0.8);

  // 4. Dramatic volcanic canyon pinch near exit geyser (z ≈ -196)
  const exitPinch = smoothstep(-172, -198, z) * smoothstep(-222, -202, z);
  h += exitPinch * smoothstep(3.0, 12.0, dist) * 5.2;

  // Softly fade height at far entry/exit edges for seamless world blending.
  const endFade = smoothstep(10, 0, z) * smoothstep(-222, -208, z);
  const edgeBlend = lerp(0.45, 1.0, endFade);
  h = -0.08 + (h + 0.08) * edgeBlend;

  // Gentle terraced plateau steps give a crisp stylized coastal-canyon look.
  if (dist > 7.5 && dist < 34) {
    const stepH = 2.4;
    const terraced = floor(h / stepH) * stepH + smoothstep(0.18, 0.82, (h % stepH + stepH) % stepH / stepH) * stepH;
    h = lerp(h, terraced, 0.28);
  }
  return max(-0.22, h);
}

// ---------------------------------------------------------------------------
// 1. Flanking Seabed Terrain & Caustics Ribbons
// ---------------------------------------------------------------------------
function buildTerrain(kit, group) {
  const segZ = 44;
  const xStops = [
    6.05, 7.2, 8.8, 10.8, 13.4, 16.6, 20.5, 25.5, 31.5, 38.5, 46.5,
  ];
  const segX = xStops.length - 1;
  const zMin = -222,
    zMax = 10;

  const sandLow = new T.Color(0x47adaa);
  const sandSun = new T.Color(0x74cfc4);
  const reefMid = new T.Color(0x286781);
  const cliffDeep = new T.Color(0x1b3c5e);
  const cliffHigh = new T.Color(0x2e5e80);
  const exitBasalt = new T.Color(0x241f36);
  const tmpC = new T.Color();

  const totalVerts = 2 * segZ * segX * 6;
  const positions = new Float32Array(totalVerts * 3);
  const colors = new Float32Array(totalVerts * 3);
  let ptr = 0;

  // Also collect low sandy caustics ribbon strips strictly outside |x| >= 6.1.
  const cSegX = 5;
  const cTotal = 2 * segZ * cSegX * 6;
  const cPos = new Float32Array(cTotal * 3);
  const cUv = new Float32Array(cTotal * 2);
  let cPtr = 0;
  let cUvPtr = 0;

  function sampleColor(x, y, z, out) {
    const sandMix = smoothstep(0.0, 2.2, y);
    out.copy(sandSun).lerp(sandLow, sandMix * 0.65);
    const ripple = sin(z * 0.45 + x * 0.25 + fbm2(x * 0.14, z * 0.14) * 3.0) * 0.06;
    out.offsetHSL(0, 0, ripple * (1 - smoothstep(1.5, 5.5, y)));

    out.lerp(reefMid, smoothstep(1.6, 5.5, y));
    out.lerp(cliffDeep, smoothstep(6.0, 14.0, y));
    out.lerp(cliffHigh, smoothstep(15.0, 27.0, y) * 0.72);

    // Warm mineral sandstone tint around the Sunken Temple.
    const templeTint =
      smoothstep(-70, -88, z) * smoothstep(-136, -118, z) * smoothstep(2.0, 8.0, y);
    out.lerp(tmpC.setHex(0x3a6f7f), templeTint * 0.55);

    // Dark volcanic basalt mood entering the Kraken & exit geyser arena.
    const volcanoTint = smoothstep(-154, -184, z);
    out.lerp(exitBasalt, volcanoTint * 0.68);
  }

  for (const side of [-1, 1]) {
    for (let iz = 0; iz < segZ; iz++) {
      const z0 = lerp(zMax, zMin, iz / segZ);
      const z1 = lerp(zMax, zMin, (iz + 1) / segZ);
      for (let ix = 0; ix < segX; ix++) {
        const x0 = side * xStops[ix];
        const x1 = side * xStops[ix + 1];
        const y00 = bankHeight(x0, z0);
        const y10 = bankHeight(x1, z0);
        const y01 = bankHeight(x0, z1);
        const y11 = bankHeight(x1, z1);

        // Ensure outward/upward winding on both sides.
        const tris =
          side > 0
            ? [
                [x0, y00, z0],
                [x1, y10, z0],
                [x1, y11, z1],
                [x0, y00, z0],
                [x1, y11, z1],
                [x0, y01, z1],
              ]
            : [
                [x0, y00, z0],
                [x1, y11, z1],
                [x1, y10, z0],
                [x0, y00, z0],
                [x0, y01, z1],
                [x1, y11, z1],
              ];

        const col = new T.Color();
        for (let k = 0; k < 6; k++) {
          const [px, py, pz] = tris[k];
          positions[ptr] = px;
          positions[ptr + 1] = py;
          positions[ptr + 2] = pz;
          sampleColor(px, py, pz, col);
          colors[ptr] = col.r;
          colors[ptr + 1] = col.g;
          colors[ptr + 2] = col.b;
          ptr += 3;
        }

        // Caustics hug the lower reef banks & ledges.
        if (ix < cSegX) {
          for (let k = 0; k < 6; k++) {
            const [px, py, pz] = tris[k];
            cPos[cPtr] = px;
            cPos[cPtr + 1] = py + 0.085;
            cPos[cPtr + 2] = pz;
            cUv[cUvPtr] = px * 0.14;
            cUv[cUvPtr + 1] = pz * 0.14;
            cPtr += 3;
            cUvPtr += 2;
          }
        }
      }
    }
  }

  const geo = new T.BufferGeometry();
  geo.setAttribute("position", new T.BufferAttribute(positions, 3));
  geo.setAttribute("color", new T.BufferAttribute(colors, 3));
  geo.computeVertexNormals();
  kit.addRaw("faceted", geo);

  // Subtle flowing animated caustics shader overlay on outer sandbanks.
  const cGeo = new T.BufferGeometry();
  cGeo.setAttribute("position", new T.BufferAttribute(cPos, 3));
  cGeo.setAttribute("uv", new T.BufferAttribute(cUv, 2));
  const causticsMat = new T.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: T.AdditiveBlending,
    uniforms: {
      uTime: { value: 0 },
    },
    vertexShader: `
      varying vec2 vUv;
      varying float vHeight;
      varying float vEdge;
      void main() {
        vUv = uv;
        vHeight = position.y;
        vEdge = abs(position.x);
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: `
      uniform float uTime;
      varying vec2 vUv;
      varying float vHeight;
      varying float vEdge;

      float wave(vec2 p, float t) {
        return sin(p.x * 2.1 + t * 1.15) * cos(p.y * 1.9 - t * 0.85)
             + sin((p.x + p.y) * 1.65 - t * 1.0) * 0.65;
      }

      void main() {
        vec2 p = vUv * 2.4;
        float a = wave(p, uTime);
        float b = wave(p * 1.45 + vec2(3.1, -2.4), -uTime * 0.92);
        float c = abs(a + b * 0.72);
        float net = pow(clamp(1.0 - c * 0.58, 0.0, 1.0), 4.0);
        float net2 = pow(clamp(1.0 - abs(a * 0.8 - b) * 0.62, 0.0, 1.0), 5.0);
        float alpha = (net * 0.52 + net2 * 0.35);
        // Smooth fade inward near lane & high up cliffs
        alpha *= smoothstep(6.05, 7.6, vEdge) * (1.0 - smoothstep(14.5, 22.0, vEdge));
        alpha *= 1.0 - smoothstep(3.2, 10.0, vHeight);
        vec3 col = mix(vec3(0.24, 0.92, 1.0), vec3(0.75, 1.0, 0.95), net);
        gl_FragColor = vec4(col * alpha, alpha * 0.85);
      }
    `,
  });
  const causticsMesh = freeze(new T.Mesh(cGeo, causticsMat));
  causticsMesh.name = "abyss-caustics";
  causticsMesh.frustumCulled = false;
  group.add(causticsMesh);

  return causticsMat;
}

// ---------------------------------------------------------------------------
// 2. Stylized Natural Canyon Arches & Boulders
// ---------------------------------------------------------------------------
function addNaturalArch(kit, z, innerSpan, apexY, thick, rng, colorBase, colorTop) {
  const segs = 16;
  const pts = [];
  for (let i = 0; i <= segs; i++) {
    const u = i / segs;
    const ang = lerp(PI * 1.06, -PI * 0.06, u);
    const rx = innerSpan + thick * 1.15;
    const x = cos(ang) * rx + (rng() - 0.5) * 0.7;
    const y = sin(ang) * (apexY + thick * 0.8) - 1.5;
    pts.push(new T.Vector3(x, max(-1.6, y), z + (rng() - 0.5) * 1.6));
  }
  const curve = new T.CatmullRomCurve3(pts);
  const archGeo = new T.TubeGeometry(curve, 22, thick, 7, false);
  // Subtle organic faceting pinch near apex.
  const pos = archGeo.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    const px = pos.getX(i),
      py = pos.getY(i),
      pz = pos.getZ(i);
    const wob = (noise2(px * 0.28 + z, py * 0.28) - 0.5) * 0.9;
    // Never push vertices inside safe lane corridor below y=15.8.
    let nx = px + wob * 0.4;
    let ny = py + wob * 0.35;
    if (abs(nx) < innerSpan && ny < apexY) {
      if (abs(nx) < innerSpan * 0.72) ny = max(ny, apexY);
      else nx = nx >= 0 ? max(nx, innerSpan) : min(nx, -innerSpan);
    }
    pos.setXYZ(i, nx, ny, pz + wob * 0.45);
  }
  kit.add("faceted", archGeo, colorBase, 0, 0, 0, 0, 0, 0, 1, 1, 1, colorTop);
}

function buildRocksAndArches(kit, rng) {
  // Hero natural canyon framing arches (strictly clear of lane & 14m headroom).
  addNaturalArch(kit, -18, 8.6, 17.6, 2.25, rng, 0x1e4666, 0x3f8498);
  addNaturalArch(kit, -148, 9.2, 18.4, 2.55, rng, 0x1f3558, 0x3e6288);

  // Towering background spire silhouettes flanking entry, mid, and exit.
  const spireConfigs = [
    [-24, -14, 26, 5.2],
    [26, -18, 29, 5.8],
    [-31, -46, 32, 6.5],
    [29, -64, 30, 6.0],
    [-30, -82, 34, 6.2],
    [32, -124, 35, 6.8],
    [-28, -142, 31, 6.0],
    [27, -162, 33, 6.2],
    [-26, -178, 30, 5.8],
    [26, -196, 32, 6.1],
    [-24, -206, 28, 5.5],
    [28, -214, 31, 6.0],
  ];
  for (const [sx, sz, h, r] of spireConfigs) {
    const by = bankHeight(sx, sz) - 2.0;
    const isVolc = sz < -158;
    const cLo = isVolc ? 0x1a1e30 : 0x1b3a58;
    const cHi = isVolc ? 0x362d4b : 0x397694;
    kit.add(
      "faceted",
      new T.ConeGeometry(r, h, 7),
      cLo,
      sx,
      by + h * 0.45,
      sz,
      (rng() - 0.5) * 0.14,
      rng() * TAU,
      (rng() - 0.5) * 0.18,
      1 + rng() * 0.3,
      1,
      0.85 + rng() * 0.35,
      cHi,
    );
  }

  // Scattered boulders hugging the outer edges (strictly |x| >= 7.2).
  for (let i = 0; i < 64; i++) {
    const side = i % 2 === 0 ? -1 : 1;
    const z = -2 - i * 3.2 - rng() * 2.5;
    const x = side * (7.8 + rng() * 14.0);
    const r = 0.75 + rng() * 1.9;
    // Keep inner edge safely beyond |x| >= 6.1.
    if (abs(x) - r < 6.25) continue;
    const y = bankHeight(x, z) + r * 0.25;
    const isVolc = z < -160;
    kit.add(
      "faceted",
      new T.DodecahedronGeometry(r, 0),
      isVolc ? 0x222038 : 0x224b6b,
      x,
      y,
      z,
      rng() * 0.6,
      rng() * TAU,
      rng() * 0.6,
      1.15 + rng() * 0.5,
      0.62 + rng() * 0.42,
      0.95 + rng() * 0.45,
      isVolc ? 0x413250 : 0x458098,
    );
  }
}

// ---------------------------------------------------------------------------
// 3. Vibrant Living Coral Reef Gardens & Bioluminescent Tube Sponges
// ---------------------------------------------------------------------------
function addCoralCluster(kit, x, z, scale, rng) {
  const y = bankHeight(x, z) - 0.15;
  const palettes = [
    [0xc93b6b, 0xff7596], // coral rose
    [0xc4532d, 0xff9a52], // sunset orange
    [0x7f2ea8, 0xe86cff], // royal magenta
    [0x1f878f, 0x52f2df], // electric aqua
    [0xc98a22, 0xffe066], // sunbeam gold
  ];
  const [cLo, cHi] = palettes[floor(rng() * palettes.length)];
  const kind = floor(rng() * 4);

  if (kind === 0) {
    // Staghorn branching coral.
    const branches = 4 + floor(rng() * 3);
    for (let b = 0; b < branches; b++) {
      const ang = (b / branches) * TAU + rng() * 0.5;
      const tilt = 0.22 + rng() * 0.42;
      const h = (1.4 + rng() * 1.3) * scale;
      kit.add(
        "smooth",
        new T.CylinderGeometry(0.06 * scale, 0.18 * scale, h, 5),
        cLo,
        x + cos(ang) * 0.28 * scale,
        y + h * 0.45,
        z + sin(ang) * 0.28 * scale,
        sin(ang) * tilt,
        rng() * TAU,
        -cos(ang) * tilt,
        1,
        1,
        1,
        cHi,
      );
      kit.add(
        "emissive",
        new T.SphereGeometry(0.11 * scale, 5, 3),
        cHi,
        x + cos(ang) * (0.28 * scale + sin(tilt) * h * 0.48),
        y + h * 0.9,
        z + sin(ang) * (0.28 * scale + sin(tilt) * h * 0.48),
        0,
        0,
        0,
        1,
        1,
        1,
        null,
        1.15,
      );
    }
  } else if (kind === 1) {
    // Tiered table coral platters.
    const tiers = 2 + floor(rng() * 2);
    for (let t = 0; t < tiers; t++) {
      const r = (1.05 - t * 0.24) * scale;
      const py = y + (0.45 + t * 0.55) * scale;
      const ox = (rng() - 0.5) * 0.45 * scale;
      const oz = (rng() - 0.5) * 0.45 * scale;
      kit.add(
        "smooth",
        new T.CylinderGeometry(r * 0.3, r * 0.18, 0.55 * scale, 5),
        cLo,
        x + ox,
        py - 0.28 * scale,
        z + oz,
      );
      kit.add(
        "smooth",
        new T.CylinderGeometry(r, r * 0.72, 0.2 * scale, 7),
        cLo,
        x + ox,
        py,
        z + oz,
        (rng() - 0.5) * 0.16,
        0,
        (rng() - 0.5) * 0.16,
        1,
        1,
        1,
        cHi,
      );
    }
  } else if (kind === 2) {
    // Bioluminescent organ-pipe / tube sponge cluster.
    const tubes = 4 + floor(rng() * 4);
    for (let i = 0; i < tubes; i++) {
      const ang = (i / tubes) * TAU + rng() * 0.4;
      const d = (0.2 + rng() * 0.42) * scale;
      const h = (0.9 + rng() * 1.45) * scale;
      const r = (0.14 + rng() * 0.12) * scale;
      const px = x + cos(ang) * d;
      const pz = z + sin(ang) * d;
      kit.add(
        "smooth",
        new T.CylinderGeometry(r * 1.15, r * 0.85, h, 6),
        cLo,
        px,
        y + h * 0.5,
        pz,
        (rng() - 0.5) * 0.2,
        0,
        (rng() - 0.5) * 0.2,
        1,
        1,
        1,
        cHi,
      );
      kit.add(
        "emissive",
        new T.CylinderGeometry(r * 0.78, r * 0.65, 0.12 * scale, 5),
        cHi,
        px,
        y + h + 0.02,
        pz,
        0,
        0,
        0,
        1,
        1,
        1,
        null,
        1.35,
      );
    }
  } else {
    // Sculpted brain coral boulder + tiny sea-fan accents.
    const r = (0.72 + rng() * 0.55) * scale;
    kit.add(
      "faceted",
      new T.IcosahedronGeometry(r, 0),
      cLo,
      x,
      y + r * 0.45,
      z,
      rng() * 0.4,
      rng() * TAU,
      rng() * 0.4,
      1.2,
      0.78,
      1.08,
      cHi,
    );
  }
}

function buildCoralReefs(kit, rng) {
  // Dense entry reef gardens (z = 2..-34), framing midground (-34..-156), bioluminescent pops near exit (-160..-194).
  for (let i = 0; i < 66; i++) {
    const side = i % 2 === 0 ? -1 : 1;
    const z = -1 - i * 2.95 + (rng() - 0.5) * 2.0;
    const minAbsX = 7.6 + (z < -150 ? 1.4 : 0);
    const x = side * (minAbsX + rng() * 8.2);
    const scale = 0.8 + rng() * 0.95;
    // Leave clean room right around the shipwreck hull footprint & temple obelisks.
    if (x < -9.5 && x > -19 && z < -37 && z > -64) continue;
    if (abs(x) < 11.2 && z < -77 && z > -83) continue;
    addCoralCluster(kit, x, z, scale, rng);
  }
}

// ---------------------------------------------------------------------------
// 4. Giant Swaying Kelp Forest (Instanced, vertex-shader animated)
// ---------------------------------------------------------------------------
function buildKelp(group, rng) {
  // Build one lush stylized kelp frond: tapered wavy ribbon stem + 7 leaf blades.
  const parts = [];
  const height = 12.0;
  const stem = new T.CylinderGeometry(0.05, 0.14, height, 3, 2);
  stem.translate(0, height * 0.5, 0);
  parts.push(toNonIdx(stem));
  stem.dispose();

  for (let i = 1; i <= 4; i++) {
    const ly = (i / 4.8) * height;
    const side = i % 2 === 0 ? 1 : -1;
    const leaf = new T.PlaneGeometry(1.25 * (1.12 - i * 0.08), 2.35, 1, 1);
    const p = leaf.attributes.position;
    for (let k = 0; k < p.count; k++) {
      const lx = p.getX(k);
      const lyy = p.getY(k);
      // Taper tip & curve slightly outward
      const normY = (lyy + 0.95) / 1.9;
      const wScale = sin(clamp(normY, 0, 1) * PI);
      p.setX(k, lx * max(0.24, wScale));
      p.setZ(k, sin(normY * PI) * 0.18);
    }
    leaf.rotateZ(side * -0.95);
    leaf.rotateY(i * 1.15);
    leaf.translate(side * 0.42, ly, 0);
    parts.push(toNonIdx(leaf));
    leaf.dispose();
  }

  for (const g of parts) {
    if (g.attributes.uv) g.deleteAttribute("uv");
    g.computeVertexNormals();
  }
  const kelpGeo = mergeGeometries(parts, false);
  for (const g of parts) g.dispose();

  const placements = [];
  for (let i = 0; i < 64; i++) {
    const side = i % 2 === 0 ? -1 : 1;
    const z = 4 - rng() * 204;
    const x = side * (8.2 + rng() * 14.5);
    // Keep hero silhouettes clean around temple shrine, shipwreck hull, Kraken arch.
    if (x < -9.5 && x > -19 && z < -37 && z > -63) continue;
    if (z < -82 && z > -126 && abs(x) < 12.2) continue;
    if (z < -176 && z > -202 && abs(x) < 12.5) continue;
    const y = bankHeight(x, z) - 0.3;
    const sc = 0.65 + rng() * 0.9;
    placements.push({ x, y, z, sc, ry: rng() * TAU, phase: rng() * TAU });
  }

  const count = placements.length;
  const phases = new Float32Array(count);
  const tints = new Float32Array(count);
  for (let i = 0; i < count; i++) {
    phases[i] = placements[i].phase;
    tints[i] = rng();
  }
  kelpGeo.setAttribute("aPhase", new T.InstancedBufferAttribute(phases, 1));
  kelpGeo.setAttribute("aTint", new T.InstancedBufferAttribute(tints, 1));

  const mat = new T.ShaderMaterial({
    side: T.DoubleSide,
    fog: true,
    uniforms: T.UniformsUtils.merge([T.UniformsLib.fog, { uTime: { value: 0 } }]),
    vertexShader: `
      #include <fog_pars_vertex>
      attribute float aPhase;
      attribute float aTint;
      uniform float uTime;
      varying float vH;
      varying float vTint;
      varying vec3 vNormalW;
      void main() {
        float hNorm = clamp(position.y / 12.0, 0.0, 1.0);
        vec3 p = position;
        float sway = hNorm * hNorm;
        p.x += sin(uTime * 1.15 + aPhase + position.y * 0.28) * 1.15 * sway;
        p.z += cos(uTime * 0.9 + aPhase * 1.3 + position.y * 0.24) * 0.85 * sway;
        vec4 worldPos = modelMatrix * instanceMatrix * vec4(p, 1.0);
        vec4 mvPosition = viewMatrix * worldPos;
        vH = hNorm;
        vTint = aTint;
        vNormalW = normalize(mat3(modelMatrix * instanceMatrix) * normal);
        gl_Position = projectionMatrix * mvPosition;
        #include <fog_vertex>
      }
    `,
    fragmentShader: `
      #include <fog_pars_fragment>
      varying float vH;
      varying float vTint;
      varying vec3 vNormalW;
      void main() {
        vec3 baseA = vec3(0.06, 0.34, 0.32);
        vec3 baseB = vec3(0.08, 0.42, 0.34);
        vec3 tipA  = vec3(0.24, 0.82, 0.62);
        vec3 tipB  = vec3(0.38, 0.88, 0.56);
        vec3 col = mix(mix(baseA, baseB, vTint), mix(tipA, tipB, vTint), smoothstep(0.05, 0.92, vH));
        vec3 sun = normalize(vec3(-0.35, 0.9, 0.25));
        float ndl = abs(dot(normalize(vNormalW), sun)) * 0.55 + 0.45;
        // Backlit subsurface shimmer near upper tips
        col = col * ndl + vec3(0.08, 0.34, 0.28) * vH * vH;
        gl_FragColor = vec4(col, 1.0);
        #include <fog_fragment>
      }
    `,
  });

  const mesh = new T.InstancedMesh(kelpGeo, mat, count);
  mesh.name = "abyss-kelp";
  mesh.frustumCulled = false;
  const dummy = new T.Object3D();
  for (let i = 0; i < count; i++) {
    const p = placements[i];
    dummy.position.set(p.x, p.y, p.z);
    dummy.rotation.set(0, p.ry, 0);
    dummy.scale.set(p.sc, p.sc * (0.88 + (i % 3) * 0.14), p.sc);
    dummy.updateMatrix();
    mesh.setMatrixAt(i, dummy.matrix);
  }
  mesh.instanceMatrix.needsUpdate = true;
  freeze(mesh);
  group.add(mesh);
  return mat;
}

// ---------------------------------------------------------------------------
// 5. Beautiful Shipwreck Galleon & Treasure Cove (Act I: z = -38 to -64)
// ---------------------------------------------------------------------------
function addTreasureChest(kit, x, y, z, ry, rng) {
  const gPos = new T.Vector3(x, y, z);
  const q = new T.Quaternion().setFromEuler(new T.Euler(0, ry, 0));
  const v = new T.Vector3();
  const place = (lx, ly, lz) => {
    v.set(lx, ly, lz).applyQuaternion(q).add(gPos);
    return [v.x, v.y, v.z];
  };

  // Chest body (mahogany wood + brass corner straps).
  let p = place(0, 0.42, 0);
  kit.add("faceted", new T.BoxGeometry(1.65, 0.84, 1.08), 0x5c341d, p[0], p[1], p[2], 0, ry, 0, 1, 1, 1, 0x804c2a);
  for (const sx of [-0.72, 0, 0.72]) {
    p = place(sx, 0.42, 0);
    kit.add("metal", new T.BoxGeometry(0.11, 0.89, 1.14), 0xffc83d, p[0], p[1], p[2], 0, ry, 0);
  }
  // Lock plate on front.
  p = place(0, 0.56, 0.56);
  kit.add("metal", new T.BoxGeometry(0.28, 0.28, 0.08), 0xffd95c, p[0], p[1], p[2], 0, ry, 0);

  // Open arched lid tilted backward dramatically.
  p = place(0, 1.05, -0.68);
  kit.add(
    "faceted",
    new T.CylinderGeometry(0.54, 0.54, 1.65, 8, 1, false, 0, PI).rotateZ(PI / 2),
    0x6e3d21,
    p[0],
    p[1],
    p[2],
    -1.08,
    ry,
    0,
  );
  for (const sx of [-0.72, 0.72]) {
    p = place(sx, 1.05, -0.68);
    kit.add(
      "metal",
      new T.CylinderGeometry(0.57, 0.57, 0.1, 8, 1, false, 0, PI).rotateZ(PI / 2),
      0xffc83d,
      p[0],
      p[1],
      p[2],
      -1.08,
      ry,
      0,
    );
  }

  // Overflowing pile of shimmering gold coins & glowing gems inside + spilled around!
  p = place(0, 0.82, 0.04);
  kit.add("metal", new T.SphereGeometry(0.56, 8, 5), 0xffd242, p[0], p[1], p[2], 0, ry, 0, 1.25, 0.36, 0.72);
  kit.add("emissive", new T.SphereGeometry(0.32, 8, 6), 0xffd966, p[0], p[1] + 0.08, p[2], 0, 0, 0, 1.4, 0.4, 0.9, null, 1.15);

  const gemColors = [0x33f5a0, 0xff4572, 0x3ec8ff, 0xffde59];
  for (let i = 0; i < 6; i++) {
    const lx = (rng() - 0.5) * 1.1;
    const lz = (rng() - 0.3) * 0.72;
    p = place(lx, 0.95 + rng() * 0.18, lz);
    kit.add(
      "emissive",
      new T.OctahedronGeometry(0.14 + rng() * 0.08, 0),
      gemColors[i % gemColors.length],
      p[0],
      p[1],
      p[2],
      rng(),
      rng() * TAU,
      rng(),
      1,
      1.35,
      1,
      null,
      1.35,
    );
  }
  // Spilled gold coins on the sandbank.
  for (let i = 0; i < 14; i++) {
    const lx = (rng() - 0.5) * 2.8;
    const lz = 0.65 + rng() * 1.8;
    p = place(lx, 0.03, lz);
    kit.add("metal", new T.CylinderGeometry(0.11, 0.11, 0.04, 7), 0xffcf40, p[0], p[1], p[2], rng() * 0.35, rng() * TAU, rng() * 0.35);
  }
}

function buildShipwreck(kit, group, rng) {
  // Position shipwreck safely on left bank (x = -14.8, z = -50), angled heroically toward viewer.
  const sx = -14.8,
    sz = -50.0,
    sy = bankHeight(sx, sz) + 0.55;
  const rotEuler = new T.Euler(0.08, 0.24, -0.34, "YXZ");
  const shipQ = new T.Quaternion().setFromEuler(rotEuler);
  const shipPos = new T.Vector3(sx, sy, sz);
  const shipMat = new T.Matrix4().compose(shipPos, shipQ, new T.Vector3(1, 1, 1));
  const v = new T.Vector3();

  function addShipPart(bucket, geo, cLo, lx, ly, lz, rx = 0, ry = 0, rz = 0, scx = 1, scy = 1, scz = 1, cHi = null, boost = 1) {
    const g = geo.clone();
    const m = new T.Matrix4().compose(
      new T.Vector3(lx, ly, lz),
      new T.Quaternion().setFromEuler(new T.Euler(rx, ry, rz, "YXZ")),
      new T.Vector3(scx, scy, scz),
    );
    g.applyMatrix4(m).applyMatrix4(shipMat);
    geo.dispose();
    kit.add(bucket, g, cLo, 0, 0, 0, 0, 0, 0, 1, 1, 1, cHi, boost);
  }

  // Sculpted galleon hull built from cross-section station ribs (length 21m, half-beam 2.8m).
  const hullSegZ = 16;
  const hullSegR = 12;
  const hullGeo = new T.BufferGeometry();
  const hPos = [];
  const hCol = [];
  const darkWood = new T.Color(0x3f2416);
  const warmWood = new T.Color(0x885634);
  const mossWood = new T.Color(0x3f6861);
  const tmpC = new T.Color();

  function hullPoint(u, vAng) {
    // u: 0 = stern (+Z in ship local? Put bow pointing toward +Z so it faces rider!), 1 = bow.
    const zL = lerp(-10.5, 10.5, u);
    const beamEnv = sin(pow(u, 0.72) * PI) * 0.92 + (1 - u) * 0.52;
    const beam = 2.85 * clamp(beamEnv, 0.08, 1.0);
    const depth = 3.25 + (1 - u) * 1.15; // higher stern castle
    const xL = sin(vAng) * beam;
    const yL = -cos(vAng) * depth * 0.55 + depth * 0.42 + pow(1 - u, 2.0) * 1.6 + pow(u, 2.8) * 1.2;
    return [xL, yL, zL];
  }

  for (let iz = 0; iz < hullSegZ; iz++) {
    const u0 = iz / hullSegZ,
      u1 = (iz + 1) / hullSegZ;
    for (let ir = 0; ir < hullSegR; ir++) {
      const a0 = lerp(-PI * 0.52, PI * 0.52, ir / hullSegR);
      const a1 = lerp(-PI * 0.52, PI * 0.52, (ir + 1) / hullSegR);
      const p00 = hullPoint(u0, a0);
      const p10 = hullPoint(u0, a1);
      const p01 = hullPoint(u1, a0);
      const p11 = hullPoint(u1, a1);
      const tris = [p00, p01, p11, p00, p11, p10];
      for (const p of tris) {
        v.set(p[0], p[1], p[2]).applyMatrix4(shipMat);
        hPos.push(v.x, v.y, v.z);
        const plank = abs(sin(p[1] * 4.5)) * 0.14;
        tmpC.copy(darkWood).lerp(warmWood, smoothstep(-1.0, 2.8, p[1]) + plank);
        tmpC.lerp(mossWood, smoothstep(1.2, -1.2, p[1]) * 0.45);
        hCol.push(tmpC.r, tmpC.g, tmpC.b);
      }
    }
  }
  hullGeo.setAttribute("position", new T.Float32BufferAttribute(hPos, 3));
  hullGeo.setAttribute("color", new T.Float32BufferAttribute(hCol, 3));
  hullGeo.computeVertexNormals();
  kit.addRaw("faceted", hullGeo);

  // Inner hull dark backing + gunwale ribs along top edges.
  for (let i = 0; i < 8; i++) {
    const u = 0.14 + i * 0.1;
    const zL = lerp(-10.5, 10.5, u);
    const beam = 2.65 * clamp(sin(pow(u, 0.72) * PI) * 0.92 + (1 - u) * 0.52, 0.25, 1.0);
    for (const side of [-1, 1]) {
      addShipPart("faceted", new T.BoxGeometry(0.28, 1.8, 0.34), 0x4b2c1a, side * beam * 0.92, 2.35, zL, 0, 0, side * -0.15);
    }
  }

  // Stern castle transom + glowing amber cabin lantern windows!
  addShipPart("faceted", new T.BoxGeometry(4.6, 3.2, 4.4), 0x56321d, 0, 3.6, -8.4, 0, 0, 0, 1, 1, 1, 0x8a5837);
  addShipPart("metal", new T.BoxGeometry(4.9, 0.26, 4.7), 0xd4a442, 0, 5.2, -8.4);
  for (const wx of [-1.25, 0, 1.25]) {
    addShipPart("emissive", new T.BoxGeometry(0.75, 0.92, 0.18), 0xffb347, wx, 3.7, -6.18, 0, 0, 0, 1, 1, 1, null, 1.25);
  }

  // Brass portholes along starboard hull (facing the rider!).
  for (let i = 0; i < 4; i++) {
    const zL = -3.8 + i * 2.55;
    addShipPart("metal", new T.TorusGeometry(0.32, 0.08, 6, 12), 0xdcb152, 2.48, 1.65, zL, 0, PI / 2, 0);
    addShipPart("emissive", new T.CircleGeometry(0.25, 10), 0xffaa38, 2.46, 1.65, zL, 0, PI / 2, 0, 1, 1, 1, null, 1.15);
  }

  // Bowsprit jutting forward-upward (carefully angled along ship Z so it stays well left of lane!).
  addShipPart("smooth", new T.CylinderGeometry(0.11, 0.26, 6.2, 7), 0x5d3921, 0, 3.7, 11.4, 1.14, 0, 0, 1, 1, 1, 0x865636);

  // Towering Main Mast & Fore Mast + Yardarms + Crow's Nest.
  addShipPart("smooth", new T.CylinderGeometry(0.22, 0.36, 14.5, 8), 0x5a3722, 0, 8.2, -1.2, 0, 0, 0, 1, 1, 1, 0x7a4f34);
  addShipPart("smooth", new T.CylinderGeometry(0.38, 0.44, 0.9, 10), 0x452919, 0, 11.2, -1.2);
  addShipPart("smooth", new T.CylinderGeometry(0.14, 0.16, 8.6, 6), 0x623d25, 0, 10.6, -0.5, 0, 0, PI / 2);
  addShipPart("smooth", new T.CylinderGeometry(0.18, 0.28, 11.4, 7), 0x5a3722, 0, 6.8, 5.2, 0.08, 0, 0, 1, 1, 1, 0x7a4f34);
  addShipPart("smooth", new T.CylinderGeometry(0.11, 0.13, 6.6, 6), 0x623d25, 0, 8.5, 5.9, 0, 0, PI / 2);

  // Animated billowing tattered sails (ShaderMaterial attached to ship's world matrix).
  const sailGeo1 = new T.PlaneGeometry(7.2, 5.2, 10, 8);
  sailGeo1.translate(0, 7.9, -0.35);
  const sailGeo2 = new T.PlaneGeometry(5.5, 3.8, 8, 6);
  sailGeo2.translate(0, 6.5, 6.0);
  const sailMerged = mergeGeometries([toNonIdx(sailGeo1), toNonIdx(sailGeo2)], false);
  sailGeo1.dispose();
  sailGeo2.dispose();
  sailMerged.applyMatrix4(shipMat);

  const sailMat = new T.ShaderMaterial({
    side: T.DoubleSide,
    transparent: true,
    uniforms: { uTime: { value: 0 } },
    vertexShader: `
      uniform float uTime;
      varying vec2 vUv;
      varying float vWave;
      void main() {
        vUv = uv;
        vec3 p = position;
        float w = sin(p.y * 0.75 + uTime * 1.4) * cos(p.x * 0.45 - uTime * 0.9);
        float billow = sin(uv.x * 3.14159) * sin(uv.y * 3.14159);
        p.x += w * 0.45 * billow;
        p.z += (0.55 + w * 0.5) * billow;
        vWave = w;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0);
      }
    `,
    fragmentShader: `
      varying vec2 vUv;
      varying float vWave;
      void main() {
        // Stylized weathered sea-cream canvas with tattered bottom edge.
        float tat = sin(vUv.x * 29.0) * 0.08 + sin(vUv.x * 13.0 + 1.2) * 0.06;
        if (vUv.y < 0.1 + tat) discard;
        vec3 col = mix(vec3(0.32, 0.48, 0.52), vec3(0.68, 0.74, 0.68), vUv.y * 0.8 + vWave * 0.15);
        gl_FragColor = vec4(col, 0.86);
      }
    `,
  });
  const sailMesh = freeze(new T.Mesh(sailMerged, sailMat));
  sailMesh.name = "abyss-sails";
  sailMesh.frustumCulled = false;
  group.add(sailMesh);

  // Giant weathered iron anchor planted heroically on the right bank mirroring the wreck!
  const ax = 9.8,
    az = -43.5,
    ay = bankHeight(ax, az);
  kit.add("metal", new T.CylinderGeometry(0.18, 0.24, 5.2, 8), 0x45606e, ax, ay + 2.3, az, 0.15, 0.4, 0.28);
  kit.add("metal", new T.BoxGeometry(2.6, 0.34, 0.36), 0x526f7d, ax - 0.52, ay + 4.0, az + 0.25, 0.15, 0.4, 0.28);
  kit.add("metal", new T.TorusGeometry(0.55, 0.11, 6, 14), 0x79939e, ax - 0.72, ay + 4.85, az + 0.36, 0.15, 0.4, 0.28);
  kit.add("metal", new T.TorusGeometry(1.55, 0.2, 6, 14, PI), 0x45606e, ax + 0.32, ay + 1.35, az - 0.15, 0.15, 0.4, PI + 0.28);

  // Glowing overflowing treasure chests flanking the cove!
  addTreasureChest(kit, 9.6, bankHeight(9.6, -55.5) - 0.05, -55.5, -0.78, rng);
  addTreasureChest(kit, -9.2, bankHeight(-9.2, -39.5) - 0.05, -39.5, 0.72, rng);
  addTreasureChest(kit, -9.6, bankHeight(-9.6, -61.5) - 0.05, -61.5, 1.05, rng);

  // Animated Giant Tridacna Clams with glowing iridescent pearls (1 InstancedMesh for upper valves!).
  const clamSpecs = [
    [8.9, -49.5, -0.95, 1.15],
    [-8.6, -56.5, 0.85, 1.05],
    [10.2, -62.5, -1.15, 0.95],
  ];
  const clamLidGeo = new T.SphereGeometry(0.95, 9, 6, 0, TAU, 0, PI * 0.5);
  clamLidGeo.scale(1.15, 0.55, 0.9);
  clamLidGeo.translate(0, 0.08, 0.8);
  const clamLids = freeze(new T.InstancedMesh(clamLidGeo, new T.MeshLambertMaterial({ color: 0x62a9b8 }), clamSpecs.length));
  clamLids.name = "abyss-clam-lids";
  clamLids.frustumCulled = false;
  group.add(clamLids);
  const clams = [];
  for (let i = 0; i < clamSpecs.length; i++) {
    const [cx, cz, ry, sc] = clamSpecs[i];
    const cy = bankHeight(cx, cz) + 0.05;
    const shellBase = new T.SphereGeometry(0.95 * sc, 9, 6, 0, TAU, PI * 0.5, PI * 0.5);
    kit.add("smooth", shellBase, 0x3b768f, cx, cy + 0.52 * sc, cz, 0, ry, 0, 1.15, 0.55, 0.9, 0x99d2d8);
    // Glowing pearl nestled inside!
    kit.add("emissive", new T.SphereGeometry(0.28 * sc, 10, 8), 0xfff5e0, cx, cy + 0.48 * sc, cz, 0, 0, 0, 1, 1, 1, null, 1.45);
    clams.push({ x: cx - sin(ry) * 0.8 * sc, y: cy + 0.42 * sc, z: cz - cos(ry) * 0.8 * sc, ry, sc, phase: i * 1.9 });
  }
  const clamDummy = new T.Object3D();
  return { sailMat, clams, clamLids, clamDummy };
}

// ---------------------------------------------------------------------------
// 6. Sunken Atlantean Temple, Colonnade, Shrine & Colossus (Act II: -76..-128)
// ---------------------------------------------------------------------------
function addFlutedColumn(kit, x, z, h, broken, rng) {
  const y = bankHeight(x, z) - 0.15;
  // Plinth base
  kit.add("faceted", new T.BoxGeometry(2.15, 0.65, 2.15), 0x5c808c, x, y + 0.3, z, 0, 0, 0, 1, 1, 1, 0x91b4ba);
  kit.add("faceted", new T.BoxGeometry(1.75, 0.42, 1.75), 0x6e94a0, x, y + 0.78, z);

  // Fluted shaft
  const tiltX = broken ? (rng() - 0.5) * 0.18 : 0;
  const tiltZ = broken ? (rng() - 0.5) * 0.22 : 0;
  kit.add(
    "smooth",
    new T.CylinderGeometry(0.66, 0.76, h, 10),
    0x6d939c,
    x,
    y + 0.95 + h * 0.5,
    z,
    tiltX,
    0,
    tiltZ,
    1,
    1,
    1,
    0xa9cbd0,
  );
  // Subtle glowing rune band around column mid-shaft.
  kit.add(
    "emissive",
    new T.CylinderGeometry(0.73, 0.73, 0.22, 10),
    0x3ef0ff,
    x,
    y + 0.95 + h * 0.42,
    z,
    tiltX,
    0,
    tiltZ,
    1,
    1,
    1,
    null,
    1.28,
  );
  if (!broken) {
    // Ornate carved capital + gold ring trim.
    kit.add("metal", new T.CylinderGeometry(0.76, 0.7, 0.24, 10), 0xdcb452, x, y + 0.95 + h + 0.08, z);
    kit.add("faceted", new T.BoxGeometry(2.05, 0.68, 2.05), 0x8db2b8, x, y + 0.95 + h + 0.5, z, 0, 0, 0, 1, 1, 1, 0xb8d6d9);
  } else {
    // Fallen drum segment on the sand nearby (strictly outward of column).
    const fx = x + (x > 0 ? 1.8 : -1.8);
    kit.add("smooth", new T.CylinderGeometry(0.65, 0.68, 1.5, 10), 0x62858f, fx, bankHeight(fx, z + 0.8) + 0.52, z + 0.8, 1.48, rng() * 0.9, 0.25);
  }
}

function addTempleArchway(kit, z, apexClear) {
  // Twin stout monumental gate piers safely outside |x| >= 8.2.
  for (const side of [-1, 1]) {
    const px = side * 9.8;
    const by = bankHeight(px, z) - 0.5;
    const pierH = apexClear - by + 1.4;
    kit.add("faceted", new T.BoxGeometry(2.6, pierH, 2.6), 0x5c808b, px, by + pierH * 0.5, z, 0, 0, 0, 1, 1, 1, 0x9cc0c4);
    kit.add("metal", new T.BoxGeometry(2.85, 0.35, 2.85), 0xdcb24d, px, apexClear - 0.3, z);
    // Glowing vertical Atlantean rune strips on inner pier faces.
    kit.add("emissive", new T.BoxGeometry(0.18, pierH * 0.65, 0.32), 0x45f2ff, px - side * 1.28, by + pierH * 0.55, z, 0, 0, 0, 1, 1, 1, null, 1.38);
  }
  // High-clearance lintel spanning over the entire corridor (bottom >= apexClear).
  kit.add("faceted", new T.BoxGeometry(23.0, 2.0, 3.1), 0x6f949e, 0, apexClear + 1.0, z, 0, 0, 0, 1, 1, 1, 0xb0d1d4);
  kit.add("metal", new T.BoxGeometry(23.4, 0.28, 3.35), 0xe2b74f, 0, apexClear + 0.14, z);
  kit.add("emissive", new T.BoxGeometry(15.2, 0.34, 3.2), 0x4ef5ff, 0, apexClear + 1.0, z, 0, 0, 0, 1, 1, 1, null, 1.32);

  // Carved classical pediment peak above lintel.
  kit.add("faceted", new T.ConeGeometry(12.2, 3.8, 4), 0x7ba1ab, 0, apexClear + 3.9, z, 0, PI * 0.25, 0, 1.35, 1, 0.25, 0xb6d6d8);
  // Glowing aqua sun-disc jewel in center of pediment.
  kit.add("emissive", new T.OctahedronGeometry(0.95, 0), 0x5ff8ff, 0, apexClear + 3.4, z + 1.65, 0, 0, 0, 1, 1.25, 0.5, null, 1.6);
  kit.add("metal", new T.TorusGeometry(1.35, 0.16, 6, 16), 0xffcf4d, 0, apexClear + 3.4, z + 1.55);
}

function buildTemple(kit, group, rng) {
  // 1. Entry Obelisks with glowing rune glyphs at z = -80.
  for (const side of [-1, 1]) {
    const ox = side * 9.6,
      oz = -80;
    const oy = bankHeight(ox, oz) - 0.2;
    kit.add("faceted", new T.BoxGeometry(2.4, 1.3, 2.4), 0x567b87, ox, oy + 0.65, oz);
    kit.add("faceted", new T.CylinderGeometry(0.55, 0.98, 9.2, 4), 0x6c939e, ox, oy + 5.8, oz, 0, PI * 0.25, 0, 1, 1, 1, 0xa8cacf);
    kit.add("metal", new T.ConeGeometry(0.76, 1.45, 4), 0xf0c24f, ox, oy + 11.1, oz, 0, PI * 0.25, 0);
    kit.add("emissive", new T.BoxGeometry(0.24, 5.2, 1.15), 0x42f5ff, ox, oy + 5.5, oz, 0, 0, 0, 1, 1, 1, null, 1.32);
  }

  // 2. Twin high-clearance Monumental Temple Archways (16.4 m headroom!).
  addTempleArchway(kit, -90, 16.4);
  addTempleArchway(kit, -114, 16.8);

  // 3. Fluted Colonnade running down both flanks.
  const colZ = [-98, -106, -122, -128];
  for (let i = 0; i < colZ.length; i++) {
    const cz = colZ[i];
    addFlutedColumn(kit, -9.8, cz, i === 2 ? 7.4 : 11.2, i === 2, rng);
    addFlutedColumn(kit, 9.8, cz, i === 3 ? 6.8 : 11.2, i === 3, rng);
  }

  // 4. Hero Sunken Sanctuary Shrine on right terrace (x = 18.2, z = -104).
  const shX = 18.2,
    shZ = -104,
    shY = bankHeight(shX, shZ) - 0.1;
  for (let s = 0; s < 3; s++) {
    const w = 10.6 - s * 2.2;
    kit.add("faceted", new T.BoxGeometry(w, 1.15, w), 0x628791, shX, shY + s * 1.15, shZ, 0, 0, 0, 1, 1, 1, 0x9ec0c4);
  }
  const deckY = shY + 3.0;
  for (let k = 0; k < 6; k++) {
    const a = (k / 6) * TAU;
    const cx = shX + cos(a) * 3.4;
    const cz = shZ + sin(a) * 3.4;
    kit.add("smooth", new T.CylinderGeometry(0.38, 0.45, 7.6, 8), 0x7ba0a8, cx, deckY + 3.8, cz, 0, 0, 0, 1, 1, 1, 0xb2d2d6);
  }
  // Rotunda broken ring crown.
  kit.add("faceted", new T.TorusGeometry(3.4, 0.55, 6, 16, PI * 1.55), 0x8bb0b8, shX, deckY + 7.6, shZ, PI * 0.5, 0, 0.4);
  kit.add("metal", new T.TorusGeometry(3.45, 0.16, 6, 20), 0xe8bd52, shX, deckY + 7.9, shZ, PI * 0.5, 0, 0);

  // Animated floating Sun-Crystal Orb & Spinning Astrolabe Rings inside shrine!
  const shrineOrbGroup = new T.Group();
  shrineOrbGroup.position.set(shX, deckY + 4.4, shZ);
  const orbCore = new T.Mesh(
    new T.OctahedronGeometry(1.15, 1),
    new T.MeshBasicMaterial({ color: new T.Color(0.35, 1.45, 1.55), toneMapped: false }),
  );
  const ringMat = new T.MeshStandardMaterial({ color: 0xf0c24d, roughness: 0.22, metalness: 0.88 });
  const ringA = new T.Mesh(new T.TorusGeometry(2.0, 0.12, 8, 28), ringMat);
  const ringB = new T.Mesh(new T.TorusGeometry(2.45, 0.09, 8, 32), ringMat);
  ringB.rotation.x = PI * 0.35;
  shrineOrbGroup.add(orbCore, ringA, ringB);
  group.add(shrineOrbGroup);

  // 5. Left Ridge Sea Guardian Colossus Statue (x = -17.0, z = -102).
  const gx = -17.0,
    gz = -102,
    gy = bankHeight(gx, gz) - 0.1;
  const gRot = 0.82; // faces slightly diagonally toward the rider!
  const gPos = new T.Vector3(gx, gy, gz);
  const gQuat = new T.Quaternion().setFromEuler(new T.Euler(0, gRot, 0));
  const gV = new T.Vector3();
  const addGuard = (b, geo, cLo, lx, ly, lz, rx = 0, ry = 0, rz = 0, cHi = null, boost = 1) => {
    gV.set(lx, ly, lz).applyQuaternion(gQuat).add(gPos);
    kit.add(b, geo, cLo, gV.x, gV.y, gV.z, rx, gRot + ry, rz, 1, 1, 1, cHi, boost);
  };
  addGuard("faceted", new T.BoxGeometry(5.8, 2.2, 4.6), 0x4f737f, 0, 1.1, 0, 0, 0, 0, 0x82a7af);
  addGuard("faceted", new T.BoxGeometry(4.4, 5.2, 2.6), 0x628791, 0, 4.8, 0, 0, 0, 0, 0x99bdc2);
  // Broad pauldrons & sculpted head
  addGuard("smooth", new T.SphereGeometry(1.5, 8, 6), 0x7398a3, -2.5, 6.9, 0);
  addGuard("smooth", new T.SphereGeometry(1.5, 8, 6), 0x7398a3, 2.5, 6.9, 0);
  addGuard("smooth", new T.SphereGeometry(1.45, 10, 8), 0x88acb5, 0, 8.9, 0.2);
  // Stylized beard & golden sea crown
  addGuard("faceted", new T.ConeGeometry(1.15, 2.4, 6), 0x628791, 0, 7.6, 0.95, 2.95, 0, 0);
  addGuard("metal", new T.CylinderGeometry(1.55, 1.28, 0.95, 7), 0xebc152, 0, 10.15, 0.15);
  for (let p = 0; p < 5; p++) {
    const ang = -0.8 + p * 0.4;
    addGuard("metal", new T.ConeGeometry(0.24, 1.2, 4), 0xffd560, sin(ang) * 1.38, 10.95, 0.15 + cos(ang) * 1.22);
  }
  // Glowing cyan guardian eyes!
  addGuard("emissive", new T.SphereGeometry(0.24, 6, 6), 0x4dfaff, -0.52, 9.1, 1.48, 0, 0, 0, null, 1.65);
  addGuard("emissive", new T.SphereGeometry(0.24, 6, 6), 0x4dfaff, 0.52, 9.1, 1.48, 0, 0, 0, null, 1.65);
  // Colossal Golden Trident held vertically beside statue.
  addGuard("metal", new T.CylinderGeometry(0.18, 0.2, 13.8, 7), 0xdcb24d, 3.1, 7.4, 1.0, 0, 0, -0.08);
  addGuard("metal", new T.BoxGeometry(2.3, 0.36, 0.36), 0xf0c756, 3.62, 13.8, 1.0, 0, 0, -0.08);
  for (const tx of [-0.95, 0, 0.95]) {
    addGuard("metal", new T.ConeGeometry(0.2, tx === 0 ? 2.4 : 1.7, 4), 0xffe06e, 3.62 + tx, 14.8 + (tx === 0 ? 0.35 : 0), 1.0, 0, 0, -0.08);
  }

  return { shrineOrbGroup, ringA, ringB };
}

// ---------------------------------------------------------------------------
// 7. Interactive Schools of Fish (Instanced, vertex tail-swish, rider-reactive)
// ---------------------------------------------------------------------------
function buildFish(group, rng) {
  // Sleek stylized tropical fish (~44 tris): diamond body + forked tail + dorsal + side fins.
  const parts = [];
  const body = new T.OctahedronGeometry(0.28, 0);
  body.scale(0.55, 0.85, 1.75);
  parts.push(toNonIdx(body));
  body.dispose();

  const tail = new T.ConeGeometry(0.28, 0.56, 4);
  tail.rotateX(-PI / 2);
  tail.scale(0.22, 1.25, 1.0);
  tail.translate(0, 0, -0.58);
  parts.push(toNonIdx(tail));
  tail.dispose();

  const dorsal = new T.ConeGeometry(0.14, 0.32, 3);
  dorsal.scale(0.32, 1.0, 1.6);
  dorsal.translate(0, 0.28, -0.05);
  parts.push(toNonIdx(dorsal));
  dorsal.dispose();

  for (const side of [-1, 1]) {
    const fin = new T.ConeGeometry(0.1, 0.28, 3);
    fin.rotateZ(side * -1.25);
    fin.rotateY(side * -0.45);
    fin.translate(side * 0.2, -0.02, 0.08);
    parts.push(toNonIdx(fin));
    fin.dispose();
  }
  for (const g of parts) {
    if (g.attributes.uv) g.deleteAttribute("uv");
    g.computeVertexNormals();
  }
  const fishGeo = mergeGeometries(parts, false);
  for (const g of parts) g.dispose();

  const TOTAL_FISH = 90;
  const schools = [
    { zBase: -16, xOff: -3.2, yBase: 3.6, rX: 5.5, rY: 1.9, rZ: 10, count: 18, color: 0xffaa38, speed: 0.72, dir: 1 },
    { zBase: -52, xOff: 3.8, yBase: 4.5, rX: 6.2, rY: 2.3, rZ: 12, count: 18, color: 0x38d8ff, speed: 0.65, dir: -1 },
    { zBase: -96, xOff: 0.0, yBase: 5.2, rX: 7.4, rY: 2.6, rZ: 14, count: 18, color: 0xffdf55, speed: 0.78, dir: 1 },
    { zBase: -136, xOff: -3.0, yBase: 4.8, rX: 6.8, rY: 2.4, rZ: 13, count: 18, color: 0x62f5c8, speed: 0.82, dir: -1 },
    { zBase: -168, xOff: 2.2, yBase: 5.6, rX: 6.2, rY: 2.5, rZ: 12, count: 18, color: 0xff6b96, speed: 0.88, dir: 1 },
  ];

  // Per-fish state arrays (flat typed arrays => zero GC pressure).
  const px = new Float32Array(TOTAL_FISH);
  const py = new Float32Array(TOTAL_FISH);
  const pz = new Float32Array(TOTAL_FISH);
  const vx = new Float32Array(TOTAL_FISH);
  const vy = new Float32Array(TOTAL_FISH);
  const vz = new Float32Array(TOTAL_FISH);
  const sc = new Float32Array(TOTAL_FISH);
  const phase = new Float32Array(TOTAL_FISH);
  const schoolIdx = new Uint8Array(TOTAL_FISH);
  const homeOx = new Float32Array(TOTAL_FISH);
  const homeOy = new Float32Array(TOTAL_FISH);
  const homeOz = new Float32Array(TOTAL_FISH);
  const boostArr = new Float32Array(TOTAL_FISH);

  const colorAttr = new Float32Array(TOTAL_FISH * 3);
  const tmpC = new T.Color();
  let idx = 0;
  for (let s = 0; s < schools.length; s++) {
    const sch = schools[s];
    for (let k = 0; k < sch.count; k++) {
      schoolIdx[idx] = s;
      homeOx[idx] = (rng() - 0.5) * 6.8;
      homeOy[idx] = (rng() - 0.5) * 2.8;
      homeOz[idx] = (rng() - 0.5) * 11.0;
      sc[idx] = 0.72 + rng() * 0.78;
      phase[idx] = rng() * TAU;
      boostArr[idx] = 0;

      tmpC.setHex(sch.color);
      tmpC.offsetHSL((rng() - 0.5) * 0.05, (rng() - 0.5) * 0.08, (rng() - 0.5) * 0.12);
      colorAttr[idx * 3] = tmpC.r;
      colorAttr[idx * 3 + 1] = tmpC.g;
      colorAttr[idx * 3 + 2] = tmpC.b;
      idx++;
    }
  }

  const instPhase = new T.InstancedBufferAttribute(phase, 1);
  const instBoost = new T.InstancedBufferAttribute(boostArr, 1);
  const instColor = new T.InstancedBufferAttribute(colorAttr, 3);
  fishGeo.setAttribute("aPhase", instPhase);
  fishGeo.setAttribute("aBoost", instBoost);
  fishGeo.setAttribute("aColor", instColor);

  const fishMat = new T.ShaderMaterial({
    fog: true,
    uniforms: T.UniformsUtils.merge([T.UniformsLib.fog, { uTime: { value: 0 } }]),
    vertexShader: `
      #include <fog_pars_vertex>
      attribute float aPhase;
      attribute float aBoost;
      attribute vec3 aColor;
      uniform float uTime;
      varying vec3 vColor;
      varying vec3 vNormalW;
      void main() {
        vec3 p = position;
        // Organic S-curve swimming tail-swish accelerating when fleeing the rider.
        float freq = 9.0 + aBoost * 9.5;
        float behind = clamp((-p.z + 0.1) / 0.85, 0.0, 1.0);
        p.x += sin(uTime * freq + aPhase - p.z * 5.2) * (0.12 + aBoost * 0.12) * behind * behind;
        vec4 worldPos = modelMatrix * instanceMatrix * vec4(p, 1.0);
        vec4 mvPosition = viewMatrix * worldPos;
        vColor = aColor;
        vNormalW = normalize(mat3(modelMatrix * instanceMatrix) * normal);
        gl_Position = projectionMatrix * mvPosition;
        #include <fog_vertex>
      }
    `,
    fragmentShader: `
      #include <fog_pars_fragment>
      varying vec3 vColor;
      varying vec3 vNormalW;
      void main() {
        vec3 sun = normalize(vec3(-0.3, 0.88, 0.35));
        float ndl = max(dot(normalize(vNormalW), sun), 0.0);
        float rim = pow(1.0 - abs(vNormalW.z), 2.0) * 0.35;
        vec3 col = vColor * (0.48 + ndl * 0.72) + vec3(0.45, 0.95, 1.0) * rim;
        gl_FragColor = vec4(col, 1.0);
        #include <fog_fragment>
      }
    `,
  });

  const mesh = freeze(new T.InstancedMesh(fishGeo, fishMat, TOTAL_FISH));
  mesh.name = "abyss-fish";
  mesh.frustumCulled = false;
  group.add(mesh);

  const dummy = new T.Object3D();
  const targetDir = new T.Vector3();
  const fishUp = new T.Vector3(0, 1, 0);
  const lookMat = new T.Matrix4();
  const zeroVec = new T.Vector3(0, 0, 0);

  function reset() {
    for (let i = 0; i < TOTAL_FISH; i++) {
      const sch = schools[schoolIdx[i]];
      px[i] = sch.xOff + homeOx[i];
      py[i] = sch.yBase + homeOy[i];
      pz[i] = sch.zBase + homeOz[i];
      vx[i] = 0;
      vy[i] = 0;
      vz[i] = -sch.dir * 2.5;
      boostArr[i] = 0;
    }
    instBoost.needsUpdate = true;
  }
  reset();

  function update(d, t, dt, riderX, riderY) {
    fishMat.uniforms.uTime.value = t;
    const riderZ = -d;
    const safeDt = clamp(dt, 0, 0.08);
    const active = safeDt > 0;

    for (let i = 0; i < TOTAL_FISH; i++) {
      const sch = schools[schoolIdx[i]];
      // Flowing ribbon orbit for each school centroid.
      const st = t * sch.speed * sch.dir + schoolIdx[i] * 1.7;
      const cx = sch.xOff + sin(st * 0.55) * sch.rX;
      const cy = sch.yBase + sin(st * 0.9) * sch.rY;
      const cz = sch.zBase + cos(st * 0.42) * sch.rZ;

      const tx = cx + homeOx[i] + sin(t * 1.2 + phase[i]) * 0.9;
      const ty = cy + homeOy[i] + cos(t * 1.0 + phase[i] * 1.2) * 0.55;
      const tz = cz + homeOz[i] + sin(t * 0.8 + phase[i] * 0.7) * 1.3;

      if (active) {
        // Gentle homing toward school slot.
        vx[i] += (tx - px[i]) * 1.9 * safeDt;
        vy[i] += (ty - py[i]) * 2.1 * safeDt;
        vz[i] += (tz - pz[i]) * 1.7 * safeDt;

        // Dramatic rider parting / darting reaction!
        const dx = px[i] - riderX;
        const dy = py[i] - (riderY + 1.2);
        const dz = pz[i] - riderZ;
        const distSq = dx * dx + dy * dy + dz * dz;
        if (distSq < 196) {
          const dist = max(sqrt(distSq), 0.35);
          const panic = pow(1 - dist / 14.0, 1.5);
          const lateralSign = dx >= 0 ? 1 : -1;
          vx[i] += (dx / dist + lateralSign * 0.85) * 26.0 * panic * safeDt;
          vy[i] += (dy / dist + 0.38) * 14.0 * panic * safeDt;
          vz[i] += (dz / dist - 0.5) * 12.0 * panic * safeDt;
          boostArr[i] = min(1.0, boostArr[i] + panic * 3.8 * safeDt);
        } else {
          boostArr[i] = max(0.0, boostArr[i] - 1.6 * safeDt);
        }

        // Smooth velocity damping & speed cap.
        const damp = pow(0.18, safeDt);
        vx[i] *= damp;
        vy[i] *= damp;
        vz[i] *= damp;
        const spd = sqrt(vx[i] * vx[i] + vy[i] * vy[i] + vz[i] * vz[i]);
        if (spd > 15.0) {
          const f = 15.0 / spd;
          vx[i] *= f;
          vy[i] *= f;
          vz[i] *= f;
        }
        px[i] += vx[i] * safeDt;
        py[i] = clamp(py[i] + vy[i] * safeDt, 1.4, 15.8);
        pz[i] = clamp(pz[i] + vz[i] * safeDt, -206, 6);
        px[i] = clamp(px[i], -14.5, 14.5);
      } else {
        // Initial frame / dt === 0 still shows graceful schools at home.
        px[i] = tx;
        py[i] = ty;
        pz[i] = tz;
      }

      targetDir.set(vx[i], vy[i], vz[i]);
      if (targetDir.lengthSq() < 0.04) {
        targetDir.set(cos(st * 0.55) * sch.dir, 0, -sin(st * 0.42) * sch.dir);
      }
      targetDir.normalize();
      dummy.position.set(px[i], py[i], pz[i]);
      lookMat.lookAt(targetDir, zeroVec, fishUp);
      dummy.quaternion.setFromRotationMatrix(lookMat);
      const s = sc[i];
      dummy.scale.set(s, s, s);
      dummy.updateMatrix();
      mesh.setMatrixAt(i, dummy.matrix);
    }
    mesh.instanceMatrix.needsUpdate = true;
    instBoost.needsUpdate = true;
  }

  return { update, reset };
}

// ---------------------------------------------------------------------------
// 8. Bioluminescent Pulsing Jellyfish (Instanced bells + flowing tentacles)
// ---------------------------------------------------------------------------
function buildJellyfish(group, rng) {
  const COUNT = 12;
  // Bell dome geometry.
  const bellGeo = new T.SphereGeometry(0.95, 6, 4, 0, TAU, 0, PI * 0.62);
  // Flowing 4-ribbon tentacle skirt hanging downward (mobile-lean segments).
  const tParts = [];
  for (let i = 0; i < 4; i++) {
    const a = (i / 4) * TAU;
    const rib = new T.CylinderGeometry(0.06, 0.015, 2.8, 3, 2);
    rib.translate(cos(a) * 0.38, -1.35, sin(a) * 0.38);
    tParts.push(toNonIdx(rib));
    rib.dispose();
  }
  const tentGeo = mergeGeometries(tParts, false);
  for (const g of tParts) g.dispose();

  const anchors = [];
  const palette = [0xff5ed8, 0x45f5ff, 0xff9d5c, 0x9e7bff, 0x56ffc4];
  const phases = new Float32Array(COUNT);
  const colors = new Float32Array(COUNT * 3);
  const c = new T.Color();

  for (let i = 0; i < COUNT; i++) {
    const highOverLane = i % 3 === 0;
    const side = i % 2 === 0 ? -1 : 1;
    const x = highOverLane ? (rng() - 0.5) * 11.0 : side * (7.6 + rng() * 6.8);
    const y = highOverLane ? 16.0 + rng() * 5.2 : 3.2 + rng() * 9.5;
    const z = -12 - i * 8.1 + (rng() - 0.5) * 4.5;
    anchors.push({ x, y, z, sc: 0.62 + rng() * 0.65, speed: 0.55 + rng() * 0.5, phase: rng() * TAU });
    phases[i] = anchors[i].phase;
    c.setHex(palette[i % palette.length]);
    colors[i * 3] = c.r;
    colors[i * 3 + 1] = c.g;
    colors[i * 3 + 2] = c.b;
  }

  bellGeo.setAttribute("aPhase", new T.InstancedBufferAttribute(phases, 1));
  bellGeo.setAttribute("aColor", new T.InstancedBufferAttribute(colors, 3));
  tentGeo.setAttribute("aPhase", new T.InstancedBufferAttribute(phases, 1));
  tentGeo.setAttribute("aColor", new T.InstancedBufferAttribute(colors, 3));

  const bellMat = new T.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: T.AdditiveBlending,
    side: T.DoubleSide,
    uniforms: { uTime: { value: 0 } },
    vertexShader: `
      attribute float aPhase;
      attribute vec3 aColor;
      uniform float uTime;
      varying vec3 vColor;
      varying vec3 vNormalV;
      varying float vRim;
      void main() {
        float pulse = sin(uTime * 2.1 + aPhase);
        float skirt = smoothstep(0.65, -0.35, position.y);
        vec3 p = position;
        // Classic jellyfish bell contraction & billowing flare!
        float radial = 1.0 + pulse * 0.22 * skirt;
        p.xz *= radial;
        p.y += -pulse * 0.14 * (1.0 - skirt);
        vec4 mvPos = modelViewMatrix * instanceMatrix * vec4(p, 1.0);
        vNormalV = normalize(normalMatrix * mat3(instanceMatrix) * normal);
        vec3 viewDir = normalize(-mvPos.xyz);
        vRim = pow(1.0 - abs(dot(vNormalV, viewDir)), 1.6);
        vColor = aColor * (0.75 + 0.35 * (0.5 + 0.5 * pulse));
        gl_Position = projectionMatrix * mvPos;
      }
    `,
    fragmentShader: `
      varying vec3 vColor;
      varying float vRim;
      void main() {
        float alpha = 0.24 + vRim * 0.68;
        vec3 col = mix(vColor * 0.65, vColor * 1.45 + vec3(0.25), vRim);
        gl_FragColor = vec4(col * alpha, alpha);
      }
    `,
  });

  const tentMat = new T.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: T.AdditiveBlending,
    uniforms: { uTime: { value: 0 } },
    vertexShader: `
      attribute float aPhase;
      attribute vec3 aColor;
      uniform float uTime;
      varying vec3 vColor;
      varying float vFade;
      void main() {
        float down = clamp(-position.y / 2.8, 0.0, 1.0);
        vec3 p = position;
        p.x += sin(uTime * 2.1 + aPhase - down * 4.2) * 0.36 * down;
        p.z += cos(uTime * 1.8 + aPhase * 1.2 - down * 3.8) * 0.34 * down;
        vFade = 1.0 - down * 0.85;
        vColor = aColor;
        gl_Position = projectionMatrix * modelViewMatrix * instanceMatrix * vec4(p, 1.0);
      }
    `,
    fragmentShader: `
      varying vec3 vColor;
      varying float vFade;
      void main() {
        gl_FragColor = vec4(vColor * vFade * 0.85, vFade * 0.72);
      }
    `,
  });

  const bells = freeze(new T.InstancedMesh(bellGeo, bellMat, COUNT));
  const tents = freeze(new T.InstancedMesh(tentGeo, tentMat, COUNT));
  bells.name = "abyss-jelly-bells";
  tents.name = "abyss-jelly-tents";
  bells.frustumCulled = tents.frustumCulled = false;
  group.add(bells, tents);

  const dummy = new T.Object3D();
  function update(t) {
    bellMat.uniforms.uTime.value = t;
    tentMat.uniforms.uTime.value = t;
    for (let i = 0; i < COUNT; i++) {
      const a = anchors[i];
      const bob = sin(t * a.speed + a.phase) * 0.85;
      const swayX = cos(t * 0.38 + a.phase) * 0.55;
      dummy.position.set(a.x + swayX, a.y + bob, a.z);
      dummy.rotation.set(sin(t * 0.45 + a.phase) * 0.14, a.phase, cos(t * 0.42 + a.phase) * 0.14);
      dummy.scale.setScalar(a.sc);
      dummy.updateMatrix();
      bells.setMatrixAt(i, dummy.matrix);
      tents.setMatrixAt(i, dummy.matrix);
    }
    bells.instanceMatrix.needsUpdate = true;
    tents.instanceMatrix.needsUpdate = true;
  }

  return { update };
}

// ---------------------------------------------------------------------------
// 9. Giant Celestial Humpback Whale (Act III: hero sweeping arch y >= 17.5!)
// ---------------------------------------------------------------------------
function buildWhale(group) {
  const whaleRoot = new T.Group();
  whaleRoot.name = "abyss-whale";

  // Smooth lofted whale body: nose at +Z (+11m), tail peduncle at -Z (-13m).
  const segL = 26;
  const segR = 16;
  const bodyPos = [];
  const bodyUv = [];
  const bellyMask = [];

  function whaleRing(u, a) {
    // u: 0 nose -> 1 tail tip
    const z = lerp(10.5, -13.5, u);
    // Graceful humpback silhouette width & height profile.
    const w = sin(pow(u, 0.6) * PI) * 2.55 * (1 - 0.32 * u) + 0.12;
    const h = sin(pow(u, 0.58) * PI) * 2.25 * (1 - 0.24 * u) + 0.12;
    const archY = sin(u * PI) * 0.45 - (u > 0.65 ? (u - 0.65) * 0.9 : 0);
    const x = sin(a) * w;
    let y = cos(a) * h + archY;
    // Slight ventral throat pleat flattening
    if (cos(a) < -0.25 && u < 0.5) y += 0.18 * sin(u * PI * 2);
    return [x, y, z];
  }

  for (let i = 0; i < segL; i++) {
    const u0 = i / segL,
      u1 = (i + 1) / segL;
    for (let j = 0; j < segR; j++) {
      const a0 = (j / segR) * TAU,
        a1 = ((j + 1) / segR) * TAU;
      const p00 = whaleRing(u0, a0),
        p10 = whaleRing(u0, a1);
      const p01 = whaleRing(u1, a0),
        p11 = whaleRing(u1, a1);
      const tris = [
        [p00, u0, a0],
        [p01, u1, a0],
        [p11, u1, a1],
        [p00, u0, a0],
        [p11, u1, a1],
        [p10, u0, a1],
      ];
      for (const [p, u, a] of tris) {
        bodyPos.push(p[0], p[1], p[2]);
        bodyUv.push(u, a / TAU);
        bellyMask.push(clamp((-cos(a) - 0.05) * 1.4, 0, 1));
      }
    }
  }

  const parts = [];
  const bodyGeo = new T.BufferGeometry();
  bodyGeo.setAttribute("position", new T.Float32BufferAttribute(bodyPos, 3));
  bodyGeo.setAttribute("uv", new T.Float32BufferAttribute(bodyUv, 2));
  bodyGeo.setAttribute("aBelly", new T.Float32BufferAttribute(bellyMask, 1));
  bodyGeo.computeVertexNormals();
  parts.push(bodyGeo);

  // Sweeping deeply notched humpback tail fluke at z = -13.5!
  const flukeShape = new T.Shape();
  flukeShape.moveTo(0, 0);
  flukeShape.quadraticCurveTo(2.4, 1.4, 6.4, -0.45);
  flukeShape.quadraticCurveTo(3.2, -0.8, 0.3, -1.7);
  flukeShape.lineTo(0, -1.1);
  flukeShape.lineTo(-0.3, -1.7);
  flukeShape.quadraticCurveTo(-3.2, -0.8, -6.4, -0.45);
  flukeShape.quadraticCurveTo(-2.4, 1.4, 0, 0);
  const flukeGeo = new T.ExtrudeGeometry(flukeShape, { depth: 0.28, bevelEnabled: true, bevelThickness: 0.08, bevelSize: 0.08, bevelSegments: 2 });
  flukeGeo.rotateX(PI / 2);
  flukeGeo.translate(0, -0.25, -13.1);
  const fNon = toNonIdx(flukeGeo);
  flukeGeo.dispose();
  fNon.setAttribute("aBelly", new T.BufferAttribute(new Float32Array(fNon.attributes.position.count).fill(0.35), 1));
  parts.push(fNon);

  // Broad graceful pectoral wing-fins (left & right).
  for (const side of [-1, 1]) {
    const finShape = new T.Shape();
    finShape.moveTo(0, 0);
    finShape.quadraticCurveTo(side * 2.8, -0.6, side * 7.8, -3.2);
    finShape.quadraticCurveTo(side * 5.2, -3.8, side * 2.0, -2.2);
    finShape.lineTo(0, -1.2);
    const finGeo = new T.ExtrudeGeometry(finShape, { depth: 0.24, bevelEnabled: true, bevelThickness: 0.08, bevelSize: 0.08, bevelSegments: 2 });
    finGeo.rotateX(PI / 2);
    finGeo.rotateZ(side * -0.22);
    finGeo.translate(side * 1.95, -0.45, 3.8);
    const wNon = toNonIdx(finGeo);
    finGeo.dispose();
    wNon.setAttribute("aBelly", new T.BufferAttribute(new Float32Array(wNon.attributes.position.count).fill(0.75), 1));
    parts.push(wNon);
  }

  // Stylized small dorsal ridge bump.
  const dorsal = toNonIdx(new T.ConeGeometry(0.65, 1.4, 5));
  dorsal.rotateX(-0.5);
  dorsal.scale(0.45, 1, 1.6);
  dorsal.translate(0, 1.65, -4.6);
  dorsal.setAttribute("aBelly", new T.BufferAttribute(new Float32Array(dorsal.attributes.position.count).fill(0), 1));
  parts.push(dorsal);

  for (const g of parts) {
    if (!g.attributes.uv) {
      const cnt = g.attributes.position.count;
      g.setAttribute("uv", new T.BufferAttribute(new Float32Array(cnt * 2), 2));
    }
    g.computeVertexNormals();
  }
  const whaleGeo = mergeGeometries(parts, false);
  for (const g of parts) g.dispose();

  const whaleMat = new T.ShaderMaterial({
    fog: true,
    uniforms: T.UniformsUtils.merge([T.UniformsLib.fog, { uTime: { value: 0 } }]),
    vertexShader: `
      #include <fog_pars_vertex>
      attribute float aBelly;
      uniform float uTime;
      varying float vBelly;
      varying vec3 vNormalW;
      varying vec3 vLocal;
      void main() {
        vec3 p = position;
        // Travelling sinusoidal whale power-stroke from mid-body to tail fluke!
        float tailMask = smoothstep(2.0, -14.0, p.z);
        float wave = sin(uTime * 2.15 + p.z * 0.24) * 2.35 * tailMask * tailMask;
        p.y += wave;
        // Gentle graceful pectoral fin flapping!
        float wingDist = smoothstep(2.0, 9.0, abs(p.x));
        p.y += sin(uTime * 1.15 - 0.8) * 1.15 * wingDist;

        vBelly = aBelly;
        vLocal = p;
        vec4 worldPos = modelMatrix * vec4(p, 1.0);
        vec4 mvPosition = viewMatrix * worldPos;
        vNormalW = normalize(mat3(modelMatrix) * normal);
        gl_Position = projectionMatrix * mvPosition;
        #include <fog_vertex>
      }
    `,
    fragmentShader: `
      #include <fog_pars_fragment>
      uniform float uTime;
      varying float vBelly;
      varying vec3 vNormalW;
      varying vec3 vLocal;
      void main() {
        vec3 backCol  = vec3(0.08, 0.24, 0.48);
        vec3 flankCol = vec3(0.14, 0.48, 0.72);
        vec3 bellyCol = vec3(0.56, 0.88, 0.94);
        vec3 col = mix(backCol, flankCol, smoothstep(-0.2, 0.45, vBelly));
        col = mix(col, bellyCol, smoothstep(0.45, 0.92, vBelly));

        // Glowing celestial bioluminescent constellation dots & flank stripes!
        float stripe = pow(max(0.0, sin(vLocal.z * 1.35 + vLocal.y * 0.6)), 10.0) * smoothstep(0.0, 0.4, 1.0 - abs(vBelly - 0.35) * 3.0);
        float pulse = 0.7 + 0.3 * sin(uTime * 2.4 + vLocal.z * 0.4);
        vec3 bio = vec3(0.35, 1.0, 1.08) * stripe * 0.78 * pulse;

        vec3 sun = normalize(vec3(-0.35, 0.9, 0.28));
        float ndl = max(dot(normalize(vNormalW), sun), 0.0);
        float rim = pow(1.0 - max(0.0, normalize(vNormalW).y), 2.2) * 0.38;
        col = col * (0.45 + ndl * 0.68) + vec3(0.32, 0.84, 1.0) * rim + bio;
        gl_FragColor = vec4(col, 1.0);
        #include <fog_fragment>
      }
    `,
  });

  const whaleMesh = freeze(new T.Mesh(whaleGeo, whaleMat));
  whaleRoot.add(whaleMesh);

  // Soft glowing eyes on the whale head (merged into 1 draw call).
  const eyeMat = new T.MeshBasicMaterial({ color: new T.Color(0.5, 1.5, 1.6), toneMapped: false });
  const wEyeParts = [-1, 1].map((side) => new T.SphereGeometry(0.22, 8, 6).translate(side * 2.15, 0.42, 6.2));
  const wEyeGeo = mergeGeometries(wEyeParts, false);
  for (const g of wEyeParts) g.dispose();
  whaleRoot.add(freeze(new T.Mesh(wEyeGeo, eyeMat)));
  whaleRoot.frustumCulled = false;
  group.add(whaleRoot);

  // Smooth majestic sweeping overhead path (ALWAYS >= 18.2m over the lane!).
  const whaleCurve = new T.CatmullRomCurve3(
    [
      new T.Vector3(24, 13.5, -118),
      new T.Vector3(14, 18.2, -134),
      new T.Vector3(0, 21.8, -148),
      new T.Vector3(-15, 19.6, -158),
      new T.Vector3(-26, 14.5, -142),
      new T.Vector3(-14, 19.0, -124),
      new T.Vector3(2, 22.8, -112),
      new T.Vector3(18, 18.5, -108),
    ],
    true,
  );
  const posTmp = new T.Vector3();
  const aheadTmp = new T.Vector3();
  const dirTmp = new T.Vector3();
  const upVec = new T.Vector3(0, 1, 0);
  const lookM = new T.Matrix4();
  const zero = new T.Vector3();

  function update(d, t) {
    whaleMat.uniforms.uTime.value = t;
    // Blend gentle time orbit with progression anticipation so hero crest happens as rider approaches!
    const progressBias = smoothstep(75, 145, d) * 0.22;
    const u = ((t * 0.052 + progressBias) % 1 + 1) % 1;
    whaleCurve.getPointAt(u, posTmp);
    whaleCurve.getPointAt((u + 0.025) % 1, aheadTmp);
    // Guarantee huge vertical clearance above rider & camera everywhere near corridor center!
    if (abs(posTmp.x) < 12.0) posTmp.y = max(posTmp.y, 18.8);
    whaleRoot.position.copy(posTmp);
    dirTmp.subVectors(aheadTmp, posTmp).normalize();
    lookM.lookAt(dirTmp, zero, upVec);
    whaleRoot.quaternion.setFromRotationMatrix(lookM);
    whaleRoot.rotateZ(sin(u * TAU) * 0.24);
  }

  return { update, whaleRoot };
}

// ---------------------------------------------------------------------------
// 10. Colossal Kraken Archway (Act IV: z = -182, apex clear y >= 15.8!)
// ---------------------------------------------------------------------------
function buildKrakenArch(group) {
  const krakenRoot = new T.Group();
  krakenRoot.name = "abyss-kraken";
  const z = -182;

  // Mantle / bulbous squid-octopus head crowning the archway with bioluminescent dappled spots!
  const mantleMat = new T.ShaderMaterial({
    fog: true,
    uniforms: T.UniformsUtils.merge([T.UniformsLib.fog, { uTime: { value: 0 } }]),
    vertexShader: `
      #include <fog_pars_vertex>
      varying vec3 vNormalW;
      varying vec3 vLocal;
      void main() {
        vLocal = position;
        vNormalW = normalize(mat3(modelMatrix) * normal);
        vec4 mvPosition = modelViewMatrix * vec4(position, 1.0);
        gl_Position = projectionMatrix * mvPosition;
        #include <fog_vertex>
      }
    `,
    fragmentShader: `
      #include <fog_pars_fragment>
      uniform float uTime;
      varying vec3 vNormalW;
      varying vec3 vLocal;
      void main() {
        vec3 base = mix(vec3(0.42, 0.09, 0.3), vec3(0.68, 0.16, 0.44), smoothstep(-3.0, 3.2, vLocal.y));
        // Subtle pulsing abyssal bio-spots on crown dome
        float spots = pow(max(0.0, sin(vLocal.x * 2.1) * cos(vLocal.y * 1.9 + 0.5) * sin(vLocal.z * 2.0)), 6.0);
        float pulse = 0.65 + 0.35 * sin(uTime * 2.0 + vLocal.x * 0.6);
        vec3 sun = normalize(vec3(-0.3, 0.86, 0.42));
        float ndl = max(dot(normalize(vNormalW), sun), 0.0);
        float rim = pow(1.0 - max(0.0, abs(normalize(vNormalW).z)), 2.0) * 0.42;
        vec3 col = base * (0.44 + ndl * 0.72) + vec3(0.28, 0.95, 1.1) * spots * pulse * 0.78 + vec3(0.75, 0.25, 0.85) * rim;
        gl_FragColor = vec4(col, 1.0);
        #include <fog_fragment>
      }
    `,
  });
  const mantle = new T.Mesh(new T.SphereGeometry(4.2, 8, 6), mantleMat);
  mantle.scale.set(1.22, 1.48, 0.96);
  mantle.position.set(0, 22.8, z);
  krakenRoot.add(mantle);

  // Subtle dorsal head ridge fin flaps (merged into 1 draw call).
  const finParts = [-1, 1].map((side) => {
    const fg = new T.SphereGeometry(2.4, 7, 5);
    fg.scale(1.3, 0.42, 0.72).rotateZ(side * 0.36).translate(side * 4.2, 23.6, z - 0.8);
    return fg;
  });
  const finGeo = mergeGeometries(finParts, false);
  for (const g of finParts) g.dispose();
  krakenRoot.add(freeze(new T.Mesh(finGeo, mantleMat)));

  // Fierce glowing golden-amber Kraken eyes facing down the approaching course (merged pairs!).
  const eyeGlow = new T.MeshBasicMaterial({ color: new T.Color(1.75, 1.25, 0.18), toneMapped: false });
  const pupilMat = new T.MeshBasicMaterial({ color: 0x160516 });
  const kEyeParts = [-1, 1].map((side) => new T.SphereGeometry(0.88, 8, 6).translate(side * 2.15, 19.8, z + 3.45));
  const kPupilParts = [-1, 1].map((side) => new T.BoxGeometry(0.28, 1.15, 0.35).translate(side * 2.15, 19.8, z + 4.19));
  const kEyeGeo = mergeGeometries(kEyeParts, false);
  const kPupilGeo = mergeGeometries(kPupilParts, false);
  for (const g of [...kEyeParts, ...kPupilParts]) g.dispose();
  krakenRoot.add(freeze(new T.Mesh(kEyeGeo, eyeGlow)), freeze(new T.Mesh(kPupilGeo, pupilMat)));

  // 8 Smooth Tapered Arching Tentacles with glowing suction cups (1 merged GPU-animated mesh!).
  const tentParts = [];
  const tUvMeta = [];
  const tentConfigs = [
    // Two primary monumental archway arms gripping the seabed at |x| ≈ 10.5.
    { side: -1, pts: [[-2.4, 19.0, z + 0.8], [-8.8, 17.6, z + 1.2], [-11.5, 10.8, z + 0.4], [-9.2, 3.2, z + 1.2], [-11.8, -0.5, z + 0.2]], r0: 1.55, r1: 0.55 },
    { side: 1, pts: [[2.4, 19.0, z + 0.8], [8.8, 17.6, z + 1.2], [11.5, 10.8, z + 0.4], [9.2, 3.2, z + 1.2], [11.8, -0.5, z + 0.2]], r0: 1.55, r1: 0.55 },
    // Two dramatic forward-curling arms framing the corridor entrance!
    { side: -1, pts: [[-3.2, 19.4, z + 2.2], [-9.5, 15.8, z + 5.6], [-10.8, 8.8, z + 7.2], [-8.5, 5.2, z + 9.2], [-10.2, 8.6, z + 11.4]], r0: 1.35, r1: 0.22 },
    { side: 1, pts: [[3.2, 19.4, z + 2.2], [9.5, 15.8, z + 5.6], [10.8, 8.8, z + 7.2], [8.5, 5.2, z + 9.2], [10.2, 8.6, z + 11.4]], r0: 1.35, r1: 0.22 },
    // Two soaring outer crown tentacles sweeping high into the abyss!
    { side: -1, pts: [[-3.6, 20.8, z - 0.8], [-12.5, 22.8, z - 1.5], [-16.8, 16.2, z - 2.6], [-13.5, 8.8, z - 3.2], [-15.2, 1.0, z - 2.0]], r0: 1.28, r1: 0.28 },
    { side: 1, pts: [[3.6, 20.8, z - 0.8], [12.5, 22.8, z - 1.5], [16.8, 16.2, z - 2.6], [13.5, 8.8, z - 3.2], [15.2, 1.0, z - 2.0]], r0: 1.28, r1: 0.28 },
    // Two rear twisting archway arms adding deep 3D silhouette depth.
    { side: -1, pts: [[-2.6, 19.2, z - 2.6], [-9.2, 17.8, z - 5.2], [-12.2, 10.6, z - 6.6], [-9.8, 3.8, z - 5.4], [-11.4, -0.5, z - 6.2]], r0: 1.3, r1: 0.35 },
    { side: 1, pts: [[2.6, 19.2, z - 2.6], [9.2, 17.8, z - 5.2], [12.2, 10.6, z - 6.6], [9.8, 3.8, z - 5.4], [11.4, -0.5, z - 6.2]], r0: 1.3, r1: 0.35 },
  ];

  const vTmp = new T.Vector3();
  const suckerGeos = [];

  for (let ti = 0; ti < tentConfigs.length; ti++) {
    const cfg = tentConfigs[ti];
    const curve = new T.CatmullRomCurve3(cfg.pts.map((p) => new T.Vector3(p[0], p[1], p[2])));
    const segs = 11;
    const radSegs = 5;
    const baseTube = new T.TubeGeometry(curve, segs, 1.0, radSegs, false);
    const pos = baseTube.attributes.position;
    const uv = baseTube.attributes.uv;
    const waveWeight = new Float32Array(pos.count);
    const phaseArr = new Float32Array(pos.count);

    // Taper smoothly along curve length u (0 root -> 1 tip) + place glowing suckers!
    for (let i = 0; i < pos.count; i++) {
      const u = uv.getX(i);
      const r = lerp(cfg.r0, cfg.r1, pow(u, 0.85));
      curve.getPointAt(u, vTmp);
      const dx = pos.getX(i) - vTmp.x;
      const dy = pos.getY(i) - vTmp.y;
      const dz = pos.getZ(i) - vTmp.z;
      pos.setXYZ(i, vTmp.x + dx * r, vTmp.y + dy * r, vTmp.z + dz * r);
      // Pin roots tightly at mantle; allow dramatic writhing near outer arcs & curling tips.
      waveWeight[i] = sin(clamp(u, 0, 1) * PI) * 0.72 + pow(u, 2.0) * 0.55;
      phaseArr[i] = ti * 1.15;
    }
    const nonIdx = baseTube.toNonIndexed();
    baseTube.dispose();
    const nCount = nonIdx.attributes.position.count;
    const wAttr = new Float32Array(nCount);
    const pAttr = new Float32Array(nCount);
    const uAttr = new Float32Array(nCount);
    const nUv = nonIdx.attributes.uv;
    for (let i = 0; i < nCount; i++) {
      const u = nUv.getX(i);
      wAttr[i] = sin(clamp(u, 0, 1) * PI) * 0.72 + pow(u, 2.0) * 0.55;
      pAttr[i] = ti * 1.15;
      uAttr[i] = u;
    }
    nonIdx.setAttribute("aWave", new T.BufferAttribute(wAttr, 1));
    nonIdx.setAttribute("aPhase", new T.BufferAttribute(pAttr, 1));
    nonIdx.setAttribute("aAlong", new T.BufferAttribute(uAttr, 1));
    nonIdx.computeVertexNormals();
    tentParts.push(nonIdx);

    // Luminous suction cups along the inner side facing the corridor!
    for (let k = 2; k <= 12; k += 3) {
      const u = k / 13.5;
      curve.getPointAt(u, vTmp);
      const r = lerp(cfg.r0, cfg.r1, pow(u, 0.85));
      const cup = new T.SphereGeometry(r * 0.24, 4, 3).toNonIndexed();
      // Nudge cup inward toward centerline & forward toward viewer.
      cup.translate(vTmp.x - cfg.side * r * 0.85, vTmp.y, vTmp.z + r * 0.48);
      const cCount = cup.attributes.position.count;
      const cw = new Float32Array(cCount).fill(sin(u * PI) * 0.72 + pow(u, 2.0) * 0.55);
      const cp = new Float32Array(cCount).fill(ti * 1.15);
      const cu = new Float32Array(cCount).fill(u);
      cup.setAttribute("aWave", new T.BufferAttribute(cw, 1));
      cup.setAttribute("aPhase", new T.BufferAttribute(cp, 1));
      cup.setAttribute("aAlong", new T.BufferAttribute(cu, 1));
      if (cup.attributes.uv) cup.deleteAttribute("uv");
      cup.computeVertexNormals();
      suckerGeos.push(cup);
    }
  }
  for (const g of tentParts) if (g.attributes.uv) g.deleteAttribute("uv");
  const tentMerged = mergeGeometries(tentParts, false);
  for (const g of tentParts) g.dispose();
  const suckerMerged = mergeGeometries(suckerGeos, false);
  for (const g of suckerGeos) g.dispose();

  const tentMat = new T.ShaderMaterial({
    fog: true,
    uniforms: T.UniformsUtils.merge([T.UniformsLib.fog, { uTime: { value: 0 } }]),
    vertexShader: `
      #include <fog_pars_vertex>
      attribute float aWave;
      attribute float aPhase;
      attribute float aAlong;
      uniform float uTime;
      varying float vAlong;
      varying vec3 vNormalW;
      void main() {
        vec3 p = position;
        float w1 = sin(uTime * 1.85 + aPhase + aAlong * 5.2) * 0.65 * aWave;
        float w2 = cos(uTime * 1.45 + aPhase * 1.3 - aAlong * 4.4) * 0.52 * aWave;
        p.x += w1 * 0.65;
        p.y += w2 * 0.35;
        p.z += w2;
        vAlong = aAlong;
        vec4 mvPosition = modelViewMatrix * vec4(p, 1.0);
        vNormalW = normalize(mat3(modelMatrix) * normal);
        gl_Position = projectionMatrix * mvPosition;
        #include <fog_vertex>
      }
    `,
    fragmentShader: `
      #include <fog_pars_fragment>
      varying float vAlong;
      varying vec3 vNormalW;
      void main() {
        vec3 rootCol = vec3(0.46, 0.11, 0.34);
        vec3 tipCol  = vec3(0.84, 0.24, 0.48);
        vec3 col = mix(rootCol, tipCol, vAlong);
        vec3 sun = normalize(vec3(-0.3, 0.85, 0.42));
        float ndl = max(dot(normalize(vNormalW), sun), 0.0);
        float rim = pow(1.0 - max(0.0, abs(vNormalW.z)), 2.2) * 0.35;
        gl_FragColor = vec4(col * (0.46 + ndl * 0.72) + vec3(0.55, 0.2, 0.72) * rim, 1.0);
        #include <fog_fragment>
      }
    `,
  });

  const suckerMat = new T.ShaderMaterial({
    fog: true,
    uniforms: T.UniformsUtils.merge([T.UniformsLib.fog, { uTime: { value: 0 } }]),
    vertexShader: tentMat.vertexShader,
    fragmentShader: `
      #include <fog_pars_fragment>
      varying float vAlong;
      void main() {
        vec3 col = mix(vec3(0.32, 1.28, 1.42), vec3(1.4, 0.96, 0.45), vAlong);
        gl_FragColor = vec4(col, 1.0);
        #include <fog_fragment>
      }
    `,
  });

  const tentMesh = freeze(new T.Mesh(tentMerged, tentMat));
  const suckerMesh = freeze(new T.Mesh(suckerMerged, suckerMat));
  tentMesh.frustumCulled = suckerMesh.frustumCulled = false;
  krakenRoot.add(tentMesh, suckerMesh);
  freeze(krakenRoot);
  group.add(krakenRoot);

  function update(t) {
    mantleMat.uniforms.uTime.value = t;
    tentMat.uniforms.uTime.value = t;
    suckerMat.uniforms.uTime.value = t;
    mantle.position.y = 22.8 + sin(t * 1.35) * 0.52;
    mantle.scale.set(1.22 + sin(t * 1.35) * 0.05, 1.48 - sin(t * 1.35) * 0.06, 0.96);
  }

  return { update, krakenRoot };
}

// ---------------------------------------------------------------------------
// 11. Hydrothermal Exit Geyser Vents & Sunlit Portal (z = -196..-206)
// ---------------------------------------------------------------------------
function buildExitGeyser(kit, group) {
  const vents = [
    { x: -8.6, z: -198.0, h: 4.8 },
    { x: 8.6, z: -198.0, h: 5.4 },
  ];
  const jetParts = [];
  for (let i = 0; i < vents.length; i++) {
    const v = vents[i];
    const by = bankHeight(v.x, v.z) - 0.35;
    // Jagged volcanic basalt chimney cone
    kit.add("faceted", new T.CylinderGeometry(0.95, 1.95, v.h, 8), 0x1b1a2d, v.x, by + v.h * 0.5, v.z, 0, i * 0.7, 0, 1, 1, 1, 0x3b3152);
    // Glowing molten crater core inside rim
    kit.add("emissive", new T.CylinderGeometry(0.76, 0.65, 0.35, 8), 0xff822b, v.x, by + v.h - 0.12, v.z, 0, 0, 0, 1, 1, 1, null, 1.55);

    const jetGeo = new T.CylinderGeometry(3.2, 0.72, 26.0, 8, 3, true);
    jetGeo.translate(v.x, by + v.h - 0.1 + 13.0, v.z);
    const non = toNonIdx(jetGeo);
    jetGeo.dispose();
    const seedArr = new Float32Array(non.attributes.position.count).fill(i * 2.1);
    const hArr = new Float32Array(non.attributes.position.count);
    const nUv = non.attributes.uv;
    for (let k = 0; k < hArr.length; k++) hArr[k] = nUv.getY(k);
    non.setAttribute("aSeed", new T.BufferAttribute(seedArr, 1));
    non.setAttribute("aH", new T.BufferAttribute(hArr, 1));
    jetParts.push(non);
  }
  const jetMerged = mergeGeometries(jetParts, false);
  for (const g of jetParts) g.dispose();
  const jetMat = new T.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: T.AdditiveBlending,
    side: T.DoubleSide,
    uniforms: { uTime: { value: 0 } },
    vertexShader: `
      attribute float aSeed;
      attribute float aH;
      uniform float uTime;
      varying vec2 vUv;
      varying float vSeed;
      void main() {
        vUv = uv;
        vSeed = aSeed;
        vec3 p = position;
        p.x += sin(uTime * 3.8 + aSeed - aH * 6.5) * 0.45 * aH;
        p.z += cos(uTime * 3.2 + aSeed - aH * 5.8) * 0.45 * aH;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0);
      }
    `,
    fragmentShader: `
      uniform float uTime;
      varying vec2 vUv;
      varying float vSeed;
      void main() {
        float rush = sin(vUv.y * 18.0 - uTime * 9.5 + vSeed) * 0.5 + 0.5;
        float edge = sin(vUv.x * 6.28318 * 2.0 + uTime * 2.5 - vUv.y * 5.0) * 0.25 + 0.75;
        float fade = smoothstep(0.0, 0.12, vUv.y) * (1.0 - smoothstep(0.58, 1.0, vUv.y));
        float alpha = fade * (0.18 + rush * 0.28) * edge;
        vec3 hotCol = vec3(1.0, 0.56, 0.18);
        vec3 aquaCol = vec3(0.32, 0.94, 1.0);
        vec3 col = mix(hotCol, aquaCol, smoothstep(0.0, 0.48, vUv.y));
        gl_FragColor = vec4(col * alpha, alpha);
      }
    `,
  });
  const jetMesh = freeze(new T.Mesh(jetMerged, jetMat));
  jetMesh.name = "abyss-exit-jets";
  jetMesh.frustumCulled = false;
  group.add(jetMesh);
  const jetMats = [jetMat];

  // Hero Exit Surface Beacon Rings hovering safely above y = 16.5 (1 InstancedMesh!).
  const ringMat = new T.MeshBasicMaterial({
    color: new T.Color(0.38, 1.35, 1.5),
    transparent: true,
    opacity: 0.42,
    depthWrite: false,
    blending: T.AdditiveBlending,
    toneMapped: false,
  });
  const exitRingMesh = freeze(new T.InstancedMesh(new T.TorusGeometry(6.8, 0.2, 4, 18), ringMat, 3));
  exitRingMesh.name = "abyss-exit-rings";
  exitRingMesh.frustumCulled = false;
  group.add(exitRingMesh);
  const ringDummy = new T.Object3D();

  function update(t) {
    for (const m of jetMats) m.uniforms.uTime.value = t;
    for (let i = 0; i < 3; i++) {
      const cycle = ((t * 0.55 + i / 3) % 1 + 1) % 1;
      const sc = (1 - i * 0.16) * (0.85 + cycle * 0.55);
      ringDummy.position.set(0, 16.5 + cycle * 14.0, -203);
      ringDummy.rotation.set(PI * 0.5, 0, 0);
      ringDummy.scale.setScalar(sc);
      ringDummy.updateMatrix();
      exitRingMesh.setMatrixAt(i, ringDummy.matrix);
    }
    exitRingMesh.instanceMatrix.needsUpdate = true;
  }

  return { update, vents, jetMesh, exitRingMesh };
}

// ---------------------------------------------------------------------------
// 12. God-Rays & Sunlit Ocean Surface Canopy (Snell's Window)
// ---------------------------------------------------------------------------
function buildLightAndCanopy(group, rng) {
  // Overhead undulating ocean surface canopy (y = 33.5) — gorgeous cinema sky when looking forward!
  const surfGeo = new T.PlaneGeometry(110, 240, 14, 24);
  surfGeo.rotateX(PI * 0.5);
  surfGeo.translate(0, 33.5, -104);
  const surfMat = new T.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    side: T.DoubleSide,
    blending: T.AdditiveBlending,
    uniforms: { uTime: { value: 0 } },
    vertexShader: `
      uniform float uTime;
      varying vec2 vUv;
      varying float vWave;
      void main() {
        vUv = uv;
        vec3 p = position;
        float w = sin(p.x * 0.16 + uTime * 0.9) * cos(p.z * 0.14 - uTime * 0.7) * 1.1;
        p.y += w;
        vWave = w;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0);
      }
    `,
    fragmentShader: `
      uniform float uTime;
      varying vec2 vUv;
      varying float vWave;
      void main() {
        float xDist = abs(vUv.x - 0.5) * 2.0;
        float snell = smoothstep(0.95, 0.0, xDist);
        float glint = pow(clamp(0.55 + 0.45 * sin(vUv.x * 46.0 + uTime * 1.4) * cos(vUv.y * 92.0 - uTime * 1.1), 0.0, 1.0), 3.0);
        float alpha = snell * (0.2 + glint * 0.35 + max(0.0, vWave) * 0.08);
        vec3 col = mix(vec3(0.14, 0.62, 0.85), vec3(0.66, 0.98, 1.0), snell * 0.6 + glint * 0.4);
        gl_FragColor = vec4(col * alpha, alpha);
      }
    `,
  });
  const surfMesh = freeze(new T.Mesh(surfGeo, surfMat));
  surfMesh.name = "abyss-surface";
  surfMesh.frustumCulled = false;
  group.add(surfMesh);

  // Volumetric angled god-rays descending through the entire 208 m canyon (1 merged draw call!).
  const rayParts = [];
  const raySpecs = [
    [-2.5, -14, 3.6, 0.16],
    [4.2, -28, 4.2, -0.14],
    [-4.8, -46, 5.2, 0.19],
    [3.0, -64, 4.0, -0.16],
    [-1.2, -88, 5.4, 0.15],
    [3.8, -106, 4.6, -0.18],
    [-3.5, -132, 5.6, 0.14],
    [2.6, -154, 4.8, -0.15],
    [-2.0, -176, 4.4, 0.17],
    [0.0, -200, 6.2, 0.0],
  ];
  for (let i = 0; i < raySpecs.length; i++) {
    const [rx, rz, rw, tilt] = raySpecs[i];
    const sheet = new T.PlaneGeometry(rw * 2.2, 36.0, 1, 1);
    sheet.rotateY((i % 2 === 0 ? 0.32 : -0.32) + (rng() - 0.5) * 0.25);
    sheet.rotateZ(tilt);
    sheet.translate(rx, 17.8, rz);
    const non = toNonIdx(sheet);
    sheet.dispose();
    const ph = new Float32Array(non.attributes.position.count).fill(i * 0.9);
    non.setAttribute("aPhase", new T.BufferAttribute(ph, 1));
    rayParts.push(non);
  }
  const raysGeo = mergeGeometries(rayParts, false);
  for (const g of rayParts) g.dispose();

  const raysMat = new T.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    side: T.DoubleSide,
    blending: T.AdditiveBlending,
    uniforms: { uTime: { value: 0 } },
    vertexShader: `
      attribute float aPhase;
      uniform float uTime;
      varying vec2 vUv;
      varying float vPhase;
      varying float vDist;
      void main() {
        vUv = uv;
        vPhase = aPhase;
        vec4 mv = modelViewMatrix * vec4(position, 1.0);
        vDist = -mv.z;
        gl_Position = projectionMatrix * mv;
      }
    `,
    fragmentShader: `
      uniform float uTime;
      varying vec2 vUv;
      varying float vPhase;
      varying float vDist;
      void main() {
        float edge = sin(vUv.x * 3.14159);
        edge *= edge;
        float topToBot = smoothstep(0.0, 0.55, vUv.y) * smoothstep(1.0, 0.88, vUv.y);
        float shimmer = 0.68 + 0.32 * sin(uTime * 0.85 + vPhase + vUv.x * 4.0);
        // Gently fade rays close to camera so they never flash across lens!
        float nearFade = smoothstep(4.0, 14.0, vDist);
        float alpha = edge * topToBot * shimmer * nearFade * 0.14;
        vec3 col = mix(vec3(0.18, 0.78, 0.98), vec3(0.75, 1.0, 0.96), vUv.y);
        gl_FragColor = vec4(col * alpha, alpha);
      }
    `,
  });
  const raysMesh = freeze(new T.Mesh(raysGeo, raysMat));
  raysMesh.name = "abyss-godrays";
  raysMesh.frustumCulled = false;
  group.add(raysMesh);

  return { surfMat, raysMat };
}

// ---------------------------------------------------------------------------
// 13. Rising Bubbles, Treasure Sparkles & Drifting Marine Snow
// ---------------------------------------------------------------------------
function buildAtmosphereParticles(group, rng, vents) {
  // A. Glossy Translucent Rising Bubbles (ambient + whale wake + geyser burst!)
  const BUB_COUNT = 60;
  const bubGeo = new T.OctahedronGeometry(0.18, 0);
  const bubMat = new T.MeshBasicMaterial({
    color: new T.Color(0.78, 0.98, 1.08),
    transparent: true,
    opacity: 0.52,
    depthWrite: false,
    blending: T.AdditiveBlending,
  });
  const bubbles = freeze(new T.InstancedMesh(bubGeo, bubMat, BUB_COUNT));
  bubbles.name = "abyss-bubbles";
  bubbles.frustumCulled = false;
  group.add(bubbles);

  const bData = [];
  for (let i = 0; i < BUB_COUNT; i++) {
    const isVent = i >= 100;
    const v = vents[i % vents.length];
    bData.push({
      isVent,
      x: isVent ? v.x + (rng() - 0.5) * 1.4 : (rng() > 0.5 ? 1 : -1) * (6.6 + rng() * 8.0),
      y0: isVent ? bankHeight(v.x, v.z) + v.h : 0.4,
      z: isVent ? v.z + (rng() - 0.5) * 1.4 : -rng() * 206,
      riseH: isVent ? 24.0 : 18.0 + rng() * 10.0,
      speed: isVent ? 0.36 + rng() * 0.25 : 0.11 + rng() * 0.12,
      sc: isVent ? 0.8 + rng() * 1.4 : 0.45 + rng() * 0.95,
      phase: rng() * TAU,
    });
  }

  // B. Drifting Treasure Glint Diamonds around the shipwreck chests!
  const SPARK_COUNT = 28;
  const sparkGeo = new T.OctahedronGeometry(0.14, 0);
  const sparkMat = new T.MeshBasicMaterial({
    color: new T.Color(1.45, 1.25, 0.45),
    transparent: true,
    opacity: 0.85,
    depthWrite: false,
    blending: T.AdditiveBlending,
    toneMapped: false,
  });
  const sparks = freeze(new T.InstancedMesh(sparkGeo, sparkMat, SPARK_COUNT));
  sparks.name = "abyss-treasure-sparks";
  sparks.frustumCulled = false;
  group.add(sparks);
  const chestCenters = [
    [9.6, bankHeight(9.6, -55.5) + 1.0, -55.5],
    [-9.2, bankHeight(-9.2, -39.5) + 1.0, -39.5],
    [-9.6, bankHeight(-9.6, -61.5) + 1.0, -61.5],
  ];
  const spData = [];
  for (let i = 0; i < SPARK_COUNT; i++) {
    const c = chestCenters[i % chestCenters.length];
    spData.push({
      cx: c[0] + (rng() - 0.5) * 2.2,
      cy: c[1] + rng() * 2.4,
      cz: c[2] + (rng() - 0.5) * 2.2,
      phase: rng() * TAU,
      spd: 0.7 + rng() * 1.2,
    });
  }

  // C. Marine Snow / Bioluminescent Plankton Motes (1 Points draw call).
  const MOTE_COUNT = 180;
  const mPos = new Float32Array(MOTE_COUNT * 3);
  const mPhase = new Float32Array(MOTE_COUNT);
  for (let i = 0; i < MOTE_COUNT; i++) {
    mPos[i * 3] = (rng() - 0.5) * 34;
    mPos[i * 3 + 1] = 0.8 + rng() * 23;
    mPos[i * 3 + 2] = 6 - rng() * 218;
    mPhase[i] = rng() * TAU;
  }
  const moteGeo = new T.BufferGeometry();
  moteGeo.setAttribute("position", new T.BufferAttribute(mPos, 3));
  moteGeo.setAttribute("aPhase", new T.BufferAttribute(mPhase, 1));
  const moteMat = new T.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: T.AdditiveBlending,
    uniforms: { uTime: { value: 0 } },
    vertexShader: `
      attribute float aPhase;
      uniform float uTime;
      varying float vTwinkle;
      void main() {
        vec3 p = position;
        p.x += sin(uTime * 0.45 + aPhase) * 0.85;
        p.y += cos(uTime * 0.35 + aPhase * 1.3) * 0.65;
        vec4 mv = modelViewMatrix * vec4(p, 1.0);
        gl_PointSize = clamp(120.0 / max(-mv.z, 2.0), 1.8, 7.5);
        vTwinkle = 0.45 + 0.55 * sin(uTime * 1.8 + aPhase * 2.1);
        gl_Position = projectionMatrix * mv;
      }
    `,
    fragmentShader: `
      varying float vTwinkle;
      void main() {
        float d = length(gl_PointCoord - vec2(0.5));
        if (d > 0.5) discard;
        float glow = smoothstep(0.5, 0.05, d);
        gl_FragColor = vec4(vec3(0.45, 0.96, 1.0) * glow * vTwinkle * 0.72, glow * vTwinkle);
      }
    `,
  });
  const motes = freeze(new T.Points(moteGeo, moteMat));
  motes.name = "abyss-plankton";
  motes.frustumCulled = false;
  group.add(motes);

  const dummy = new T.Object3D();
  function update(t) {
    moteMat.uniforms.uTime.value = t;

    for (let i = 0; i < BUB_COUNT; i++) {
      const b = bData[i];
      const u = ((t * b.speed + b.phase) % 1 + 1) % 1;
      const spread = b.isVent ? u * 2.2 : 0.4;
      dummy.position.set(
        b.x + sin(t * 2.4 + b.phase) * spread,
        b.y0 + u * b.riseH,
        b.z + cos(t * 2.1 + b.phase * 1.2) * spread,
      );
      dummy.scale.setScalar(b.sc * sin(u * PI) * 1.1 + 0.15);
      dummy.updateMatrix();
      bubbles.setMatrixAt(i, dummy.matrix);
    }
    bubbles.instanceMatrix.needsUpdate = true;

    for (let i = 0; i < SPARK_COUNT; i++) {
      const sp = spData[i];
      const pulse = max(0, sin(t * 2.8 * sp.spd + sp.phase));
      dummy.position.set(sp.cx, sp.cy + sin(t * 0.9 + sp.phase) * 0.45, sp.cz);
      dummy.rotation.set(t * 1.6 + sp.phase, t * 2.1, 0);
      dummy.scale.setScalar(0.3 + pulse * 1.15);
      dummy.updateMatrix();
      sparks.setMatrixAt(i, dummy.matrix);
    }
    sparks.instanceMatrix.needsUpdate = true;
  }

  return { update };
}

// ---------------------------------------------------------------------------
// Public Entry Point
// ---------------------------------------------------------------------------
export function createAbyss() {
  const rng = mulberry32(0xab15509);
  const group = new T.Group();
  group.name = "abyss-set";

  const kit = createKit();

  // Build world sections.
  const causticsMat = buildTerrain(kit, group);
  buildRocksAndArches(kit, rng);
  buildCoralReefs(kit, rng);
  const { sailMat, clams, clamLids, clamDummy } = buildShipwreck(kit, group, rng);
  const { shrineOrbGroup, ringA, ringB } = buildTemple(kit, group, rng);
  const geyser = buildExitGeyser(kit, group);

  // Merge all static props into 4 ultra-fast GPU buffers.
  kit.flush(group);

  // Build animated living actors & atmosphere.
  const kelpMat = buildKelp(group, rng);
  const fish = buildFish(group, rng);
  const jellies = buildJellyfish(group, rng);
  const whale = buildWhale(group);
  const kraken = buildKrakenArch(group);
  const { surfMat, raysMat } = buildLightAndCanopy(group, rng);
  const particles = buildAtmosphereParticles(group, rng, geyser.vents);

  function update(d = 0, t = 0, dt = 0.016, x = 0, y = 0) {
    const safeD = Number.isFinite(d) ? d : 0;
    const safeT = Number.isFinite(t) ? t : 0;
    const safeDt = Number.isFinite(dt) ? dt : 0;
    const safeX = Number.isFinite(x) ? x : 0;
    const safeY = Number.isFinite(y) ? y : 0;

    // Shaders
    causticsMat.uniforms.uTime.value = safeT;
    kelpMat.uniforms.uTime.value = safeT;
    sailMat.uniforms.uTime.value = safeT;
    surfMat.uniforms.uTime.value = safeT;
    raysMat.uniforms.uTime.value = safeT;

    // Giant clams breathing open & shut
    for (let i = 0; i < clams.length; i++) {
      const cl = clams[i];
      clamDummy.position.set(cl.x, cl.y, cl.z);
      clamDummy.rotation.set(-(0.52 + 0.34 * sin(safeT * 0.8 + cl.phase)), cl.ry, 0, "YXZ");
      clamDummy.scale.setScalar(cl.sc);
      clamDummy.updateMatrix();
      clamLids.setMatrixAt(i, clamDummy.matrix);
    }
    clamLids.instanceMatrix.needsUpdate = true;

    // Temple levitating orb & spinning astrolabe rings
    shrineOrbGroup.position.y =
      bankHeight(18.2, -104) + 7.3 + sin(safeT * 1.4) * 0.42;
    shrineOrbGroup.rotation.y = safeT * 0.55;
    ringA.rotation.x = safeT * 0.9;
    ringA.rotation.y = safeT * 0.45;
    ringB.rotation.z = -safeT * 0.72;

    // Living creatures & atmosphere
    kraken.krakenRoot.visible = safeD > 55;
    geyser.jetMesh.visible = safeD > 65;
    geyser.exitRingMesh.visible = safeD > 65;
    fish.update(safeD, safeT, safeDt, safeX, safeY);
    jellies.update(safeT);
    whale.update(safeD, safeT);
    if (kraken.krakenRoot.visible) kraken.update(safeT);
    if (geyser.jetMesh.visible) geyser.update(safeT);
    particles.update(safeT);
  }

  function reset() {
    fish.reset();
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

  // Prime initial pose immediately so frame 0 renders alive and composed.
  update(0, 0, 0, 0, 0);

  return { group, update, reset, dispose };
}
