import * as T from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";

// ---------------------------------------------------------------------------
// Powder Rush — Cloudsea Fantasy Flight Set ("The Sky-Rail Sea")
// Exports: createCloudsea() => { group, update(d, t, dt, x, y), reset() }
//
// Coordinate contract:
//   - group is a static 208 m set placed by parent: z = 0 (entry) -> z = -208 (exit)
//   - Local forward is -Z, track center x = 0, y = 0
//   - Clear lane: x = -4.52..4.52 + 1 m radius (|x| < 5.52) and y = 0..14 m
//     We enforce a generous |x| >= 6.6 / y >= 15.2 / y <= -3.6 clearance buffer
//     for all solid geometry so rider, camera (+7 z, +4 y), coins, and hoops stay
//     100% unobstructed.
//   - d: metres travelled into this set (-180..230), t: seconds, dt: seconds,
//     x: lateral rider offset, y: flight altitude (0..6).
//   - No floor, no external assets/textures; mobile-efficient instancing & GLSL.
// ---------------------------------------------------------------------------

const SET_LEN = 208;
const { sin, cos, abs, min, max, floor, sqrt, atan2, pow, exp, PI } = Math;
const TAU = PI * 2;

const clamp = (v, lo, hi) => (v < lo ? lo : v > hi ? hi : v);
const lerp = (a, b, k) => a + (b - a) * k;
const smoothstep = (e0, e1, v) => {
  const k = clamp((v - e0) / (e1 - e0), 0, 1);
  return k * k * (3 - 2 * k);
};

// Deterministic PRNG so layout is art-directed and repeatable.
function makeRng(seed) {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let r = Math.imul(s ^ (s >>> 15), 1 | s);
    r = (r + Math.imul(r ^ (r >>> 7), 61 | r)) ^ r;
    return ((r ^ (r >>> 14)) >>> 0) / 4294967296;
  };
}

// Fast 3D-ish smooth noise for rock/cloud sculpting.
function noise3(x, y, z) {
  return (
    sin(x * 1.37 + cos(y * 1.13 + z * 0.91)) * 0.45 +
    cos(y * 2.09 - sin(z * 1.71 - x * 1.23)) * 0.35 +
    sin(z * 2.83 + x * 2.11 + y * 1.49) * 0.2
  );
}

// Reusable scratch objects (zero per-frame heap allocations).
const _dummy = new T.Object3D();
const _vA = new T.Vector3();
const _vB = new T.Vector3();
const _vC = new T.Vector3();
const _vUp = new T.Vector3(0, 1, 0);
const _mat4 = new T.Matrix4();
const _box = new T.Box3();
const _color = new T.Color();
const _colorB = new T.Color();

// Prepare geometry for safe mergeGeometries (non-indexed, normals, linear color, no uv).
function prepGeo(raw, colorHexOrFn, keepUv = false) {
  const g = raw.index ? raw.toNonIndexed() : raw.clone();
  if (!keepUv && g.attributes.uv) g.deleteAttribute("uv");
  if (!g.attributes.normal) g.computeVertexNormals();
  const pos = g.attributes.position;
  const n = pos.count;
  if (!g.attributes.color) {
    const col = new Float32Array(n * 3);
    if (typeof colorHexOrFn === "function") {
      for (let i = 0; i < n; i++) {
        colorHexOrFn(_color, pos.getX(i), pos.getY(i), pos.getZ(i), i);
        col[i * 3] = _color.r;
        col[i * 3 + 1] = _color.g;
        col[i * 3 + 2] = _color.b;
      }
    } else {
      _color.set(colorHexOrFn);
      for (let i = 0; i < n; i++) {
        col[i * 3] = _color.r;
        col[i * 3 + 1] = _color.g;
        col[i * 3 + 2] = _color.b;
      }
    }
    g.setAttribute("color", new T.BufferAttribute(col, 3));
  }
  return g;
}

function mergeSafe(list) {
  const valid = list.filter(Boolean);
  if (!valid.length) return new T.BufferGeometry();
  const merged = mergeGeometries(valid, false);
  for (const g of valid) g.dispose();
  if (!merged) throw new Error("cloudsea: mergeGeometries failed");
  return merged;
}

// ---------------------------------------------------------------------------
// 1. Sculpted Cloud Puff Prototype (multi-lobe cumulus, warm top / cool belly)
// ---------------------------------------------------------------------------
function buildCloudPuffGeo(seed = 1, lobes = 4, flatBottom = 0.52) {
  const rng = makeRng(seed);
  const parts = [];
  for (let i = 0; i < lobes; i++) {
    const r = i === 0 ? 1.12 : 0.68 + rng() * 0.42;
    const ang = (i / max(1, lobes - 1)) * TAU + rng() * 0.55;
    const spread = i === 0 ? 0 : 0.72 + rng() * 0.52;
    const ox = i === 0 ? 0 : cos(ang) * spread;
    const oz = i === 0 ? 0 : sin(ang) * spread * 0.85;
    const oy = i === 0 ? 0.22 : (rng() - 0.45) * 0.36;

    // Mobile-efficient smooth cumulus lobe (4x3 = 16 tris/lobe).
    const g = new T.SphereGeometry(r, 4, 3);
    const p = g.attributes.position;
    for (let k = 0; k < p.count; k++) {
      let vx = p.getX(k);
      let vy = p.getY(k);
      let vz = p.getZ(k);
      const disp = 1 + 0.13 * noise3(vx + ox + seed, vy + oy, vz + oz);
      vx *= disp * 1.16;
      vz *= disp * 1.04;
      vy *= disp * (vy < 0 ? flatBottom : 0.92);
      p.setXYZ(k, vx + ox, vy + oy, vz + oz);
    }
    g.computeVertexNormals();
    const prep = prepGeo(g, (c, _x, y) => {
      // Soft painterly gradient: golden-cream crown, cool sky-periwinkle belly.
      const h = smoothstep(-0.62, 0.98, y);
      c.setHex(0x8fa9d6)
        .lerp(_colorB.setHex(0xdce9ff), smoothstep(0.0, 0.58, h))
        .lerp(_colorB.setHex(0xfffaf0), smoothstep(0.45, 1.0, h));
    });
    g.dispose();
    parts.push(prep);
  }
  const merged = mergeSafe(parts);
  merged.computeBoundingBox();
  merged.computeBoundingSphere();
  return merged;
}

// ---------------------------------------------------------------------------
// 2. Miniature Farmland Below (Custom GLSL quilt + river + cloud shadows)
// ---------------------------------------------------------------------------
function createFarmlandLayer() {
  const geo = new T.PlaneGeometry(390, 440, 18, 20);
  geo.rotateX(-PI / 2);
  // Subtle rolling valley hills underneath the cloud canyon.
  const pos = geo.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const z = pos.getZ(i);
    const ridge =
      sin(x * 0.028 + 0.6) * cos(z * 0.024 - 0.3) * 3.4 +
      sin(x * 0.065 - z * 0.048) * 1.4;
    // Slight river basin depression meandering along valley center.
    const riverX = sin(z * 0.021 + 0.4) * 26 + sin(z * 0.052) * 8;
    const dRiv = abs(x - riverX);
    const valley = smoothstep(5, 36, dRiv);
    pos.setY(i, ridge * valley - (1 - valley) * 2.2);
  }
  geo.computeVertexNormals();

  const uniforms = {
    uTime: { value: 0 },
    uFogColor: { value: new T.Color(0xc5e7ff) },
    uFogDensity: { value: 0.0028 },
  };

  const mat = new T.ShaderMaterial({
    uniforms,
    vertexShader: /* glsl */ `
      varying vec3 vWorldPos;
      varying vec2 vUvField;
      varying float vFogDist;
      varying float vHeight;
      void main() {
        vec4 wp = modelMatrix * vec4(position, 1.0);
        vWorldPos = wp.xyz;
        vUvField = position.xz;
        vHeight = position.y;
        vec4 mv = viewMatrix * wp;
        vFogDist = length(mv.xyz);
        gl_Position = projectionMatrix * mv;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uTime;
      uniform vec3 uFogColor;
      uniform float uFogDensity;
      varying vec3 vWorldPos;
      varying vec2 vUvField;
      varying float vFogDist;
      varying float vHeight;

      float hash21(vec2 p) {
        p = fract(p * vec2(123.34, 456.21));
        p += dot(p, p + 45.32);
        return fract(p.x * p.y);
      }

      float vnoise(vec2 p) {
        vec2 i = floor(p);
        vec2 f = fract(p);
        vec2 u = f * f * (3.0 - 2.0 * f);
        return mix(
          mix(hash21(i), hash21(i + vec2(1.0, 0.0)), u.x),
          mix(hash21(i + vec2(0.0, 1.0)), hash21(i + vec2(1.0, 1.0)), u.x),
          u.y
        );
      }

      void main() {
        vec2 q = vUvField;
        // Gently rotated patchwork grid so fields feel natural, not rigid screen-aligned.
        float ca = cos(0.31), sa = sin(0.31);
        vec2 rq = vec2(q.x * ca - q.y * sa, q.x * sa + q.y * ca);
        vec2 cellScale = vec2(17.5, 13.5);
        vec2 cell = floor(rq / cellScale);
        vec2 f = fract(rq / cellScale);

        // Occasional subdivision into smaller long orchard/crop strips.
        float h = hash21(cell);
        float h2 = hash21(cell + vec2(17.3, 9.1));
        if (h2 > 0.52) {
          float sub = floor(f.x * 2.0);
          h = hash21(cell * 2.0 + vec2(sub, 5.7));
          f.x = fract(f.x * 2.0);
        }

        // Vibrant sunlit pastoral quilt palette.
        vec3 wheat = vec3(0.86, 0.72, 0.34);
        vec3 barley = vec3(0.76, 0.59, 0.28);
        vec3 pasture = vec3(0.38, 0.66, 0.29);
        vec3 meadow = vec3(0.49, 0.73, 0.32);
        vec3 tilled = vec3(0.44, 0.33, 0.22);
        vec3 sage = vec3(0.31, 0.55, 0.36);

        vec3 col = pasture;
        if (h < 0.22) col = wheat;
        else if (h < 0.38) col = meadow;
        else if (h < 0.54) col = barley;
        else if (h < 0.72) col = pasture;
        else if (h < 0.87) col = sage;
        else col = tilled;

        // Subtle plowed crop furrow stripes aligned differently per field.
        float dir = h2 > 0.5 ? f.x : f.y;
        float stripe = 0.91 + 0.09 * sin(dir * 52.0);
        col *= stripe;

        // Crisp dark-green hedgerows framing each field plot.
        float borderX = min(f.x, 1.0 - f.x);
        float borderY = min(f.y, 1.0 - f.y);
        float hedge = 1.0 - smoothstep(0.025, 0.075, min(borderX, borderY));
        col = mix(col, vec3(0.18, 0.36, 0.20), hedge * 0.82);

        // Winding sunlit country road cutting across the fields.
        float roadZ = sin(q.x * 0.028 + 1.1) * 18.0 - 16.0;
        float dRoad = abs(q.y - roadZ);
        float roadMask = 1.0 - smoothstep(0.95, 1.9, dRoad);
        col = mix(col, vec3(0.76, 0.69, 0.56), roadMask * 0.75);

        // Winding glittering river right down the cloud canyon opening.
        float riverX = sin(q.y * 0.021 + 0.4) * 26.0 + sin(q.y * 0.052) * 8.0;
        float dRiv = abs(q.x - riverX);
        float bankMask = 1.0 - smoothstep(3.2, 5.4, dRiv);
        float riverMask = 1.0 - smoothstep(2.4, 3.6, dRiv);
        col = mix(col, vec3(0.74, 0.68, 0.52), bankMask * 0.65);
        float shimmer = 0.5 + 0.5 * sin(q.y * 0.45 - uTime * 1.4 + q.x * 0.25);
        vec3 waterCol = mix(vec3(0.22, 0.56, 0.78), vec3(0.68, 0.90, 0.99), shimmer * 0.52);
        col = mix(col, waterCol, riverMask);

        // Gentle terrain sun-shading + drifting cloud shadows (huge aerial scale cue!).
        float shadN = vnoise(q * 0.017 + vec2(uTime * 0.025, uTime * 0.014));
        float cloudShadow = smoothstep(0.42, 0.72, shadN);
        col *= mix(1.06, 0.64, cloudShadow * 0.62);

        // Aerial blue depth lift on outer perimeter so edges disappear naturally.
        float edgeFade = smoothstep(95.0, 185.0, max(abs(q.x), abs(q.y) * 0.85));
        col = mix(col, mix(uFogColor, vec3(0.62, 0.78, 0.96), 0.35), edgeFade * 0.78);

        // Soft height warmth + gentle aerial fog (calibrated lighter than main fog so fields read clearly).
        col *= 0.92 + clamp(vHeight * 0.025, -0.08, 0.12);
        float fogAmt = 1.0 - exp(-pow(vFogDist * uFogDensity, 2.0));
        col = mix(col, uFogColor, clamp(fogAmt, 0.0, 0.82));

        gl_FragColor = vec4(col, 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }
    `,
  });

  const mesh = new T.Mesh(geo, mat);
  mesh.position.set(0, -61, -104);
  mesh.frustumCulled = false;

  // Miniature farmhouses, barns & windmills along field edges (1 InstancedMesh).
  const houseParts = [
    prepGeo(new T.BoxGeometry(1.4, 0.9, 1.1), 0xf6eedf),
    prepGeo(
      new T.ConeGeometry(1.12, 0.75, 4).rotateY(PI / 4).translate(0, 0.82, 0),
      0xc95a3c,
    ),
  ];
  const houseGeo = mergeSafe(houseParts);
  const houseStdMat = new T.MeshStandardMaterial({
    vertexColors: true,
    roughness: 0.9,
    metalness: 0.0,
    fog: true,
  });

  const rng = makeRng(202612);
  const houseCount = 72;
  const houses = new T.InstancedMesh(houseGeo, houseStdMat, houseCount);
  houses.frustumCulled = false;
  let placed = 0;
  for (let i = 0; i < 420 && placed < houseCount; i++) {
    const lx = (rng() - 0.5) * 200;
    const lz = (rng() - 0.5) * 290;
    const riverX = sin(lz * 0.021 + 0.4) * 26 + sin(lz * 0.052) * 8;
    if (abs(lx - riverX) < 6.5) continue;
    // Cluster loosely along the open canyon floor & valley flanks.
    if (abs(lx) > 85 && rng() > 0.35) continue;
    const ridge =
      sin(lx * 0.028 + 0.6) * cos(lz * 0.024 - 0.3) * 3.4 +
      sin(lx * 0.065 - lz * 0.048) * 1.4;
    const valley = smoothstep(5, 36, abs(lx - riverX));
    const ly = -61 + ridge * valley - (1 - valley) * 2.2;
    const sc = 0.72 + rng() * 0.85;
    _dummy.position.set(lx, ly + 0.35 * sc, -104 + lz);
    _dummy.rotation.set(0, rng() * TAU, 0);
    _dummy.scale.set(sc * (0.9 + rng() * 0.45), sc, sc * (0.85 + rng() * 0.4));
    _dummy.updateMatrix();
    houses.setMatrixAt(placed, _dummy.matrix);
    _color.setHex(
      rng() > 0.35 ? 0xffffff : rng() > 0.5 ? 0xffe4c4 : 0xd8e8f8,
    );
    houses.setColorAt(placed, _color);
    placed++;
  }
  houses.count = placed;
  houses.instanceMatrix.needsUpdate = true;
  if (houses.instanceColor) houses.instanceColor.needsUpdate = true;

  // Miniature valley tree clumps (1 InstancedMesh).
  const treeGeo = prepGeo(
    new T.OctahedronGeometry(1.0, 0).scale(1.22, 0.85, 1.22),
    (c, _x, y) => {
      c.setHex(y > 0.1 ? 0x458038 : 0x26522b);
    },
  );
  const treeMat = new T.MeshStandardMaterial({
    vertexColors: true,
    roughness: 0.92,
    metalness: 0.0,
    fog: true,
  });
  const treeCount = 88;
  const trees = new T.InstancedMesh(treeGeo, treeMat, treeCount);
  trees.frustumCulled = false;
  let tPlaced = 0;
  for (let i = 0; i < 400 && tPlaced < treeCount; i++) {
    const lx = (rng() - 0.5) * 210;
    const lz = (rng() - 0.5) * 300;
    const riverX = sin(lz * 0.021 + 0.4) * 26 + sin(lz * 0.052) * 8;
    const dRiv = abs(lx - riverX);
    // Favor riverbanks and scatter hedgerow copses across farmland.
    if (dRiv < 4.0) continue;
    if (dRiv > 14 && rng() > 0.42) continue;
    const ridge =
      sin(lx * 0.028 + 0.6) * cos(lz * 0.024 - 0.3) * 3.4 +
      sin(lx * 0.065 - lz * 0.048) * 1.4;
    const valley = smoothstep(5, 36, dRiv);
    const ly = -61 + ridge * valley - (1 - valley) * 2.2;
    const sc = 0.75 + rng() * 1.35;
    _dummy.position.set(lx, ly + 0.52 * sc, -104 + lz);
    _dummy.rotation.set(0, rng() * TAU, 0);
    _dummy.scale.set(sc * (0.9 + rng() * 0.4), sc, sc * (0.9 + rng() * 0.4));
    _dummy.updateMatrix();
    trees.setMatrixAt(tPlaced, _dummy.matrix);
    _color.setHex(rng() > 0.4 ? 0xb8e6a0 : rng() > 0.5 ? 0x8cc98a : 0xd6d97e);
    trees.setColorAt(tPlaced, _color);
    tPlaced++;
  }
  trees.count = tPlaced;
  trees.instanceMatrix.needsUpdate = true;
  if (trees.instanceColor) trees.instanceColor.needsUpdate = true;

  const group = new T.Group();
  group.add(mesh, houses, trees);
  return { group, uniforms };
}

// ---------------------------------------------------------------------------
// 3. Lower Cloud Sea Floor (GLSL billowing carpet with sunlit canyon parting)
// ---------------------------------------------------------------------------
function createCloudFloorLayer() {
  const geo = new T.PlaneGeometry(460, 500, 20, 22);
  geo.rotateX(-PI / 2);

  const uniforms = {
    uTime: { value: 0 },
    uFogColor: { value: new T.Color(0xc5e7ff) },
    uFogDensity: { value: 0.0024 },
  };

  const mat = new T.ShaderMaterial({
    uniforms,
    transparent: true,
    depthWrite: false,
    vertexShader: /* glsl */ `
      uniform float uTime;
      varying vec2 vXZ;
      varying float vBillow;
      varying float vFogDist;
      void main() {
        vec3 p = position;
        float b =
          sin(p.x * 0.048 + uTime * 0.08) * cos(p.z * 0.042 - uTime * 0.06) * 0.55 +
          sin((p.x + p.z) * 0.095 - uTime * 0.11) * 0.28 +
          cos((p.x - p.z * 1.2) * 0.17 + uTime * 0.05) * 0.17;
        p.y += b * 6.2;
        vXZ = p.xz;
        vBillow = b;
        vec4 wp = modelMatrix * vec4(p, 1.0);
        vec4 mv = viewMatrix * wp;
        vFogDist = length(mv.xyz);
        gl_Position = projectionMatrix * mv;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uTime;
      uniform vec3 uFogColor;
      uniform float uFogDensity;
      varying vec2 vXZ;
      varying float vBillow;
      varying float vFogDist;

      float hash21(vec2 p) {
        p = fract(p * vec2(127.1, 311.7));
        p += dot(p, p + 34.5);
        return fract(p.x * p.y);
      }

      float vnoise(vec2 p) {
        vec2 i = floor(p);
        vec2 f = fract(p);
        vec2 u = f * f * (3.0 - 2.0 * f);
        return mix(
          mix(hash21(i), hash21(i + vec2(1.0, 0.0)), u.x),
          mix(hash21(i + vec2(0.0, 1.0)), hash21(i + vec2(1.0, 1.0)), u.x),
          u.y
        );
      }

      void main() {
        vec2 q = vXZ;
        float n1 = vnoise(q * 0.032 + vec2(uTime * 0.018, 0.0));
        float n2 = vnoise(q * 0.075 - vec2(uTime * 0.012, uTime * 0.02));
        float density = clamp(n1 * 0.62 + n2 * 0.38 + vBillow * 0.25, 0.0, 1.0);

        // Scenic parted canyon over the miniature farmland & winding river!
        float canyonCenter = sin(q.y * 0.022 + 0.4) * 24.0;
        float canyonWidth = 26.0 + 18.0 * sin(q.y * 0.017 + 1.2) + (n1 - 0.5) * 22.0;
        float dCanyon = abs(q.x - canyonCenter);
        float opening = smoothstep(canyonWidth * 0.48, canyonWidth * 1.18, dCanyon);

        // Also open a dramatic vista under Act I entrance & Act III exit.
        float alpha = clamp(opening * smoothstep(0.18, 0.64, density) * 1.12, 0.0, 0.96);
        if (alpha < 0.02) discard;

        // Warm sunlit cream tops -> lavender-blue undersides.
        vec3 deepShadow = vec3(0.56, 0.69, 0.90);
        vec3 midCloud = vec3(0.84, 0.91, 1.0);
        vec3 sunCrest = vec3(1.0, 0.97, 0.90);
        float lit = smoothstep(0.28, 0.88, density + vBillow * 0.22);
        vec3 col = mix(deepShadow, midCloud, smoothstep(0.0, 0.55, lit));
        col = mix(col, sunCrest, smoothstep(0.52, 1.0, lit));

        // Subtle golden rim where clouds border the sunlit farmland canyon.
        float rim = (1.0 - smoothstep(canyonWidth * 0.6, canyonWidth * 1.25, dCanyon)) * opening;
        col += vec3(0.14, 0.09, 0.02) * rim;

        // Soft storm tint on the far storm-flank horizon (near z < -115 in local plane).
        float stormZone = smoothstep(-20.0, -110.0, q.y) * smoothstep(18.0, 90.0, abs(q.x));
        col = mix(col, vec3(0.35, 0.42, 0.62), stormZone * 0.62);

        float fogAmt = 1.0 - exp(-pow(vFogDist * uFogDensity, 2.0));
        col = mix(col, uFogColor, clamp(fogAmt, 0.0, 0.88));
        gl_FragColor = vec4(col, alpha);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }
    `,
  });

  const mesh = new T.Mesh(geo, mat);
  mesh.position.set(0, -29, -104);
  mesh.renderOrder = 2;
  mesh.frustumCulled = false;

  // Translucent misty veil layers at -17 and -45 for luscious aerial perspective.
  const veilParts = [
    new T.PlaneGeometry(420, 460, 1, 1).rotateX(-PI / 2).translate(0, -45, -104),
    new T.PlaneGeometry(380, 420, 1, 1).rotateX(-PI / 2).translate(0, -17, -104),
  ];
  const veilGeo = mergeSafe(veilParts.map((g) => prepGeo(g, 0xd8eeff)));
  const veilUniforms = {
    uTime: { value: 0 },
    uFogColor: { value: new T.Color(0xc5e7ff) },
  };
  const veilMat = new T.ShaderMaterial({
    uniforms: veilUniforms,
    transparent: true,
    depthWrite: false,
    vertexShader: /* glsl */ `
      varying vec3 vPos;
      void main() {
        vPos = position;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uTime;
      uniform vec3 uFogColor;
      varying vec3 vPos;
      void main() {
        float w = sin(vPos.x * 0.03 + uTime * 0.14) * cos(vPos.z * 0.025 - uTime * 0.1);
        float dCenter = abs(vPos.x - sin(vPos.z * 0.02) * 20.0);
        // Keep the farmland canyon crisp directly below center.
        float open = smoothstep(14.0, 68.0, dCenter);
        float tier = vPos.y > -30.0 ? 0.11 : 0.18;
        float a = tier * (0.45 + 0.55 * open) * (0.65 + 0.35 * w);
        vec3 col = mix(vec3(0.84, 0.93, 1.0), uFogColor, 0.55);
        gl_FragColor = vec4(col, a);
      }
    `,
  });
  const veil = new T.Mesh(veilGeo, veilMat);
  veil.renderOrder = 3;
  veil.frustumCulled = false;

  const group = new T.Group();
  group.add(mesh, veil);
  return { group, uniforms, veilUniforms };
}

// ---------------------------------------------------------------------------
// 4. Sculpted Cumulus Puff Banks + Cloud Tunnel + Horizon Towers
// ---------------------------------------------------------------------------
function createCloudBanksAndTunnel() {
  const puffGeo = buildCloudPuffGeo(1337, 3, 0.5);
  const puffMat = new T.MeshStandardMaterial({
    vertexColors: true,
    roughness: 0.95,
    metalness: 0.0,
    emissive: 0x3b4d70,
    emissiveIntensity: 0.14,
  });

  const rng = makeRng(90210);
  const matrices = [];
  const colors = [];

  function pushPuff(px, py, pz, sx, sy, sz, ry, tintHex) {
    _dummy.position.set(px, py, pz);
    _dummy.rotation.set((rng() - 0.5) * 0.12, ry, (rng() - 0.5) * 0.12);
    _dummy.scale.set(sx, sy, sz);
    _dummy.updateMatrix();
    // Exact transformed AABB guard against generous clear corridor:
    // |x| < 6.1, y in [-2.2, 14.8], z in [-212, +10].
    _box.copy(puffGeo.boundingBox).applyMatrix4(_dummy.matrix);
    if (
      _box.min.z < 10 &&
      _box.max.z > -212 &&
      _box.min.x < 6.1 &&
      _box.max.x > -6.1 &&
      _box.min.y < 14.8 &&
      _box.max.y > -2.2
    ) {
      return;
    }
    matrices.push(_dummy.matrix.clone());
    colors.push(new T.Color(tintHex));
  }

  // (a) Mid-tier rolling cloud banks flanking the farmland canyon (y = -13..-28)
  for (let i = 0; i < 64; i++) {
    const z = 42 - rng() * 305;
    const canyonX = sin(z * 0.022 + 0.4) * 24;
    const side = rng() > 0.5 ? 1 : -1;
    const band = 22 + rng() * 112;
    const x = canyonX + side * band;
    const y = -13.0 - rng() * 14.5 - max(0, 32 - band) * 0.15;
    const sc = 6.2 + rng() * 9.0;
    const warm = rng() > 0.55 ? 0xfff8ee : rng() > 0.5 ? 0xeef5ff : 0xdbe8ff;
    pushPuff(x, y, z, sc * (1.1 + rng() * 0.4), sc * (0.68 + rng() * 0.35), sc * (1.0 + rng() * 0.4), rng() * TAU, warm);
  }

  // (b) Subtle low under-track cloud cushions (strictly below y = -6.5 for dizzying altitude!)
  for (let i = 0; i < 24; i++) {
    const z = 25 - rng() * 255;
    const side = rng() > 0.5 ? 1 : -1;
    const x = side * (11 + rng() * 18);
    const y = -12.0 - rng() * 9.5;
    const sc = 3.0 + rng() * 4.0;
    pushPuff(x, y, z, sc * 1.22, sc * 0.56, sc * 1.15, rng() * TAU, 0xfaf6f0);
  }

  // (c) Towering sunlit horizon cumulus castles (massive aerial scale!)
  for (let i = 0; i < 32; i++) {
    const z = 20 - rng() * 290;
    const side = rng() > 0.5 ? 1 : -1;
    const x = side * (66 + rng() * 86);
    // Leave far-right stormfront corner for the dark supercell layer.
    if (z < -150 && x > 45) continue;
    const baseY = -12 + rng() * 24;
    const sc = 9.5 + rng() * 12.5;
    pushPuff(x, baseY, z, sc * 1.1, sc * (0.85 + rng() * 0.55), sc * 1.0, rng() * TAU, 0xfff6ea);
    if (rng() > 0.45) {
      pushPuff(
        x + (rng() - 0.5) * 9,
        baseY + sc * 0.85,
        z + (rng() - 0.5) * 8,
        sc * 0.78,
        sc * 0.92,
        sc * 0.78,
        rng() * TAU,
        0xfffaf2,
      );
    }
  }

  // (d) Act II: Sculpted Cloud Tunnel cathedral arches (z = -72 .. -136)
  // Exact AABB guard guarantees generous inner clearance for rider, camera & train!
  const archCount = 8;
  for (let a = 0; a < archCount; a++) {
    const az = -72 - a * 9.0;
    const segs = 12;
    for (let s = 0; s < segs; s++) {
      const u = s / (segs - 1);
      const ang = -0.14 * PI + u * 1.28 * PI;
      const rx = 18.0 + (a % 2) * 1.6 + sin(a * 1.3 + s) * 1.0;
      const ry = 20.4 + cos(a * 0.9) * 1.2;
      const px = cos(ang) * rx;
      // Keep right wall pushed wider so the flying steam train curves cleanly along x = +12..+18!
      const pxAdj = px > 4 ? px + 6.4 : px;
      const py = 5.8 + sin(ang) * ry;
      // Natural skylight gap on sunlit left shoulder.
      if (a % 2 === 1 && s === 7) continue;
      if (a % 2 === 0 && s === 6 && a > 1 && a < 6) continue;
      const sc = 3.0 + rng() * 1.5;

      const tint =
        sin(ang) > 0.65 ? 0xfff8ec : cos(ang) < -0.2 ? 0xffeef0 : 0xe4efff;
      pushPuff(
        pxAdj + (rng() - 0.5) * 1.2,
        py + (rng() - 0.5) * 0.9,
        az + (rng() - 0.5) * 1.8,
        sc * 1.22,
        sc * 0.85,
        sc * 1.24,
        rng() * TAU,
        tint,
      );
    }
  }

  const clouds = new T.InstancedMesh(puffGeo, puffMat, matrices.length);
  clouds.frustumCulled = false;
  for (let i = 0; i < matrices.length; i++) {
    clouds.setMatrixAt(i, matrices[i]);
    clouds.setColorAt(i, colors[i]);
  }
  clouds.instanceMatrix.needsUpdate = true;
  if (clouds.instanceColor) clouds.instanceColor.needsUpdate = true;

  // Slanted golden sunbeam shafts piercing the Cloud Tunnel skylights (1 draw call).
  const beamParts = [];
  const beamConfigs = [
    { x: -3.8, y: 12, z: -78, rx: 0.12, rz: -0.44, w: 3.4, h: 30 },
    { x: 2.2, y: 11, z: -89, rx: -0.08, rz: -0.46, w: 4.2, h: 34 },
    { x: -2.0, y: 12, z: -102, rx: 0.06, rz: -0.42, w: 4.8, h: 36 },
    { x: 1.5, y: 11, z: -115, rx: -0.1, rz: -0.45, w: 3.8, h: 33 },
    { x: -3.0, y: 13, z: -129, rx: 0.08, rz: -0.41, w: 4.6, h: 36 },
  ];
  for (const b of beamConfigs) {
    const g = new T.PlaneGeometry(b.w, b.h, 1, 1);
    const uv = g.attributes.uv;
    // Keep uv attribute for soft radial falloff in shader.
    g.rotateZ(b.rz).rotateX(b.rx).rotateY(0.28).translate(b.x, b.y, b.z);
    // Double-sided crossed plane for full parallax volume.
    const g2 = new T.PlaneGeometry(b.w * 0.9, b.h, 1, 1);
    g2.rotateY(PI / 2).rotateZ(b.rz).rotateX(b.rx).translate(b.x, b.y, b.z);
    beamParts.push(g, g2);
  }
  const beamGeo = mergeGeometries(beamParts, false);
  for (const p of beamParts) p.dispose();
  const beamUniforms = { uTime: { value: 0 } };
  const beamMat = new T.ShaderMaterial({
    uniforms: beamUniforms,
    transparent: true,
    depthWrite: false,
    side: T.DoubleSide,
    blending: T.AdditiveBlending,
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      void main() {
        vUv = uv;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uTime;
      varying vec2 vUv;
      void main() {
        float across = sin(vUv.x * 3.14159265);
        across = pow(max(across, 0.0), 2.2);
        float along = smoothstep(0.0, 0.35, vUv.y) * smoothstep(1.0, 0.65, vUv.y);
        float pulse = 0.84 + 0.16 * sin(uTime * 0.7 + vUv.y * 4.0);
        vec3 col = vec3(1.0, 0.92, 0.72) * across * along * 0.115 * pulse;
        gl_FragColor = vec4(col, 1.0);
      }
    `,
  });
  const beams = new T.Mesh(beamGeo, beamMat);
  beams.renderOrder = 6;
  beams.frustumCulled = false;

  const group = new T.Group();
  group.add(clouds, beams);
  return { group, beams, beamUniforms };
}

// ---------------------------------------------------------------------------
// 5. Floating Islands Dripping Waterfalls + Spinning Windmills + Mist Plumes
// ---------------------------------------------------------------------------
function buildFloatingIslandUnit(rng, radius, depth, hasWindmill, hasCottage, treeCount) {
  const parts = [];

  // (a) Inverted faceted craggy rock spire (warm terracotta-slate strata, cool bottom AO)
  const spire = new T.ConeGeometry(radius, depth, 7, 3);
  spire.rotateX(PI); // point downward
  spire.translate(0, -depth * 0.5, 0);
  const sp = spire.attributes.position;
  for (let i = 0; i < sp.count; i++) {
    const vx = sp.getX(i);
    const vy = sp.getY(i);
    const vz = sp.getZ(i);
    const tDown = clamp(-vy / depth, 0, 1);
    const ledge = 1 + 0.24 * sin(tDown * PI * 4.5) * (1 - tDown * 0.5);
    const jitter = 1 + 0.26 * noise3(vx * 0.45, vy * 0.32, vz * 0.45);
    const bendX = sin(tDown * 2.1) * radius * 0.12 * tDown;
    const bendZ = cos(tDown * 1.7) * radius * 0.12 * tDown;
    sp.setXYZ(
      i,
      vx * ledge * jitter + bendX,
      vy - (tDown > 0.92 ? radius * 0.12 : 0),
      vz * ledge * jitter + bendZ,
    );
  }
  const rockGeo = spire.toNonIndexed();
  rockGeo.computeVertexNormals();
  parts.push(
    prepGeo(rockGeo, (c, x, y, z) => {
      const tDown = clamp(-y / depth, 0, 1);
      const band = 0.5 + 0.5 * sin(y * 0.9 + noise3(x, y, z) * 1.8);
      c.setHex(0x8e7265)
        .lerp(_colorB.setHex(0xb88f74), band * 0.55)
        .lerp(_colorB.setHex(0x454e6b), smoothstep(0.32, 0.96, tDown) * 0.72);
    }),
  );
  spire.dispose();
  rockGeo.dispose();

  // (b) Stepped lush emerald grass cap overhanging the rock lip
  const capH = 0.95 + radius * 0.16;
  const cap = new T.CylinderGeometry(radius * 1.04, radius * 1.09, capH, 8, 1);
  cap.translate(0, capH * 0.38, 0);
  const cp = cap.attributes.position;
  for (let i = 0; i < cp.count; i++) {
    const vx = cp.getX(i);
    const vy = cp.getY(i);
    const vz = cp.getZ(i);
    const n = noise3(vx * 0.5, vy, vz * 0.5);
    const dome = vy > capH * 0.45 ? (1 - min(1, sqrt(vx * vx + vz * vz) / (radius * 1.06))) * (0.65 + radius * 0.14) : 0;
    cp.setXYZ(i, vx * (1 + n * 0.1), vy + dome + n * 0.16, vz * (1 + n * 0.1));
  }
  const capNon = cap.toNonIndexed();
  capNon.computeVertexNormals();
  parts.push(
    prepGeo(capNon, (c, _x, y) => {
      const h = smoothstep(0, capH + radius * 0.15, y);
      c.setHex(0x2f7036).lerp(_colorB.setHex(0x7cc447), h);
    }),
  );
  cap.dispose();
  capNon.dispose();

  // (c) Turquoise sky-pond feeding the waterfall at the front edge
  const pond = new T.CylinderGeometry(radius * 0.32, radius * 0.28, 0.22, 8);
  pond.translate(0, capH * 0.9 + 0.15, radius * 0.56);
  parts.push(prepGeo(pond, 0x3ed4f0));
  pond.dispose();

  // (d) Hanging vine / root tendrils dangling off the underside
  const vineCount = 4 + floor(rng() * 4);
  for (let v = 0; v < vineCount; v++) {
    const ang = (v / vineCount) * TAU + rng() * 0.4;
    const vr = radius * (0.68 + rng() * 0.32);
    const vLen = depth * (0.32 + rng() * 0.52);
    const vg = new T.CylinderGeometry(0.08, 0.025, vLen, 4);
    vg.translate(cos(ang) * vr, -vLen * 0.5 + 0.1, sin(ang) * vr);
    parts.push(prepGeo(vg, 0x2e643a));
    vg.dispose();
  }

  // (e) Stylized alpine cypress & rounded sky-trees on the meadow crown
  for (let k = 0; k < treeCount; k++) {
    const ang = rng() * TAU;
    const tr = radius * (0.2 + rng() * 0.62);
    const tx = cos(ang) * tr;
    const tz = sin(ang) * tr;
    // Keep clear of pond edge.
    if (tz > radius * 0.32 && abs(tx) < radius * 0.34) continue;
    const ty = capH * 0.88 + (1 - tr / radius) * 0.5;
    const th = (0.95 + rng() * 0.9) * (0.6 + radius * 0.07);
    const trunk = new T.CylinderGeometry(0.11 * th, 0.16 * th, 0.9 * th, 5);
    trunk.translate(tx, ty + 0.45 * th, tz);
    parts.push(prepGeo(trunk, 0x5c3e2e));
    trunk.dispose();
    if (rng() > 0.42) {
      // Tiered cypress pine
      const c1 = new T.ConeGeometry(0.68 * th, 1.85 * th, 6);
      c1.translate(tx, ty + 1.55 * th, tz);
      const c2 = new T.ConeGeometry(0.46 * th, 1.45 * th, 6);
      c2.translate(tx, ty + 2.45 * th, tz);
      parts.push(prepGeo(c1, 0x22623a), prepGeo(c2, 0x3ea858));
      c1.dispose();
      c2.dispose();
    } else {
      // Lush emerald puff tree
      const crown = new T.IcosahedronGeometry(0.82 * th, 0);
      crown.translate(tx, ty + 1.5 * th, tz);
      parts.push(prepGeo(crown, rng() > 0.3 ? 0x52ad47 : 0x7bc94a));
      crown.dispose();
    }
  }

  // (f) Tiny charming whitewashed sky-cottage or windmill tower
  let windmillAnchor = null;
  if (hasCottage) {
    const sc = 0.72 + radius * 0.055;
    const cx = -radius * 0.24;
    const cz = -radius * 0.14;
    const cy = capH * 0.95 + 0.3;
    const body = new T.BoxGeometry(1.5 * sc, 1.2 * sc, 1.3 * sc);
    body.translate(cx, cy + 0.6 * sc, cz);
    const roof = new T.ConeGeometry(1.25 * sc, 1.0 * sc, 4);
    roof.rotateY(PI / 4).translate(cx, cy + 1.65 * sc, cz);
    parts.push(prepGeo(body, 0xfff3de), prepGeo(roof, 0xd4523b));
    body.dispose();
    roof.dispose();
  }
  if (hasWindmill) {
    const sc = 0.85 + radius * 0.06;
    const wx = radius * 0.12;
    const wz = -radius * 0.18;
    const wy = capH * 0.98 + 0.32;
    const tower = new T.CylinderGeometry(0.55 * sc, 0.95 * sc, 3.3 * sc, 7);
    tower.translate(wx, wy + 1.65 * sc, wz);
    const capDome = new T.ConeGeometry(0.68 * sc, 0.85 * sc, 7);
    capDome.translate(wx, wy + 3.65 * sc, wz);
    parts.push(prepGeo(tower, 0xfff2dc), prepGeo(capDome, 0xc94a38));
    tower.dispose();
    capDome.dispose();
    windmillAnchor = { x: wx, y: wy + 2.85 * sc, z: wz + 0.62 * sc, sc };
  }

  return { geo: mergeSafe(parts), windmillAnchor };
}

function buildWindmillSailsGeo() {
  const parts = [];
  const hub = new T.CylinderGeometry(0.24, 0.24, 0.42, 6).rotateX(PI / 2);
  parts.push(prepGeo(hub, 0x805136));
  hub.dispose();
  for (let i = 0; i < 4; i++) {
    const a = (i * PI) / 2;
    const spar = new T.BoxGeometry(0.14, 2.55, 0.09);
    spar.translate(0, 1.35, 0).rotateZ(a);
    const sail = new T.BoxGeometry(0.64, 1.95, 0.04);
    sail.translate(0.36, 1.55, 0.03).rotateZ(a);
    parts.push(prepGeo(spar, 0x734426), prepGeo(sail, 0xfff8e7));
    spar.dispose();
    sail.dispose();
  }
  return mergeSafe(parts);
}

function createFloatingIslandsAndWaterfalls() {
  const rng = makeRng(774411);
  // Hand-placed dramatic aerial silhouettes across all 3 acts!
  // EVERY island keeps clear of |x| < 6.8 + radius*1.12 AND tunnel/train path!
  const specs = [
    // Act I portal framing islands
    { x: -16.8, y: 1.8, z: -26, r: 5.4, d: 13.5, wf: 26, wm: true, cot: false, trees: 6, rot: 0.4 },
    { x: 24.5, y: 4.5, z: -40, r: 4.8, d: 12.2, wf: 28, wm: false, cot: true, trees: 5, rot: -1.1 },
    { x: -34.0, y: 8.8, z: -56, r: 7.4, d: 18.0, wf: 34, wm: false, cot: true, trees: 8, rot: 0.9 },

    // Act II flanking archipelago seen past Cloud Tunnel arches
    { x: -36.5, y: 5.2, z: -96, r: 8.2, d: 21.0, wf: 36, wm: false, cot: true, trees: 9, rot: 0.35 },
    { x: 43.0, y: 9.2, z: -112, r: 7.8, d: 19.5, wf: 38, wm: true, cot: false, trees: 8, rot: -0.75 },
    { x: -52.0, y: 17.5, z: -134, r: 9.0, d: 22.0, wf: 42, wm: false, cot: false, trees: 7, rot: 1.2 },

    // Act III grand exit amphitheater guardians
    { x: -19.5, y: 3.0, z: -158, r: 6.2, d: 15.5, wf: 30, wm: true, cot: false, trees: 7, rot: 0.55 },
    { x: 29.0, y: 5.8, z: -168, r: 6.6, d: 16.5, wf: 32, wm: false, cot: true, trees: 7, rot: -0.6 },
    { x: -44.0, y: 12.0, z: -194, r: 8.8, d: 21.5, wf: 38, wm: false, cot: true, trees: 8, rot: 0.25 },
    { x: 48.0, y: 15.0, z: -202, r: 9.2, d: 23.0, wf: 40, wm: false, cot: false, trees: 7, rot: -0.9 },

    // High distant floating shards & small drifting rocks (no waterfalls)
    { x: -24.0, y: 14.5, z: -76, r: 2.3, d: 6.5, wf: 0, wm: false, cot: false, trees: 2, rot: 0.7 },
    { x: 35.0, y: 16.5, z: -74, r: 2.6, d: 7.2, wf: 0, wm: false, cot: false, trees: 2, rot: -1.4 },
    { x: -18.5, y: -4.2, z: -184, r: 2.8, d: 7.0, wf: 0, wm: false, cot: false, trees: 2, rot: 1.9 },
  ];

  const islandParts = [];
  const wfParts = [];
  const windmillTransforms = [];
  const mistSeeds = [];

  for (let i = 0; i < specs.length; i++) {
    const s = specs[i];
    const unit = buildFloatingIslandUnit(rng, s.r, s.d, s.wm, s.cot, s.trees);
    unit.geo.rotateY(s.rot).translate(s.x, s.y, s.z);
    islandParts.push(unit.geo);

    // Orbiting mini rock-shards dangling near each island.
    const shardN = s.r > 4.5 ? 3 : 1;
    for (let k = 0; k < shardN; k++) {
      const a = k * 2.15 + i * 0.9;
      const dist = s.r * (1.28 + rng() * 0.45);
      const sy = s.y - s.d * (0.28 + rng() * 0.52);
      const sr = 0.55 + rng() * 0.75;
      const sg = new T.OctahedronGeometry(sr, 0);
      sg.scale(0.95, 1.45, 0.88)
        .rotateY(rng() * TAU)
        .translate(s.x + cos(a) * dist, sy, s.z + sin(a) * dist);
      islandParts.push(prepGeo(sg, 0x6f687a));
      sg.dispose();
    }

    if (unit.windmillAnchor) {
      const a = unit.windmillAnchor;
      const cosR = cos(s.rot);
      const sinR = sin(s.rot);
      const wx = s.x + a.x * cosR + a.z * sinR;
      const wz = s.z - a.x * sinR + a.z * cosR;
      windmillTransforms.push({
        x: wx,
        y: s.y + a.y,
        z: wz,
        ry: s.rot,
        sc: a.sc,
        phase: i * 1.3,
      });
    }

    // Dripping waterfall ribbon + plunge mist seeds!
    if (s.wf > 0) {
      const cosR = cos(s.rot);
      const sinR = sin(s.rot);
      const lipLocalZ = s.r * 0.88;
      const lx = s.x + lipLocalZ * sinR;
      const lz = s.z + lipLocalZ * cosR;
      const capY = s.y + 0.95 + s.r * 0.16;
      const w = 1.15 + s.r * 0.24;

      // Waterfall ribbon gently arches outward at top lip then plunges straight into cloud sea.
      const g = new T.PlaneGeometry(w, s.wf, 2, 14);
      const p = g.attributes.position;
      for (let k = 0; k < p.count; k++) {
        const px = p.getX(k);
        const py = p.getY(k); // +wf/2 (top) .. -wf/2 (bottom)
        const fallT = (s.wf * 0.5 - py) / s.wf; // 0 top .. 1 bottom
        const outCurve = (1 - exp(-fallT * 5.2)) * (1.2 + s.r * 0.18);
        const widen = 1 + fallT * 0.55;
        p.setXYZ(k, px * widen, -fallT * s.wf, outCurve);
      }
      g.computeVertexNormals();
      g.rotateY(s.rot).translate(lx, capY - 0.15, lz);
      wfParts.push(g);

      // Second narrower side-drip stream on larger hero islands for organic beauty!
      if (s.r >= 6.0) {
        const g2 = new T.PlaneGeometry(w * 0.42, s.wf * 0.78, 1, 10);
        const p2 = g2.attributes.position;
        for (let k = 0; k < p2.count; k++) {
          const px = p2.getX(k);
          const py = p2.getY(k);
          const fallT = (s.wf * 0.39 - py) / (s.wf * 0.78);
          p2.setXYZ(k, px * (1 + fallT * 0.7), -fallT * s.wf * 0.78, fallT * 1.4);
        }
        g2.computeVertexNormals();
        g2.rotateY(s.rot + 0.52).translate(
          s.x + sin(s.rot + 0.52) * s.r * 0.92,
          capY - 0.45,
          s.z + cos(s.rot + 0.52) * s.r * 0.92,
        );
        wfParts.push(g2);
      }

      // Lip & plunge mist puffs
      mistSeeds.push({ x: lx, y: capY - 0.5, z: lz, sc: w * 0.95, phase: rng() * TAU });
      mistSeeds.push({ x: lx + sinR * 0.9, y: capY - s.wf * 0.52, z: lz + cosR * 0.9, sc: w * 1.4, phase: rng() * TAU });
      mistSeeds.push({ x: lx + sinR * 1.5, y: capY - s.wf * 0.85, z: lz + cosR * 1.5, sc: w * 2.1, phase: rng() * TAU });
      mistSeeds.push({ x: lx + sinR * 1.2, y: capY - s.wf * 0.95, z: lz + cosR * 1.2, sc: w * 2.4, phase: rng() * TAU });
    }
  }

  const islandGeo = mergeSafe(islandParts);
  const islandMat = new T.MeshStandardMaterial({
    vertexColors: true,
    roughness: 0.86,
    metalness: 0.04,
    flatShading: true,
  });
  const islands = new T.Mesh(islandGeo, islandMat);
  islands.frustumCulled = false;

  // Spinning windmill sails (1 InstancedMesh!)
  const sailGeo = buildWindmillSailsGeo();
  const sailMat = new T.MeshStandardMaterial({
    vertexColors: true,
    roughness: 0.78,
    metalness: 0.06,
  });
  const windmills = new T.InstancedMesh(sailGeo, sailMat, windmillTransforms.length);
  windmills.frustumCulled = false;

  // Animated Waterfall Ribbon Shader (1 draw call!)
  const wfGeo = mergeGeometries(wfParts, false);
  for (const p of wfParts) p.dispose();
  const wfUniforms = {
    uTime: { value: 0 },
    uFogColor: { value: new T.Color(0xc5e7ff) },
    uFogDensity: { value: 0.0042 },
  };
  const wfMat = new T.ShaderMaterial({
    uniforms: wfUniforms,
    transparent: true,
    depthWrite: false,
    side: T.DoubleSide,
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      varying float vFogDist;
      void main() {
        vUv = uv;
        vec4 mv = modelViewMatrix * vec4(position, 1.0);
        vFogDist = length(mv.xyz);
        gl_Position = projectionMatrix * mv;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uTime;
      uniform vec3 uFogColor;
      uniform float uFogDensity;
      varying vec2 vUv;
      varying float vFogDist;
      void main() {
        // vUv.y = 1 at top lip, 0 at misty plunge bottom.
        float flow = vUv.y * 5.2 + uTime * 2.1;
        float streaks = 0.55 + 0.45 * sin(vUv.x * 26.0 + sin(flow * 2.3) * 1.4);
        float foam = smoothstep(0.32, 0.92, sin(flow * 3.1 + vUv.x * 11.0) * 0.5 + 0.5);
        float lipFoam = smoothstep(0.84, 0.99, vUv.y);
        vec3 turquoise = vec3(0.30, 0.82, 0.98);
        vec3 crest = vec3(0.95, 0.99, 1.0);
        vec3 col = mix(turquoise, crest, clamp(streaks * 0.55 + foam * 0.4 + lipFoam * 0.65, 0.0, 1.0));

        float edgeX = smoothstep(0.0, 0.16, vUv.x) * smoothstep(1.0, 0.84, vUv.x);
        float bottomFade = smoothstep(0.0, 0.34, vUv.y);
        float alpha = edgeX * bottomFade * (0.62 + 0.3 * foam + 0.25 * lipFoam);

        float fogAmt = 1.0 - exp(-pow(vFogDist * uFogDensity, 2.0));
        col = mix(col, uFogColor, clamp(fogAmt, 0.0, 0.78));
        gl_FragColor = vec4(col, clamp(alpha, 0.0, 0.92));
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }
    `,
  });
  const waterfalls = new T.Mesh(wfGeo, wfMat);
  waterfalls.renderOrder = 4;
  waterfalls.frustumCulled = false;

  // Waterfall Mist Plumes (1 InstancedMesh)
  const mistGeo = new T.IcosahedronGeometry(1.0, 0);
  const mistMat = new T.MeshBasicMaterial({
    color: 0xeef9ff,
    transparent: true,
    opacity: 0.36,
    depthWrite: false,
  });
  const mist = new T.InstancedMesh(mistGeo, mistMat, mistSeeds.length);
  mist.renderOrder = 5;
  mist.frustumCulled = false;

  const group = new T.Group();
  group.add(islands, windmills, waterfalls, mist);

  function update(t) {
    // Rotate windmill sails gently
    for (let i = 0; i < windmillTransforms.length; i++) {
      const w = windmillTransforms[i];
      _dummy.position.set(w.x, w.y, w.z);
      _dummy.rotation.set(0, w.ry, 0);
      _dummy.rotateZ(t * 0.95 + w.phase);
      _dummy.scale.setScalar(w.sc);
      _dummy.updateMatrix();
      windmills.setMatrixAt(i, _dummy.matrix);
    }
    windmills.instanceMatrix.needsUpdate = true;

    // Billow waterfall mist plumes upward subtly
    for (let i = 0; i < mistSeeds.length; i++) {
      const m = mistSeeds[i];
      const pulse = 0.85 + 0.25 * sin(t * 1.45 + m.phase);
      const lift = (sin(t * 0.9 + m.phase) * 0.5 + 0.5) * 1.4;
      _dummy.position.set(m.x, m.y + lift, m.z);
      _dummy.rotation.set(0, t * 0.15 + m.phase, 0);
      _dummy.scale.set(m.sc * pulse, m.sc * 0.58 * pulse, m.sc * pulse);
      _dummy.updateMatrix();
      mist.setMatrixAt(i, _dummy.matrix);
    }
    mist.instanceMatrix.needsUpdate = true;
  }

  return { group, wfUniforms, update };
}

// ---------------------------------------------------------------------------
// 6. Flying Steam Train ("The Zephyr Express") — Cobalt, Ivory & Brass
// ---------------------------------------------------------------------------
function buildLocomotiveGeo() {
  const parts = [];
  const COBALT = 0x173766;
  const DEEP = 0x0f2344;
  const BRASS = 0xf2b949;
  const IVORY = 0xf8eedb;
  const COAL = 0x1f2836;
  const STEEL = 0x9cb0c9;
  const GLOW = 0xffca62;
  const AETHER = 0x4ef0ff;

  // Main underframe chassis (local forward is -Z!)
  parts.push(
    prepGeo(new T.BoxGeometry(2.05, 0.48, 8.6).translate(0, 0.55, 0), DEEP),
  );
  // Cylindrical streamlined boiler pointing toward -Z
  parts.push(
    prepGeo(
      new T.CylinderGeometry(0.92, 0.96, 5.4, 14)
        .rotateX(PI / 2)
        .translate(0, 1.56, -1.0),
      COBALT,
    ),
  );
  // Boiler brass bands
  for (const bz of [-3.3, -2.0, -0.7, 0.6]) {
    parts.push(
      prepGeo(
        new T.CylinderGeometry(0.99, 0.99, 0.14, 14)
          .rotateX(PI / 2)
          .translate(0, 1.56, bz),
        BRASS,
      ),
    );
  }
  // Rounded nose cone & headlamp cowl
  parts.push(
    prepGeo(
      new T.CylinderGeometry(0.32, 0.92, 1.25, 14)
        .rotateX(-PI / 2)
        .translate(0, 1.56, -4.3),
      DEEP,
    ),
  );
  // Brass cowcatcher prow
  parts.push(
    prepGeo(
      new T.ConeGeometry(1.12, 1.55, 4)
        .rotateX(-PI / 2)
        .rotateZ(PI / 4)
        .scale(1.05, 0.52, 1.0)
        .translate(0, 0.52, -4.85),
      BRASS,
    ),
  );
  // Engineer cab
  parts.push(
    prepGeo(new T.BoxGeometry(2.38, 2.25, 2.8).translate(0, 1.85, 2.75), COBALT),
  );
  // Curved ivory cab roof + brass overhang
  parts.push(
    prepGeo(new T.BoxGeometry(2.72, 0.24, 3.25).translate(0, 3.06, 2.75), IVORY),
  );
  parts.push(
    prepGeo(new T.BoxGeometry(2.78, 0.08, 3.3).translate(0, 2.94, 2.75), BRASS),
  );
  // Glowing cab windows (side + front)
  for (const side of [-1, 1]) {
    parts.push(
      prepGeo(new T.BoxGeometry(0.08, 0.78, 1.45).translate(side * 1.2, 2.15, 2.75), GLOW),
    );
  }
  // Tall flared brass smokestack
  parts.push(
    prepGeo(new T.CylinderGeometry(0.42, 0.28, 1.65, 10).translate(0, 3.02, -3.15), COAL),
  );
  parts.push(
    prepGeo(new T.TorusGeometry(0.44, 0.09, 6, 12).rotateX(PI / 2).translate(0, 3.82, -3.15), BRASS),
  );
  // Brass steam dome & whistle bell
  parts.push(
    prepGeo(new T.SphereGeometry(0.48, 10, 8).translate(0, 2.48, -1.2), BRASS),
  );
  parts.push(
    prepGeo(new T.SphereGeometry(0.32, 8, 6).translate(0, 2.42, 0.3), STEEL),
  );
  // Iconic Art-Deco sweeping sky wing-fins flanking the locomotive!
  for (const side of [-1, 1]) {
    const wing = new T.BoxGeometry(1.75, 0.14, 4.1);
    wing.rotateZ(side * 0.18).rotateY(side * -0.22).translate(side * 1.72, 1.15, -0.35);
    parts.push(prepGeo(wing, IVORY));
    const trim = new T.BoxGeometry(1.82, 0.08, 0.28);
    trim.rotateZ(side * 0.18).rotateY(side * -0.22).translate(side * 1.78, 1.18, -2.25);
    parts.push(prepGeo(trim, BRASS));
    // Glowing under-wing aether engine pod
    parts.push(
      prepGeo(
        new T.CylinderGeometry(0.22, 0.32, 2.1, 8)
          .rotateX(PI / 2)
          .translate(side * 1.72, 0.85, 0.1),
        DEEP,
      ),
    );
    parts.push(
      prepGeo(new T.SphereGeometry(0.25, 8, 6).translate(side * 1.72, 0.85, 1.18), AETHER),
    );
  }
  return mergeSafe(parts);
}

function buildSkyCoachGeo(isTender = false) {
  const parts = [];
  const COBALT = 0x1a3f75;
  const DEEP = 0x102446;
  const BRASS = 0xf0b848;
  const IVORY = 0xf8eedb;
  const GLOW = 0xffcf70;

  if (isTender) {
    parts.push(prepGeo(new T.BoxGeometry(2.1, 0.45, 5.2).translate(0, 0.55, 0), DEEP));
    parts.push(prepGeo(new T.BoxGeometry(2.16, 1.35, 4.9).translate(0, 1.42, 0), COBALT));
    parts.push(prepGeo(new T.BoxGeometry(2.24, 0.12, 5.0).translate(0, 2.12, 0), BRASS));
    // Glowing cyan aether-crystal cargo mound
    parts.push(
      prepGeo(new T.DodecahedronGeometry(0.85, 0).scale(1.0, 0.55, 2.1).translate(0, 2.25, 0), 0x45dfff),
    );
    for (const side of [-1, 1]) {
      parts.push(
        prepGeo(
          new T.BoxGeometry(1.15, 0.12, 2.4)
            .rotateZ(side * 0.14)
            .translate(side * 1.48, 0.96, 0),
          IVORY,
        ),
      );
    }
    return mergeSafe(parts);
  }

  // Panoramic Pullmans sky-coach
  parts.push(prepGeo(new T.BoxGeometry(2.18, 0.44, 7.6).translate(0, 0.55, 0), DEEP));
  parts.push(prepGeo(new T.BoxGeometry(2.28, 1.95, 7.35).translate(0, 1.72, 0), COBALT));
  parts.push(prepGeo(new T.BoxGeometry(2.44, 0.34, 7.65).translate(0, 2.86, 0), IVORY));
  parts.push(prepGeo(new T.BoxGeometry(2.38, 0.12, 7.45).translate(0, 0.92, 0), BRASS));
  parts.push(prepGeo(new T.BoxGeometry(2.38, 0.12, 7.45).translate(0, 2.66, 0), BRASS));

  // Warm illuminated panoramic window bays along both sides
  for (const side of [-1, 1]) {
    for (let w = 0; w < 4; w++) {
      const wz = -2.45 + w * 1.64;
      parts.push(
        prepGeo(new T.BoxGeometry(0.08, 0.72, 1.05).translate(side * 1.15, 1.92, wz), GLOW),
      );
    }
    // Delicate brass glide-fins
    parts.push(
      prepGeo(
        new T.BoxGeometry(1.05, 0.1, 3.0)
          .rotateZ(side * 0.15)
          .translate(side * 1.56, 0.95, 0),
        IVORY,
      ),
    );
  }
  return mergeSafe(parts);
}

function createFlyingSteamTrain() {
  const trainGroup = new T.Group();

  // Gentle sweeping 3D sky-rail curve strictly on the RIGHT flank (x >= +12.6 always!).
  const railX = (z) => {
    const u = clamp(-z / SET_LEN, -0.2, 1.25);
    return 13.8 + 2.4 * sin(u * PI * 1.25 - 0.3) + 1.8 * smoothstep(0.32, 0.56, u) * (1 - smoothstep(0.68, 0.92, u));
  };
  const railY = (z) => {
    const u = clamp(-z / SET_LEN, -0.2, 1.25);
    return 2.6 + 1.65 * sin(u * PI * 1.65 + 0.4) + 1.2 * smoothstep(0.0, 1.0, u);
  };

  const trainMat = new T.MeshStandardMaterial({
    vertexColors: true,
    roughness: 0.42,
    metalness: 0.28,
    emissive: 0x241d10,
    emissiveIntensity: 0.12,
  });

  const locoGeo = buildLocomotiveGeo();
  const tenderGeo = buildSkyCoachGeo(true);
  const coachGeo = buildSkyCoachGeo(false);

  const loco = new T.Mesh(locoGeo, trainMat);
  const tender = new T.Mesh(tenderGeo, trainMat);
  const coaches = [
    new T.Mesh(coachGeo, trainMat),
    new T.Mesh(coachGeo, trainMat),
    new T.Mesh(coachGeo, trainMat),
  ];

  // HDR glowing headlight bulb + soft warm beam cone ahead of the engine
  const lampBulb = new T.Mesh(
    new T.SphereGeometry(0.36, 10, 8),
    new T.MeshBasicMaterial({ color: new T.Color(2.2, 1.85, 1.15) }),
  );
  lampBulb.position.set(0, 1.58, -4.88);
  loco.add(lampBulb);

  const beamCone = new T.Mesh(
    new T.ConeGeometry(2.6, 13.5, 14, 1, true).rotateX(PI / 2).translate(0, 0, -6.75),
    new T.MeshBasicMaterial({
      color: 0xffe8a6,
      transparent: true,
      opacity: 0.11,
      depthWrite: false,
      side: T.DoubleSide,
      blending: T.AdditiveBlending,
    }),
  );
  beamCone.position.set(0, 1.58, -4.95);
  loco.add(beamCone);

  const cars = [
    { mesh: loco, offset: 0 },
    { mesh: tender, offset: 7.4 },
    { mesh: coaches[0], offset: 14.3 },
    { mesh: coaches[1], offset: 22.6 },
    { mesh: coaches[2], offset: 30.9 },
  ];
  for (const c of cars) {
    c.mesh.frustumCulled = false;
    trainGroup.add(c.mesh);
  }

  // Glowing cyan-gold aether levitation rings under every car (1 InstancedMesh!)
  const ringGeo = new T.TorusGeometry(0.72, 0.11, 6, 14).rotateX(PI / 2);
  const ringMat = new T.MeshBasicMaterial({
    color: new T.Color(0.55, 1.65, 1.95),
    transparent: true,
    opacity: 0.85,
  });
  const ringCount = 10;
  const liftRings = new T.InstancedMesh(ringGeo, ringMat, ringCount);
  liftRings.frustumCulled = false;
  trainGroup.add(liftRings);

  // Subtle glowing dual sky-rail light ribbons along the entire flying path (1 Mesh!)
  const railPtsL = [];
  const railPtsR = [];
  const railSteps = 56;
  for (let i = 0; i <= railSteps; i++) {
    const z = 18 - (i / railSteps) * 256;
    const rx = railX(z);
    const ry = railY(z) - 0.18;
    railPtsL.push(new T.Vector3(rx - 0.88, ry, z));
    railPtsR.push(new T.Vector3(rx + 0.88, ry, z));
  }
  const railCurveL = new T.CatmullRomCurve3(railPtsL);
  const railCurveR = new T.CatmullRomCurve3(railPtsR);
  const railGeo = mergeSafe([
    prepGeo(new T.TubeGeometry(railCurveL, 40, 0.085, 4, false), 0x8ef2ff),
    prepGeo(new T.TubeGeometry(railCurveR, 40, 0.085, 4, false), 0xffdfa0),
  ]);
  const railMat = new T.MeshBasicMaterial({
    vertexColors: true,
    transparent: true,
    opacity: 0.44,
    depthWrite: false,
    blending: T.AdditiveBlending,
  });
  const skyRails = new T.Mesh(railGeo, railMat);
  skyRails.frustumCulled = false;
  trainGroup.add(skyRails);

  // Billowing animated steam plume trailing from the smokestack (1 InstancedMesh!)
  const steamGeo = new T.IcosahedronGeometry(0.68, 0);
  const steamMat = new T.MeshStandardMaterial({
    color: 0xfffaf2,
    roughness: 0.95,
    metalness: 0.0,
    transparent: true,
    opacity: 0.66,
    depthWrite: false,
    emissive: 0x7a8eae,
    emissiveIntensity: 0.18,
  });
  const STEAM_COUNT = 38;
  const steam = new T.InstancedMesh(steamGeo, steamMat, STEAM_COUNT);
  steam.renderOrder = 5;
  steam.frustumCulled = false;
  trainGroup.add(steam);

  function update(d, t) {
    // Keep the train majestically pacing alongside the rider in 3/4 view!
    const clampedD = clamp(d, -180, 230);
    // Smooth lead: visible ahead on approach, races right beside you across 0..208.
    const lead = 16 + 10 * (1 - smoothstep(-10, 120, clampedD)) + sin(t * 0.6) * 2.2;
    const noseZ = clamp(-(clampedD * 0.92 + lead), -224, -18);

    let ringIdx = 0;
    for (let i = 0; i < cars.length; i++) {
      const c = cars[i];
      const cz = noseZ + c.offset;
      const cx = railX(cz);
      const cy = railY(cz) + 0.16 * sin(t * 2.4 + i * 0.8);

      const fz = cz - 2.2;
      const fx = railX(fz);
      const fy = railY(fz) + 0.16 * sin(t * 2.4 + i * 0.8);
      c.mesh.position.set(cx, cy, cz);
      // Pure local-space orientation (-Z forward toward next point on sky-rail)
      // so parent placement/rotation never breaks train alignment.
      _vA.set(cx, cy, cz);
      _vB.set(fx, fy, fz);
      _mat4.lookAt(_vA, _vB, _vUp);
      c.mesh.quaternion.setFromRotationMatrix(_mat4);
      // Subtle heroic banking into the sky curve.
      const bank = clamp((fx - cx) * -0.14, -0.22, 0.22);
      c.mesh.rotateZ(bank);

      // Place 2 glowing aether levitation rings underneath each car.
      for (const lz of [-1.75, 1.75]) {
        const pulse = 0.92 + 0.14 * sin(t * 6.5 + ringIdx * 0.9);
        _vA.set(0, 0.08, lz).applyQuaternion(c.mesh.quaternion).add(c.mesh.position);
        _dummy.position.copy(_vA);
        _dummy.rotation.copy(c.mesh.rotation);
        _dummy.scale.set(pulse, 1.0, pulse);
        _dummy.updateMatrix();
        liftRings.setMatrixAt(ringIdx++, _dummy.matrix);
      }
    }
    liftRings.instanceMatrix.needsUpdate = true;

    // Update billowing steam plume arcing behind the smokestack.
    _vB.set(0, 3.85, -3.15).applyQuaternion(loco.quaternion).add(loco.position);
    for (let i = 0; i < STEAM_COUNT; i++) {
      const frac = ((i / STEAM_COUNT) + t * 0.36) % 1;
      const back = frac * 34.0;
      const pz = _vB.z + back;
      const curveDrift = (railX(pz) - railX(_vB.z)) * 0.65;
      const wobbleX = sin(frac * 9.0 + t * 3.1 + i) * frac * 1.45;
      const rise = pow(frac, 0.72) * 5.2 + sin(frac * 6.0 - t * 2.0) * 0.35;
      const sc = (0.48 + frac * 2.65) * (1 - smoothstep(0.84, 1.0, frac));
      _dummy.position.set(_vB.x + curveDrift + wobbleX, _vB.y + rise, pz);
      _dummy.rotation.set(frac * 2.0, t * 0.4 + i, frac * 1.3);
      _dummy.scale.set(sc * 1.15, sc * 0.88, sc * 1.18);
      _dummy.updateMatrix();
      steam.setMatrixAt(i, _dummy.matrix);
    }
    steam.instanceMatrix.needsUpdate = true;
  }

  return { group: trainGroup, update };
}

// ---------------------------------------------------------------------------
// 7. Soaring Migrating Birds (1 InstancedMesh, vertex-shader wing flap!)
// ---------------------------------------------------------------------------
function buildBirdGeo() {
  // Sleek swan/crane silhouette facing -Z with wide wings along +/-X.
  const parts = [];
  // Tapered body
  parts.push(
    prepGeo(
      new T.ConeGeometry(0.16, 0.92, 6).rotateX(-PI / 2).scale(1.0, 0.72, 1.0),
      0xfafcff,
    ),
  );
  // Graceful neck & beak
  parts.push(
    prepGeo(
      new T.ConeGeometry(0.08, 0.52, 5).rotateX(-PI / 2).translate(0, 0.04, -0.62),
      0xf5f9ff,
    ),
  );
  parts.push(
    prepGeo(
      new T.ConeGeometry(0.038, 0.24, 4).rotateX(-PI / 2).translate(0, 0.03, -0.94),
      0xf0ad3e,
    ),
  );
  // Fanned tail
  parts.push(
    prepGeo(
      new T.BoxGeometry(0.36, 0.04, 0.34).translate(0, 0.0, 0.48),
      0x8aa2c8,
    ),
  );
  // Wide swept wings (inner ivory, outer slate-indigo tips)
  for (const side of [-1, 1]) {
    const inner = new T.BoxGeometry(0.66, 0.05, 0.38);
    inner.rotateY(side * -0.14).translate(side * 0.38, 0.04, -0.05);
    parts.push(prepGeo(inner, 0xf8fbff));
    const outer = new T.BoxGeometry(0.72, 0.04, 0.24);
    outer.rotateY(side * -0.34).translate(side * 0.96, 0.06, 0.06);
    parts.push(prepGeo(outer, 0x3b537e));
  }
  return mergeSafe(parts);
}

function createMigratingBirds() {
  const BIRD_COUNT = 24;
  const geo = buildBirdGeo();
  const phases = new Float32Array(BIRD_COUNT);
  const speeds = new Float32Array(BIRD_COUNT);
  const rng = makeRng(551199);

  const meta = [];
  // Flock A (16 birds): sweeping V-skein soaring majestically above the route!
  for (let i = 0; i < 16; i++) {
    const rank = i === 0 ? 0 : Math.ceil(i / 2);
    const side = i === 0 ? 0 : i % 2 === 1 ? -1 : 1;
    phases[i] = rng() * TAU;
    speeds[i] = 4.6 + rng() * 0.9;
    meta.push({
      flock: 0,
      rank,
      side,
      jitterX: (rng() - 0.5) * 0.65,
      jitterY: (rng() - 0.5) * 0.65,
      sc: i === 0 ? 1.38 : 1.05 + rng() * 0.28,
    });
  }
  // Flock B (8 birds): circling thermals beside the left hero waterfall islands!
  for (let i = 16; i < BIRD_COUNT; i++) {
    phases[i] = rng() * TAU;
    speeds[i] = 5.4 + rng() * 1.1;
    meta.push({
      flock: 1,
      ang0: ((i - 16) / 8) * TAU,
      rad: 5.5 + rng() * 7.5,
      baseY: 5.5 + rng() * 9.5,
      sc: 0.85 + rng() * 0.3,
    });
  }

  geo.setAttribute("aPhase", new T.InstancedBufferAttribute(phases, 1));
  geo.setAttribute("aSpeed", new T.InstancedBufferAttribute(speeds, 1));

  const uniforms = {
    uTime: { value: 0 },
  };
  const mat = new T.MeshStandardMaterial({
    vertexColors: true,
    roughness: 0.65,
    metalness: 0.05,
    emissive: 0x3b4d70,
    emissiveIntensity: 0.16,
  });
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uTime = uniforms.uTime;
    shader.vertexShader =
      `uniform float uTime;\nattribute float aPhase;\nattribute float aSpeed;\n` +
      shader.vertexShader.replace(
        "#include <begin_vertex>",
        /* glsl */ `
        #include <begin_vertex>
        float span = abs(transformed.x);
        // Periodic soaring glide windows for lifelike bird flight!
        float glide = smoothstep(0.25, 0.85, sin(uTime * 0.45 + aPhase * 1.3));
        float flapAmp = mix(0.62, 0.10, glide);
        float flap = sin(uTime * aSpeed + aPhase - span * 0.55) * flapAmp;
        float wingBend = smoothstep(0.08, 1.3, span);
        transformed.y += flap * wingBend * span;
        // Subtle body bob opposite the downstroke.
        transformed.y -= flap * 0.06 * (1.0 - wingBend);
        `,
      );
  };
  mat.customProgramCacheKey = () => "cloudsea-birds-v1";

  const birds = new T.InstancedMesh(geo, mat, BIRD_COUNT);
  birds.frustumCulled = false;

  function update(d, t) {
    uniforms.uTime.value = t;
    // Flock A progresses forward along the skyway above the rider (y >= 16.5 always when near center!).
    const baseZ = -((d * 0.6 + t * 8.5 + 32) % 210);
    const sweepX = sin(t * 0.24) * 18.0 - 6.5;

    for (let i = 0; i < BIRD_COUNT; i++) {
      const m = meta[i];
      if (m.flock === 0) {
        const vx = sweepX + m.side * m.rank * 2.15 + m.jitterX;
        const vz = baseZ + m.rank * 2.25;
        let vy = 18.2 + sin(t * 0.42 + m.rank * 0.3) * 1.8 + m.jitterY;
        // Hard clear-lane guard when near center.
        if (abs(vx) < 7.5) vy = max(vy, 16.4);
        _dummy.position.set(vx, vy, vz);
        _dummy.rotation.set(
          -0.04 * cos(t * 0.42 + m.rank * 0.3),
          cos(t * 0.24) * -0.35,
          sin(t * 0.24) * 0.22,
        );
        _dummy.scale.setScalar(m.sc);
      } else {
        // Orbiting thermal beside the left waterfall sanctuary (x < -12 always!).
        const a = m.ang0 + t * 0.42;
        const cx = -22.5 + cos(a) * m.rad;
        const cz = -58 + sin(a) * m.rad * 1.25;
        const cy = m.baseY + sin(a * 2.0 + t * 0.5) * 1.4;
        _dummy.position.set(min(cx, -10.5), cy, cz);
        _dummy.rotation.set(0.05, -a, 0.34);
        _dummy.scale.setScalar(m.sc);
      }
      _dummy.updateMatrix();
      birds.setMatrixAt(i, _dummy.matrix);
    }
    birds.instanceMatrix.needsUpdate = true;
  }

  return { group: birds, update };
}

// ---------------------------------------------------------------------------
// 8. Distant Anvil Stormfront & Animated Forked Lightning Bolts
// ---------------------------------------------------------------------------
function buildLightningBoltGeo(rng, topX, topY, topZ, height, segs, boltId) {
  const parts = [];
  let cx = topX;
  let cy = topY;
  let cz = topZ;

  function addSegment(x0, y0, z0, x1, y1, z1, width) {
    _vA.set(x0, y0, z0);
    _vB.set(x1, y1, z1);
    const len = _vA.distanceTo(_vB);
    if (len < 0.01) return;
    _vC.copy(_vB).sub(_vA).normalize();
    const g = new T.CylinderGeometry(width * 0.72, width * 0.5, len, 4, 1);
    const q = new T.Quaternion().setFromUnitVectors(new T.Vector3(0, 1, 0), _vC);
    g.applyQuaternion(q);
    g.translate((x0 + x1) * 0.5, (y0 + y1) * 0.5, (z0 + z1) * 0.5);
    const non = g.toNonIndexed();
    g.dispose();
    const n = non.attributes.position.count;
    non.setAttribute("aBoltId", new T.BufferAttribute(new Float32Array(n).fill(boltId), 1));
    if (non.attributes.uv) non.deleteAttribute("uv");
    parts.push(non);
  }

  const dy = height / segs;
  for (let i = 0; i < segs; i++) {
    const nx = cx + (rng() - 0.5) * 9.5;
    const ny = cy - dy;
    const nz = cz + (rng() - 0.5) * 5.0;
    addSegment(cx, cy, cz, nx, ny, nz, 0.78 - (i / segs) * 0.34);
    // Jagged forked side branches
    if (i > 1 && i < segs - 2 && rng() > 0.52) {
      let bx = nx;
      let by = ny;
      let bz = nz;
      const side = rng() > 0.5 ? 1 : -1;
      for (let b = 0; b < 3; b++) {
        const bnx = bx + side * (3.2 + rng() * 4.5);
        const bny = by - dy * (0.72 + rng() * 0.45);
        const bnz = bz + (rng() - 0.5) * 3.0;
        addSegment(bx, by, bz, bnx, bny, bnz, 0.36 - b * 0.08);
        bx = bnx;
        by = bny;
        bz = bnz;
      }
    }
    cx = nx;
    cy = ny;
    cz = nz;
  }
  return mergeSafe(parts);
}

function createStormAndLightning() {
  const rng = makeRng(449911);
  const group = new T.Group();

  // Towering indigo-slate anvil stormcloud supercell (flanks + far horizon crest)
  const stormPuffGeo = buildCloudPuffGeo(808, 2, 0.58);
  const stormUniforms = {
    uFlashA: { value: 0 },
    uFlashB: { value: 0 },
    uFogColor: { value: new T.Color(0xc5e7ff) },
  };
  const stormMat = new T.ShaderMaterial({
    uniforms: stormUniforms,
    vertexShader: /* glsl */ `
      varying vec3 vNormalW;
      varying vec3 vWorldPos;
      varying vec3 vColor;
      varying float vFogDist;
      void main() {
        #ifdef USE_INSTANCING
          vec4 wp = modelMatrix * instanceMatrix * vec4(position, 1.0);
          vNormalW = normalize(mat3(modelMatrix) * mat3(instanceMatrix) * normal);
        #else
          vec4 wp = modelMatrix * vec4(position, 1.0);
          vNormalW = normalize(mat3(modelMatrix) * normal);
        #endif
        vWorldPos = wp.xyz;
        vColor = color;
        vec4 mv = viewMatrix * wp;
        vFogDist = length(mv.xyz);
        gl_Position = projectionMatrix * mv;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uFlashA;
      uniform float uFlashB;
      uniform vec3 uFogColor;
      varying vec3 vNormalW;
      varying vec3 vWorldPos;
      varying vec3 vColor;
      varying float vFogDist;
      void main() {
        vec3 sunDir = normalize(vec3(-0.55, 0.72, 0.36));
        float ndl = max(dot(vNormalW, sunDir), 0.0);
        // Dramatic dark indigo-slate anvil with subtle warm golden edge lighting.
        vec3 base = mix(vec3(0.18, 0.22, 0.37), vec3(0.45, 0.50, 0.68), ndl) * (0.72 + 0.35 * vColor);
        base += vec3(0.24, 0.16, 0.14) * pow(max(0.0, ndl), 4.0) * 0.45;

        // Internal electric cloud illumination synced to lightning strikes!
        float distA = length(vWorldPos.xz - vec2(68.0, -212.0));
        float distB = length(vWorldPos.xz - vec2(-76.0, -220.0));
        float glowA = exp(-distA * 0.022) * uFlashA;
        float glowB = exp(-distB * 0.022) * uFlashB;
        base += vec3(0.62, 0.85, 1.25) * (glowA + glowB) * 1.15;

        // Lighter aerial perspective so the supercell looms ominously in the distance.
        float fogAmt = 1.0 - exp(-pow(vFogDist * 0.0021, 2.0));
        base = mix(base, mix(uFogColor, vec3(0.44, 0.52, 0.74), 0.42), clamp(fogAmt, 0.0, 0.72));
        gl_FragColor = vec4(base, 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }
    `,
    vertexColors: true,
  });

  const stormList = [];
  function pushStorm(x, y, z, sx, sy, sz, ry) {
    _dummy.position.set(x, y, z);
    _dummy.rotation.set(0, ry, 0);
    _dummy.scale.set(sx, sy, sz);
    _dummy.updateMatrix();
    _box.copy(stormPuffGeo.boundingBox).applyMatrix4(_dummy.matrix);
    if (
      _box.min.z < 10 &&
      _box.max.z > -212 &&
      _box.min.x < 6.2 &&
      _box.max.x > -6.2 &&
      _box.min.y < 15.0 &&
      _box.max.y > -2.0
    ) {
      return;
    }
    stormList.push(_dummy.matrix.clone());
  }
  // Right colossal storm anvil
  for (let i = 0; i < 24; i++) {
    const x = 44 + rng() * 94;
    const z = -194 - rng() * 68;
    const y = -6 + rng() * 58;
    const sc = 11.5 + rng() * 14.5;
    pushStorm(x, y, z, sc * 1.32, sc * 0.78, sc * 1.08, rng() * TAU);
  }
  // Left distant anvil ridge
  for (let i = 0; i < 20; i++) {
    const x = -126 + rng() * 82;
    const z = -202 - rng() * 64;
    const y = 2 + rng() * 56;
    const sc = 10.5 + rng() * 13.5;
    pushStorm(x, y, z, sc * 1.28, sc * 0.74, sc * 1.05, rng() * TAU);
  }
  // High distant storm crown arching subtly over the far exit horizon (y >= +40)
  for (let i = 0; i < 12; i++) {
    const x = -48 + i * 9.2 + (rng() - 0.5) * 8;
    const z = -232 - rng() * 32;
    const y = 42 + rng() * 16;
    const sc = 11 + rng() * 9.5;
    pushStorm(x, y, z, sc * 1.45, sc * 0.64, sc * 1.05, rng() * TAU);
  }

  const stormClouds = new T.InstancedMesh(stormPuffGeo, stormMat, stormList.length);
  stormClouds.frustumCulled = false;
  for (let i = 0; i < stormList.length; i++) {
    stormClouds.setMatrixAt(i, stormList[i]);
  }
  stormClouds.instanceMatrix.needsUpdate = true;
  group.add(stormClouds);

  // 3 pre-built jagged branching lightning bolts merged into 1 draw call!
  const boltGeo = mergeSafe([
    buildLightningBoltGeo(rng, 70, 48, -206, 72, 13, 0),
    buildLightningBoltGeo(rng, -78, 52, -214, 70, 12, 1),
    buildLightningBoltGeo(rng, 22, 58, -238, 62, 11, 2),
  ]);
  const boltUniforms = {
    uFlash: { value: new T.Vector3(0, 0, 0) },
  };
  const boltMat = new T.ShaderMaterial({
    uniforms: boltUniforms,
    transparent: true,
    depthWrite: false,
    blending: T.AdditiveBlending,
    vertexShader: /* glsl */ `
      attribute float aBoltId;
      varying float vBoltId;
      void main() {
        vBoltId = aBoltId;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      uniform vec3 uFlash;
      varying float vBoltId;
      void main() {
        float intensity = vBoltId < 0.5 ? uFlash.x : (vBoltId < 1.5 ? uFlash.y : uFlash.z);
        if (intensity < 0.01) discard;
        // HDR cyan-white core so Powder Rush bloom adds an electric halo!
        vec3 col = mix(vec3(0.55, 0.85, 2.2), vec3(2.4, 2.6, 3.0), intensity) * intensity;
        gl_FragColor = vec4(col, clamp(intensity, 0.0, 1.0));
      }
    `,
  });
  const bolts = new T.Mesh(boltGeo, boltMat);
  bolts.renderOrder = 8;
  bolts.frustumCulled = false;
  group.add(bolts);

  // Soft electric sheet-flash halos inside the storm clouds (1 Mesh)
  const haloParts = [
    new T.PlaneGeometry(72, 58).translate(70, 26, -208),
    new T.PlaneGeometry(68, 54).translate(-78, 30, -216),
    new T.PlaneGeometry(58, 48).translate(22, 34, -240),
  ];
  haloParts.forEach((g, idx) => {
    const n = g.attributes.position.count;
    g.setAttribute("aBoltId", new T.BufferAttribute(new Float32Array(n).fill(idx), 1));
  });
  const haloGeo = mergeGeometries(haloParts, false);
  haloParts.forEach((g) => g.dispose());
  const haloMat = new T.ShaderMaterial({
    uniforms: boltUniforms,
    transparent: true,
    depthWrite: false,
    blending: T.AdditiveBlending,
    side: T.DoubleSide,
    vertexShader: /* glsl */ `
      attribute float aBoltId;
      varying float vBoltId;
      varying vec2 vUv;
      void main() {
        vBoltId = aBoltId;
        vUv = uv;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      uniform vec3 uFlash;
      varying float vBoltId;
      varying vec2 vUv;
      void main() {
        float intensity = vBoltId < 0.5 ? uFlash.x : (vBoltId < 1.5 ? uFlash.y : uFlash.z);
        if (intensity < 0.01) discard;
        float r = length(vUv - 0.5) * 2.0;
        float falloff = pow(max(0.0, 1.0 - r), 2.4);
        vec3 col = vec3(0.45, 0.72, 1.25) * falloff * intensity * 0.58;
        gl_FragColor = vec4(col, falloff * intensity * 0.5);
      }
    `,
  });
  const halos = new T.Mesh(haloGeo, haloMat);
  halos.renderOrder = 7;
  halos.frustumCulled = false;
  group.add(halos);

  // Authentic double/triple restrike lightning flicker envelope (crisp full-brightness strikes).
  function boltEnvelope(time, period, offset) {
    const p = ((time + offset) % period + period) % period;
    if (p > 0.48) return 0;
    const strike1 = smoothstep(0.0, 0.015, p) * (1 - smoothstep(0.09, 0.2, p));
    const strike2 = smoothstep(0.22, 0.24, p) * (1 - smoothstep(0.3, 0.46, p)) * 0.9;
    const flicker = 0.86 + 0.14 * sin(p * 110.0);
    return clamp(max(strike1, strike2) * flicker, 0, 1);
  }

  function update(t) {
    const f0 = boltEnvelope(t, 3.7, 3.1);
    const f1 = boltEnvelope(t, 5.1, 1.2);
    const f2 = boltEnvelope(t, 6.4, 4.4);
    boltUniforms.uFlash.value.set(f0, f1, f2);
    stormUniforms.uFlashA.value = max(f0, f2 * 0.65);
    stormUniforms.uFlashB.value = max(f1, f2 * 0.4);
  }

  return { group, stormUniforms, update };
}

// ---------------------------------------------------------------------------
// 9. Public Factory
// ---------------------------------------------------------------------------
export function createCloudsea() {
  const group = new T.Group();
  group.name = "cloudsea";

  const farmland = createFarmlandLayer();
  const cloudFloor = createCloudFloorLayer();
  const banks = createCloudBanksAndTunnel();
  const islands = createFloatingIslandsAndWaterfalls();
  const train = createFlyingSteamTrain();
  const birds = createMigratingBirds();
  const storm = createStormAndLightning();

  group.add(
    farmland.group,
    cloudFloor.group,
    banks.group,
    islands.group,
    train.group,
    birds.group,
    storm.group,
  );

  let clock = 0;

  function reset() {
    clock = 0;
    update(0, 0, 0, 0, 0);
  }

  function update(d = 0, t = 0, dt = 0, _x = 0, _y = 0) {
    const safeD = Number.isFinite(d) ? d : 0;
    const safeDt = Number.isFinite(dt) ? clamp(dt, 0, 0.1) : 0;
    clock = Number.isFinite(t) ? t : clock + safeDt;

    farmland.group.visible = safeD < 190;
    banks.beams.visible = safeD > -20 && safeD < 155;
    storm.group.visible = safeD > 45;

    if (farmland.group.visible) farmland.uniforms.uTime.value = clock;
    cloudFloor.uniforms.uTime.value = clock;
    cloudFloor.veilUniforms.uTime.value = clock;
    if (banks.beams.visible) banks.beamUniforms.uTime.value = clock;
    islands.wfUniforms.uTime.value = clock;

    islands.update(clock);
    train.update(safeD, clock);
    birds.update(safeD, clock);
    if (storm.group.visible) storm.update(clock);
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

  // Pre-pose cleanly at frame 0 so the set looks spectacular immediately on mount.
  update(0, 0, 0, 0, 0);

  return { group, update, reset, dispose };
}
